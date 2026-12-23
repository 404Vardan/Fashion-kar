-- Fashion Twin (Fashion-kar) — Private Storage Buckets, Daily Quota & Data Purge RPCs
-- Decisions 8, 9, WO-C.5, WO-C.7, WO-C.8, A-09, A-11

-- 1. Private storage buckets (access via short-lived signed URLs only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('originals', 'originals', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('cutouts', 'cutouts', false, 10485760, array['image/png', 'image/webp']),
  ('inspirations', 'inspirations', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Storage RLS: users can reach only their own <user_id>/... folder
create policy fashion_storage_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id in ('originals', 'cutouts', 'inspirations')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy fashion_storage_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('originals', 'cutouts', 'inspirations')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.has_required_beta_consents((select auth.uid()))
  );

create policy fashion_storage_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id in ('originals', 'cutouts', 'inspirations')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id in ('originals', 'cutouts', 'inspirations')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.has_required_beta_consents((select auth.uid()))
  );

create policy fashion_storage_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('originals', 'cutouts', 'inspirations')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 2. Server-side daily AI quota + global spend circuit breaker check (D-013, D-015)
-- feature='spike' counts toward monthly cap but is excluded from the daily product breaker.
create or replace function public.check_daily_ai_quota(
  p_user_id uuid,
  p_feature text,
  p_daily_limit int,
  p_monthly_cap_usd numeric default 10.0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used int;
  v_daily_product_spend numeric;
  v_monthly_spend numeric;
  v_daily_breaker numeric := (p_monthly_cap_usd / 30.0) * 1.5;
  v_breaker_open boolean;
  v_day_start timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  v_month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
begin
  select coalesce(sum(estimated_cost_usd), 0)
  into v_daily_product_spend
  from public.ai_usage
  where created_at >= v_day_start
    and feature <> 'spike';

  select coalesce(sum(estimated_cost_usd), 0)
  into v_monthly_spend
  from public.ai_usage
  where created_at >= v_month_start;

  v_breaker_open := (p_monthly_cap_usd <= 0)
    or (v_monthly_spend >= p_monthly_cap_usd)
    or (p_feature <> 'spike' and v_daily_product_spend > v_daily_breaker);

  select count(*)::int
  into v_used
  from public.ai_usage
  where user_id = p_user_id
    and feature = p_feature
    and succeeded = true
    and created_at >= v_day_start;

  return jsonb_build_object(
    'allowed', (not v_breaker_open) and (p_feature = 'spike' or v_used < p_daily_limit),
    'circuit_breaker_open', v_breaker_open,
    'daily_product_spend_usd', v_daily_product_spend,
    'monthly_spend_usd', v_monthly_spend,
    'daily_spend_limit_usd', v_daily_breaker,
    'used', v_used,
    'remaining', greatest(p_daily_limit - v_used, 0),
    'daily_limit', p_daily_limit
  );
end;
$$;
revoke execute on function public.check_daily_ai_quota(uuid, text, int, numeric) from public, anon, authenticated;
grant execute on function public.check_daily_ai_quota(uuid, text, int, numeric) to service_role;

-- 3. Purge user fashion data (WO-C.8, A-09)
-- Deletes derived rows, embeddings, images, outfits, wardrobe, inspirations, jobs;
-- returns storage paths so the worker deletes the backing bucket objects.
create or replace function public.purge_user_fashion_data(p_user_id uuid)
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
  delete from public.outfit_items where user_id = p_user_id;
  delete from public.outfits where user_id = p_user_id;
  delete from public.garment_embeddings where user_id = p_user_id;
  delete from public.garment_images where user_id = p_user_id;
  delete from public.wardrobe_items where user_id = p_user_id;
  delete from public.jobs where user_id = p_user_id;

  return jsonb_build_object(
    'purged_user_id', p_user_id,
    'storage_objects_to_delete', v_storage_objects
  );
end;
$$;
revoke execute on function public.purge_user_fashion_data(uuid) from public, anon, authenticated;
grant execute on function public.purge_user_fashion_data(uuid) to service_role;
