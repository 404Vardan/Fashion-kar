-- Minimal stand-in for the Supabase pieces the job queue migration needs: the API roles,
-- auth.users and the updated_at trigger function. Used only by the queue end-to-end test.
create role anon;
create role authenticated;
create role service_role bypassrls;
create role authenticator login password 'postgres' noinherit;
grant anon, authenticated, service_role to authenticator;
create schema auth;
create table auth.users (id uuid primary key);
insert into auth.users values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222');
create function public.set_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end
$$;
