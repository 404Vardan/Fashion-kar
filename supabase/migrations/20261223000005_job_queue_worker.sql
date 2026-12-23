-- Job queue for the background worker (python -m app.worker).
--
-- claim_jobs: workers take queued jobs atomically with FOR UPDATE SKIP LOCKED, so two workers
-- never run the same job. While a job runs, next_run_at is its lease expiry: if a worker dies,
-- the job is picked up again after the lease, at most until retry_count reaches 3.
--
-- ai_usage_summary: one round trip for the numbers the quota guard and the D-013 spend circuit
-- breaker need, so they hold across any number of API and worker instances.
--
-- Both are service_role only, like writes to jobs and ai_usage.

alter table public.jobs add column if not exists locked_by text;

create index if not exists jobs_user_inspiration_idx
  on public.jobs (user_id, (payload ->> 'inspiration_id'))
  where job_type = 'inspiration_recreate';

create or replace function public.claim_jobs(
  p_worker text,
  p_limit integer default 1,
  p_lease_seconds integer default 120
)
returns setof public.jobs
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A running job whose lease expired and that has no retries left is failed, not reclaimed
  update public.jobs
  set status = 'failed',
      error_code = 'WORKER_LEASE_EXPIRED',
      error_message = 'The job stopped responding and ran out of retries.',
      completed_at = now(),
      locked_by = null
  where status = 'running'
    and next_run_at <= now()
    and retry_count >= 3;

  return query
  with picked as (
    select id
    from public.jobs
    where status in ('queued', 'running')
      and next_run_at <= now()
      and job_type in ('garment_analyze', 'inspiration_recreate')
    order by next_run_at
    limit greatest(p_limit, 1)
    for update skip locked
  ),
  claimed as (
    update public.jobs j
    set status = 'running',
        retry_count = case when j.status = 'running' then j.retry_count + 1 else j.retry_count end,
        started_at = coalesce(j.started_at, now()),
        next_run_at = now() + make_interval(secs => greatest(p_lease_seconds, 10)),
        locked_by = p_worker
    from picked
    where j.id = picked.id
    returning j.*
  )
  select * from claimed;
end;
$$;

create or replace function public.ai_usage_summary(p_user_id uuid, p_feature text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with bounds as (
    select
      (date_trunc('month', now() at time zone 'utc') at time zone 'utc') as month_start,
      (date_trunc('day', now() at time zone 'utc') at time zone 'utc') as day_start
  )
  select jsonb_build_object(
    'month_spend_usd', (
      select coalesce(sum(u.estimated_cost_usd), 0)
      from public.ai_usage u, bounds b
      where u.created_at >= b.month_start
    ),
    'product_today_spend_usd', (
      select coalesce(sum(u.estimated_cost_usd), 0)
      from public.ai_usage u, bounds b
      where u.created_at >= b.day_start and u.feature <> 'spike'
    ),
    -- Same rule as QuotaGuard.used_today: each direct call counts once, and a job counts once
    -- if it succeeded (or its row is gone), however many provider calls it made
    'user_used_today', (
      select count(*)
      from public.ai_usage u, bounds b
      where u.user_id = p_user_id and u.feature = p_feature and u.succeeded
        and u.job_id is null and u.created_at >= b.day_start
    ) + (
      select count(distinct u.job_id)
      from public.ai_usage u
      cross join bounds b
      left join public.jobs j on j.id = u.job_id
      where u.user_id = p_user_id and u.feature = p_feature and u.succeeded
        and u.job_id is not null and u.created_at >= b.day_start
        and (j.id is null or j.status = 'succeeded')
    )
  );
$$;

revoke execute on function public.claim_jobs(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.ai_usage_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_jobs(text, integer, integer) to service_role;
grant execute on function public.ai_usage_summary(uuid, text) to service_role;
