-- Fashion Twin (Fashion-kar) — R1 Core Schema (12 LOCKED tables + RLS + 18+ gate)
-- Decisions 5.7, 8, WO-C.2, WO-C.3, WO-C.4, WO-C.6

create extension if not exists pgcrypto;
create extension if not exists vector with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Updated-at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. profiles
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  height_cm numeric(5,1) check (height_cm is null or (height_cm >= 100 and height_cm <= 250)),
  style_tags text[] not null default '{}',
  preferred_colors jsonb not null default '[]'::jsonb,
  sizes jsonb not null default '{}'::jsonb,
  budget_tier text,
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. privacy_consents
create table if not exists public.privacy_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('age_18_plus', 'ai_processing', 'optional_training')),
  granted boolean not null,
  consent_version text not null,
  granted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, purpose)
);
create index if not exists privacy_consents_user_id_idx on public.privacy_consents (user_id);

-- Active 18+ consent check (WO-C.6: account unusable for content writes until recorded)
create or replace function public.has_active_18_plus_consent(p_user_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.privacy_consents
    where user_id = p_user_id
      and purpose = 'age_18_plus'
      and granted = true
      and revoked_at is null
  );
$$;

-- Active 18+ AND AI photo processing consent check (D-012)
create or replace function public.has_required_beta_consents(p_user_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select (
    select count(distinct purpose)
    from public.privacy_consents
    where user_id = p_user_id
      and purpose in ('age_18_plus', 'ai_processing')
      and granted = true
      and revoked_at is null
  ) = 2;
$$;

-- Auto-create profile row on auth.users signup (WO-C.6)
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke execute on function private.handle_new_auth_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- 3. wardrobe_items
create table if not exists public.wardrobe_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  set_id uuid,
  slot text not null check (slot in ('top', 'bottom', 'one_piece', 'outer', 'footwear', 'bag', 'accessory')),
  family text not null default 'universal' check (family in ('western', 'indian', 'universal')),
  category text not null,
  subcategory text,
  primary_color jsonb not null,
  secondary_colors jsonb not null default '[]'::jsonb,
  pattern text not null default 'solid',
  material_guess text,
  fit text not null default 'unknown',
  sleeve text,
  length text,
  formality smallint not null default 2 check (formality between 0 and 4),
  style_tags text[] not null default '{}',
  occasion_tags text[] not null default '{}',
  season_tags text[] not null default '{}',
  brand_guess text,
  source text not null default 'ai' check (source in ('ai', 'user')),
  field_sources jsonb not null default '{}'::jsonb,
  confidence jsonb not null default '{}'::jsonb,
  extras jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wardrobe_items_user_id_idx on public.wardrobe_items (user_id);
create index if not exists wardrobe_items_user_slot_idx on public.wardrobe_items (user_id, slot, family);
create index if not exists wardrobe_items_set_id_idx on public.wardrobe_items (user_id, set_id) where set_id is not null;

-- 4. garment_images
create table if not exists public.garment_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wardrobe_item_id uuid references public.wardrobe_items(id) on delete cascade,
  kind text not null check (kind in ('original', 'cutout')),
  storage_bucket text not null check (storage_bucket in ('originals', 'cutouts')),
  storage_path text not null,
  mime_type text,
  width int,
  height int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists garment_images_user_id_idx on public.garment_images (user_id);
create index if not exists garment_images_item_id_idx on public.garment_images (wardrobe_item_id);

-- 5. garment_embeddings (dimension parameterized pre-S2; post-S2 migration alters to vector(N) + HNSW)
create table if not exists public.garment_embeddings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wardrobe_item_id uuid not null unique references public.wardrobe_items(id) on delete cascade,
  model_name text not null,
  dimension int not null check (dimension > 0),
  embedding extensions.vector not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists garment_embeddings_user_id_idx on public.garment_embeddings (user_id);

-- 6. outfits
create table if not exists public.outfits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  occasion text,
  weather_context jsonb not null default '{}'::jsonb,
  score_total numeric(5,2),
  score_label text,
  score_breakdown jsonb not null default '{}'::jsonb,
  personal_adjustment numeric(4,2) not null default 0,
  explanation text,
  source text not null default 'manual' check (source in ('manual', 'recreate', 'stylist')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists outfits_user_id_idx on public.outfits (user_id);

-- 7. outfit_items
create table if not exists public.outfit_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  outfit_id uuid not null references public.outfits(id) on delete cascade,
  wardrobe_item_id uuid not null references public.wardrobe_items(id) on delete cascade,
  slot text not null check (slot in ('top', 'bottom', 'one_piece', 'outer', 'footwear', 'bag', 'accessory')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (outfit_id, wardrobe_item_id)
);
create index if not exists outfit_items_user_id_idx on public.outfit_items (user_id);
create index if not exists outfit_items_outfit_id_idx on public.outfit_items (outfit_id);
create index if not exists outfit_items_wardrobe_item_id_idx on public.outfit_items (wardrobe_item_id);

-- 8. inspiration_uploads
create table if not exists public.inspiration_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_bucket text not null default 'inspirations' check (storage_bucket = 'inspirations'),
  storage_path text not null,
  source_hint text not null default 'other' check (source_hint in ('pinterest', 'instagram', 'tiktok', 'other')),
  status text not null default 'pending' check (status in ('pending', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inspiration_uploads_user_id_idx on public.inspiration_uploads (user_id);

-- 9. extracted_garments
create table if not exists public.extracted_garments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  inspiration_id uuid not null references public.inspiration_uploads(id) on delete cascade,
  ordinal smallint not null,
  slot text not null check (slot in ('top', 'bottom', 'one_piece', 'outer', 'footwear', 'bag', 'accessory')),
  bbox jsonb,
  detection_confidence numeric(4,3) check (detection_confidence is null or (detection_confidence >= 0 and detection_confidence <= 1)),
  attributes jsonb not null,
  crop_storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists extracted_garments_user_id_idx on public.extracted_garments (user_id);
create index if not exists extracted_garments_insp_idx on public.extracted_garments (inspiration_id);

-- 10. inspiration_matches
create table if not exists public.inspiration_matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  inspiration_id uuid not null references public.inspiration_uploads(id) on delete cascade,
  extracted_garment_id uuid not null references public.extracted_garments(id) on delete cascade,
  wardrobe_item_id uuid references public.wardrobe_items(id) on delete set null,
  rank smallint not null,
  score numeric(5,4) not null check (score >= 0 and score <= 1),
  score_components jsonb not null default '{}'::jsonb,
  label text not null check (label in ('exact', 'close', 'substitute', 'missing')),
  reason text not null,
  option_membership text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inspiration_matches_user_id_idx on public.inspiration_matches (user_id);
create index if not exists inspiration_matches_insp_idx on public.inspiration_matches (inspiration_id);
create index if not exists inspiration_matches_extracted_idx on public.inspiration_matches (extracted_garment_id);
create index if not exists inspiration_matches_wardrobe_item_idx on public.inspiration_matches (wardrobe_item_id);

-- 11. jobs (service_role writable only; owner readable)
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_type text not null check (job_type in ('garment_analyze', 'inspiration_recreate', 'delete_data')),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  idempotency_key text not null,
  progress smallint not null default 0 check (progress between 0 and 100),
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error_code text,
  error_message text,
  retry_count smallint not null default 0 check (retry_count between 0 and 3),
  next_run_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index if not exists jobs_user_id_idx on public.jobs (user_id);
create index if not exists jobs_queue_poll_idx on public.jobs (status, next_run_at) where status in ('queued', 'running');

-- 12. ai_usage (service_role writable only; owner readable)
create table if not exists public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  feature text not null,
  provider text not null,
  model text not null,
  unit_type text not null,
  units numeric(12,4) not null check (units >= 0),
  estimated_cost_usd numeric(12,6) not null check (estimated_cost_usd >= 0),
  succeeded boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_usage_user_feature_day_idx on public.ai_usage (user_id, feature, created_at desc);
create index if not exists ai_usage_job_id_idx on public.ai_usage (job_id);

-- Attach updated_at trigger to all 12 tables
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'privacy_consents', 'wardrobe_items', 'garment_images',
    'garment_embeddings', 'outfits', 'outfit_items', 'inspiration_uploads',
    'extracted_garments', 'inspiration_matches', 'jobs', 'ai_usage'
  ]
  loop
    execute format('drop trigger if exists set_%I_updated_at on public.%I', t, t);
    execute format('create trigger set_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end;
$$;

-- Enable RLS on all 12 tables
alter table public.profiles enable row level security;
alter table public.privacy_consents enable row level security;
alter table public.wardrobe_items enable row level security;
alter table public.garment_images enable row level security;
alter table public.garment_embeddings enable row level security;
alter table public.outfits enable row level security;
alter table public.outfit_items enable row level security;
alter table public.inspiration_uploads enable row level security;
alter table public.extracted_garments enable row level security;
alter table public.inspiration_matches enable row level security;
alter table public.jobs enable row level security;
alter table public.ai_usage enable row level security;

-- profiles & privacy_consents policies (always accessible to own authenticated user)
create policy profiles_select_own on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy profiles_insert_own on public.profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy profiles_update_own on public.profiles
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy profiles_delete_own on public.profiles
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy privacy_consents_select_own on public.privacy_consents
  for select to authenticated using ((select auth.uid()) = user_id);
create policy privacy_consents_insert_own on public.privacy_consents
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy privacy_consents_update_own on public.privacy_consents
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy privacy_consents_delete_own on public.privacy_consents
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Photo/AI content tables: owner read/delete; writes require 18+ AND ai_processing consents (D-012)
do $$
declare
  t text;
begin
  foreach t in array array[
    'wardrobe_items', 'garment_images', 'garment_embeddings',
    'inspiration_uploads', 'extracted_garments', 'inspiration_matches'
  ]
  loop
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id and public.has_required_beta_consents((select auth.uid())))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and public.has_required_beta_consents((select auth.uid())))', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete_own', t);
  end loop;
end;
$$;

-- Outfit tables: owner read/delete; writes require active 18+ consent
do $$
declare
  t text;
begin
  foreach t in array array['outfits', 'outfit_items']
  loop
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id and public.has_active_18_plus_consent((select auth.uid())))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and public.has_active_18_plus_consent((select auth.uid())))', t || '_update_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || '_delete_own', t);
  end loop;
end;
$$;

-- jobs & ai_usage: owner SELECT only; writes restricted to service_role
create policy jobs_select_own on public.jobs
  for select to authenticated using ((select auth.uid()) = user_id);

create policy ai_usage_select_own on public.ai_usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- Explicit least-privilege grants
grant usage on schema public to anon, authenticated, service_role;
grant execute on function public.has_active_18_plus_consent(uuid), public.has_required_beta_consents(uuid) to authenticated, service_role;

revoke all on all tables in schema public from anon;

grant select, insert, update, delete on
  public.profiles,
  public.privacy_consents,
  public.wardrobe_items,
  public.garment_images,
  public.garment_embeddings,
  public.outfits,
  public.outfit_items,
  public.inspiration_uploads,
  public.extracted_garments,
  public.inspiration_matches
to authenticated;

revoke all on public.jobs, public.ai_usage from authenticated;
grant select on public.jobs, public.ai_usage to authenticated;

grant all on all tables in schema public to service_role;
