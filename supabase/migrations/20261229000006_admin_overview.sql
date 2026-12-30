-- Admin overview: one round trip for the operator dashboard (/admin).
--
-- Aggregates only: counts, daily series, job health and AI spend. No emails, names, photos,
-- prompts or storage paths, and failed jobs are listed by type and error code without user ids.
-- service_role only (the API calls it with the secret key after checking ADMIN_USER_IDS), like
-- claim_jobs and ai_usage_summary.

create or replace function public.admin_overview(p_days integer default 14)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select
      greatest(1, least(coalesce(p_days, 14), 90)) as days,
      (date_trunc('day', now() at time zone 'utc') at time zone 'utc') as day_start,
      (date_trunc('month', now() at time zone 'utc') at time zone 'utc') as month_start
  ),
  days as (
    select generate_series(b.day_start - make_interval(days => b.days - 1), b.day_start, interval '1 day') as d
    from bounds b
  ),
  activity as (
    -- someone is active on a day they added a garment, saved an outfit, uploaded a screenshot or used AI
    select user_id, created_at from public.wardrobe_items
    union all select user_id, created_at from public.outfits
    union all select user_id, created_at from public.inspiration_uploads
    union all select user_id, created_at from public.ai_usage
  )
  select jsonb_build_object(
    'generated_at', now(),
    'totals', jsonb_build_object(
      'users', (select count(*) from auth.users),
      'consented_users', (
        select count(distinct c.user_id) from public.privacy_consents c
        where c.purpose = 'age_18_plus' and c.granted and c.revoked_at is null
      ),
      'garments', (select count(*) from public.wardrobe_items),
      'outfits', (select count(*) from public.outfits),
      'inspirations', (select count(*) from public.inspiration_uploads),
      'active_7d', (
        select count(distinct a.user_id) from activity a, bounds b
        where a.created_at >= b.day_start - interval '6 days'
      ),
      'users_with_5_garments', (
        select count(*) from (
          select w.user_id from public.wardrobe_items w group by w.user_id having count(*) >= 5
        ) s
      )
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', to_char(dd.d, 'YYYY-MM-DD'),
        'signups', (select count(*) from auth.users u where u.created_at >= dd.d and u.created_at < dd.d + interval '1 day'),
        'active_users', (select count(distinct a.user_id) from activity a where a.created_at >= dd.d and a.created_at < dd.d + interval '1 day'),
        'garments', (select count(*) from public.wardrobe_items w where w.created_at >= dd.d and w.created_at < dd.d + interval '1 day'),
        'outfits', (select count(*) from public.outfits o where o.created_at >= dd.d and o.created_at < dd.d + interval '1 day'),
        'inspirations', (select count(*) from public.inspiration_uploads i where i.created_at >= dd.d and i.created_at < dd.d + interval '1 day'),
        'ai_spend_usd', (
          select coalesce(sum(x.estimated_cost_usd), 0) from public.ai_usage x
          where x.created_at >= dd.d and x.created_at < dd.d + interval '1 day'
        )
      ) order by dd.d), '[]'::jsonb)
      from days dd
    ),
    'jobs', jsonb_build_object(
      'last_24h', (
        select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) from (
          select j.status, count(*) as n from public.jobs j
          where j.created_at >= now() - interval '24 hours' group by j.status
        ) s
      ),
      'waiting', (select count(*) from public.jobs j where j.status = 'queued'),
      'oldest_waiting_seconds', (
        select coalesce(extract(epoch from now() - min(j.created_at))::integer, 0)
        from public.jobs j where j.status = 'queued'
      ),
      'recent_failures', (
        select coalesce(jsonb_agg(f order by f.at desc), '[]'::jsonb) from (
          select j.job_type as type, coalesce(j.error_code, 'UNKNOWN') as error_code,
                 coalesce(j.completed_at, j.updated_at) as at
          from public.jobs j where j.status = 'failed'
          order by coalesce(j.completed_at, j.updated_at) desc limit 10
        ) f
      )
    ),
    'ai', jsonb_build_object(
      'today_usd', (
        select coalesce(sum(x.estimated_cost_usd), 0) from public.ai_usage x, bounds b
        where x.created_at >= b.day_start and x.feature <> 'spike'
      ),
      'month_usd', (
        select coalesce(sum(x.estimated_cost_usd), 0) from public.ai_usage x, bounds b
        where x.created_at >= b.month_start
      ),
      'month_by_feature', (
        select coalesce(jsonb_object_agg(s.feature, s.usd), '{}'::jsonb) from (
          select x.feature, round(sum(x.estimated_cost_usd)::numeric, 4) as usd
          from public.ai_usage x, bounds b where x.created_at >= b.month_start group by x.feature
        ) s
      ),
      'month_failed_calls', (
        select count(*) from public.ai_usage x, bounds b where x.created_at >= b.month_start and not x.succeeded
      )
    )
  );
$$;

revoke all on function public.admin_overview(integer) from public, anon, authenticated;
grant execute on function public.admin_overview(integer) to service_role;
