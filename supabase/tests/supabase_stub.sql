-- The parts of a Supabase database the migration depends on, so the schema,
-- its RLS policies and its functions can be tested in-process on PGlite
-- (no Docker; the whole suite runs in a few seconds in CI).
--
-- Matches Supabase defaults: anon / authenticated / service_role roles,
-- auth.uid() read from the request JWT, default grants on new public objects,
-- and the storage.buckets / storage.objects tables with RLS on objects.

create schema auth;
create table auth.users (id uuid primary key, email text);

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid default auth.uid(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;

grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select on auth.users to service_role;
grant select, insert on storage.objects to authenticated;
grant all on storage.objects, storage.buckets to service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
