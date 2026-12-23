-- D-020: Preserve active delete_data job row during purge so GET /v1/jobs/{id} stays pollable
drop function if exists public.purge_user_fashion_data(uuid);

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
  delete from public.outfit_items where user_id = p_user_id;
  delete from public.outfits where user_id = p_user_id;
  delete from public.garment_embeddings where user_id = p_user_id;
  delete from public.garment_images where user_id = p_user_id;
  delete from public.wardrobe_items where user_id = p_user_id;
  delete from public.jobs
  where user_id = p_user_id
    and (p_keep_job_id is null or id <> p_keep_job_id);

  return jsonb_build_object(
    'purged_user_id', p_user_id,
    'storage_objects_to_delete', v_storage_objects
  );
end;
$$;
revoke execute on function public.purge_user_fashion_data(uuid, uuid) from public, anon, authenticated;
grant execute on function public.purge_user_fashion_data(uuid, uuid) to service_role;
