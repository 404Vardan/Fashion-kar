-- Pro subscriptions (Razorpay). The API writes these with the secret key, from verified checkout
-- results and signed webhooks only; people can read their own row and change nothing.

create table if not exists public.subscriptions (
  razorpay_subscription_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id text not null default '',
  status text not null default 'created'
    check (status in ('created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired', 'paused')),
  current_start timestamptz,
  current_end timestamptz,
  cancel_at_cycle_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_user_idx on public.subscriptions (user_id);

alter table public.subscriptions enable row level security;

drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own" on public.subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

revoke insert, update, delete on public.subscriptions from anon, authenticated;

-- Webhook event ids already applied, so a re-delivered event can't undo a later change
create table if not exists public.billing_events (
  event_id text primary key,
  received_at timestamptz not null default now()
);

alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;
