-- D-022: Scrub any personal/item data from preserved delete_data job payload during purge;
-- when auth.users row is deleted on full account deletion, public.jobs cascades via FK.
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
