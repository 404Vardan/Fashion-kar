-- Outfit calendar: one planned outfit per person per day, and whether it was worn.
-- Owner-only, like outfits; writes need the 18+ consent. "Delete my data" removes it too.

create table if not exists public.outfit_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_date date not null,
  -- the saved outfit it came from, if any; the pieces are copied so the plan survives the outfit
  outfit_id uuid references public.outfits(id) on delete set null,
  item_ids uuid[] not null default '{}' check (cardinality(item_ids) between 1 and 8),
  note text check (note is null or char_length(note) <= 140),
  worn boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, plan_date)
);
create index if not exists outfit_plans_user_date_idx on public.outfit_plans (user_id, plan_date);
create index if not exists outfit_plans_outfit_id_idx on public.outfit_plans (outfit_id);

alter table public.outfit_plans enable row level security;

drop policy if exists outfit_plans_select_own on public.outfit_plans;
drop policy if exists outfit_plans_insert_own on public.outfit_plans;
drop policy if exists outfit_plans_update_own on public.outfit_plans;
drop policy if exists outfit_plans_delete_own on public.outfit_plans;
create policy outfit_plans_select_own on public.outfit_plans
  for select to authenticated using ((select auth.uid()) = user_id);
create policy outfit_plans_insert_own on public.outfit_plans
  for insert to authenticated
  with check ((select auth.uid()) = user_id and public.has_active_18_plus_consent((select auth.uid())));
create policy outfit_plans_update_own on public.outfit_plans
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and public.has_active_18_plus_consent((select auth.uid())));
create policy outfit_plans_delete_own on public.outfit_plans
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.outfit_plans from anon;
grant select, insert, update, delete on public.outfit_plans to authenticated;

-- "Delete my data" (D-022 version) now clears the calendar as well.
create or replace function public.purge_user_fashion_data(
  p_user_id uuid,
  p_keep_job_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_storage_objects jsonb;
begin
  select coalesce(
    jsonb_agg(jsonb_build_object('bucket', bucket_id, 'path', storage_path)),
    '[]'::jsonb
  )
  into v_storage_objects
  from (
    select storage_bucket as bucket_id, storage_path
    from public.garment_images
    where user_id = p_user_id
    union all
    select storage_bucket as bucket_id, storage_path
    from public.inspiration_uploads
    where user_id = p_user_id
    union all
    select 'inspirations' as bucket_id, crop_storage_path as storage_path
    from public.extracted_garments
    where user_id = p_user_id and crop_storage_path is not null
  ) s;

  delete from public.inspiration_matches where user_id = p_user_id;
  delete from public.extracted_garments where user_id = p_user_id;
  delete from public.inspiration_uploads where user_id = p_user_id;
  delete from public.outfit_plans where user_id = p_user_id;
  delete from public.outfit_items where user_id = p_user_id;
  delete from public.outfits where user_id = p_user_id;
  delete from public.garment_embeddings where user_id = p_user_id;
  delete from public.garment_images where user_id = p_user_id;
  delete from public.wardrobe_items where user_id = p_user_id;
  delete from public.jobs
  where user_id = p_user_id
    and (p_keep_job_id is null or id <> p_keep_job_id);

  if p_keep_job_id is not null then
    update public.jobs
    set payload = jsonb_build_object('scope', coalesce(payload->>'scope', 'account'))
    where id = p_keep_job_id
      and user_id = p_user_id
      and job_type = 'delete_data';
  end if;

  return jsonb_build_object(
    'purged_user_id', p_user_id,
    'storage_objects_to_delete', v_storage_objects
  );
end;
$$;
revoke execute on function public.purge_user_fashion_data(uuid, uuid) from public, anon, authenticated;
grant execute on function public.purge_user_fashion_data(uuid, uuid) to service_role;
