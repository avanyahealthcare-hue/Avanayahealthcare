-- =====================================================================
-- Avanya Healthcare website database (Supabase / Postgres)
-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- =====================================================================

create extension if not exists pgcrypto;

-- Appointment requests
create table if not exists public.appointments (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  ref             text unique not null,
  status          text not null default 'new' check (status in ('new','contacted','confirmed','completed','cancelled')),
  patient_name    text not null,
  phone           text not null,
  age             int check (age between 0 and 110),
  concern         text not null,
  visit_type      text,
  consult_mode    text,
  preferred_date  date,
  preferred_time  text,
  notes           text,
  internal_notes  text,
  consent         boolean not null default false,
  source          text default 'website',
  ip              text,
  user_agent      text
);

-- Contact-page messages
create table if not exists public.enquiries (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  ref             text unique not null,
  status          text not null default 'new' check (status in ('new','contacted','closed')),
  name            text not null,
  phone           text not null,
  message         text,
  internal_notes  text,
  consent         boolean not null default false,
  source          text default 'website',
  ip              text,
  user_agent      text
);

-- Callback requests from the health check
create table if not exists public.callbacks (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  ref             text unique not null,
  status          text not null default 'new' check (status in ('new','contacted','booked','closed')),
  name            text not null,
  phone           text not null,
  concern         text,
  quiz_summary    text,
  quiz_answers    jsonb,
  internal_notes  text,
  consent         boolean not null default false,
  source          text default 'website',
  ip              text,
  user_agent      text
);

create index if not exists appointments_created_idx on public.appointments (created_at desc);
create index if not exists appointments_ip_idx      on public.appointments (ip, created_at);
create index if not exists enquiries_created_idx    on public.enquiries (created_at desc);
create index if not exists enquiries_ip_idx         on public.enquiries (ip, created_at);
create index if not exists callbacks_created_idx    on public.callbacks (created_at desc);
create index if not exists callbacks_ip_idx         on public.callbacks (ip, created_at);

-- Who can open the admin dashboard (/admin)
create table if not exists public.admin_users (
  email text primary key
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- Row Level Security: the website writes through the server (service role, bypasses RLS).
-- The public/anon key can do NOTHING. Signed-in admins can read and update.
alter table public.appointments enable row level security;
alter table public.enquiries    enable row level security;
alter table public.callbacks    enable row level security;
alter table public.admin_users  enable row level security;

drop policy if exists "admins read appointments"   on public.appointments;
drop policy if exists "admins update appointments" on public.appointments;
drop policy if exists "admins read enquiries"      on public.enquiries;
drop policy if exists "admins update enquiries"    on public.enquiries;
drop policy if exists "admins read callbacks"      on public.callbacks;
drop policy if exists "admins update callbacks"    on public.callbacks;

create policy "admins read appointments"   on public.appointments for select to authenticated using (public.is_admin());
create policy "admins update appointments" on public.appointments for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins read enquiries"      on public.enquiries    for select to authenticated using (public.is_admin());
create policy "admins update enquiries"    on public.enquiries    for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins read callbacks"      on public.callbacks    for select to authenticated using (public.is_admin());
create policy "admins update callbacks"    on public.callbacks    for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Table privileges (newer Supabase projects do not grant these automatically)
grant usage on schema public to service_role, authenticated;
grant select, insert, update, delete on public.appointments, public.enquiries, public.callbacks, public.admin_users to service_role;
grant select on public.appointments, public.enquiries, public.callbacks to authenticated;
grant execute on function public.is_admin() to authenticated;
revoke all on public.appointments, public.enquiries, public.callbacks, public.admin_users from anon;

-- Admins can only update workflow fields, not what the patient submitted
revoke update on public.appointments from authenticated;
revoke update on public.enquiries    from authenticated;
revoke update on public.callbacks    from authenticated;
grant  update (status, internal_notes) on public.appointments to authenticated;
grant  update (status, internal_notes) on public.enquiries    to authenticated;
grant  update (status, internal_notes) on public.callbacks    to authenticated;

-- Add the people allowed into /admin (use the email they will sign in with)
insert into public.admin_users (email) values ('avanyahealthcare@gmail.com')
on conflict (email) do nothing;
-- insert into public.admin_users (email) values ('another.person@example.com');
