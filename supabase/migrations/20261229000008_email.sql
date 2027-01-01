-- Email preferences (people change their own) and the send log (API only), for Resend emails.
-- Account and billing emails always go out; these two are optional.

create table if not exists public.email_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  closet_ready boolean not null default true,
  weekly_outfit boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.email_preferences enable row level security;

drop policy if exists "email_prefs_select_own" on public.email_preferences;
create policy "email_prefs_select_own" on public.email_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "email_prefs_insert_own" on public.email_preferences;
create policy "email_prefs_insert_own" on public.email_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "email_prefs_update_own" on public.email_preferences;
create policy "email_prefs_update_own" on public.email_preferences
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke delete on public.email_preferences from anon, authenticated;

-- One row per email sent, so retries, re-delivered webhooks and re-runs never send twice.
-- Holds no address or content.
create table if not exists public.email_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  ref text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);

alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
