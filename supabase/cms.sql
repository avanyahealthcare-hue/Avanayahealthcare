-- =====================================================================
-- Avanya Healthcare CMS: run AFTER schema.sql (SQL Editor > New query > Run).
-- Safe to re-run.
-- =====================================================================

-- ---------- Team members and roles ----------
create table if not exists public.staff (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  email       text unique not null,
  full_name   text,
  role        text not null check (role in ('admin','editor','seo','staff')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select role from public.staff where user_id = auth.uid() and active),
    (select 'admin' from public.admin_users where lower(email) = lower(coalesce(auth.jwt() ->> 'email','')) limit 1)
  );
$$;

create or replace function public.has_role(roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = any(roles), false);
$$;

-- Patient requests: admins and front-desk staff only
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role(array['admin','staff']);
$$;

-- ---------- Content (draft + published) ----------
create table if not exists public.cms_fields (
  page          text not null,
  key           text not null,
  published     jsonb,
  draft         jsonb,
  updated_at    timestamptz default now(),
  updated_by    text,
  published_at  timestamptz,
  published_by  text,
  primary key (page, key)
);

create table if not exists public.cms_seo (
  route         text primary key,
  published     jsonb,
  draft         jsonb,
  updated_at    timestamptz default now(),
  updated_by    text,
  published_at  timestamptz,
  published_by  text
);

create table if not exists public.cms_pages (
  id            uuid primary key default gen_random_uuid(),
  type          text not null default 'page' check (type in ('page','post')),
  slug          text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status        text not null default 'draft' check (status in ('draft','published','archived')),
  published     jsonb,
  draft         jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz default now(),
  updated_by    text,
  published_at  timestamptz,
  published_by  text,
  unique (type, slug)
);

create table if not exists public.cms_settings (
  key           text primary key,
  published     jsonb,
  draft         jsonb,
  updated_at    timestamptz default now(),
  updated_by    text,
  published_at  timestamptz,
  published_by  text
);

create table if not exists public.cms_redirects (
  id          uuid primary key default gen_random_uuid(),
  from_path   text unique not null check (from_path like '/%'),
  to_path     text not null,
  code        int not null default 301 check (code in (301,302)),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  text
);

create table if not exists public.cms_revisions (
  id          bigserial primary key,
  entity      text not null,
  entity_key  text not null,
  action      text not null,
  before      jsonb,
  after       jsonb,
  user_email  text,
  created_at  timestamptz not null default now()
);
create index if not exists cms_revisions_created_idx on public.cms_revisions (created_at desc);

-- SEO-related settings that the SEO role may manage
create or replace function public.is_seo_setting(k text) returns boolean language sql immutable as $$
  select k in ('ga4_id','gsc_verification','bing_verification','default_og_image','site_title_suffix','org_description');
$$;

-- ---------- Row Level Security ----------
alter table public.staff          enable row level security;
alter table public.cms_fields     enable row level security;
alter table public.cms_seo        enable row level security;
alter table public.cms_pages      enable row level security;
alter table public.cms_settings   enable row level security;
alter table public.cms_redirects  enable row level security;
alter table public.cms_revisions  enable row level security;

do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname='public'
           and tablename in ('staff','cms_fields','cms_seo','cms_pages','cms_settings','cms_redirects','cms_revisions') loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy staff_read on public.staff for select to authenticated using (public.has_role(array['admin','editor','seo','staff']));

create policy fields_read    on public.cms_fields    for select to authenticated using (public.has_role(array['admin','editor','seo']));
create policy seo_read       on public.cms_seo       for select to authenticated using (public.has_role(array['admin','editor','seo']));
create policy pages_read     on public.cms_pages     for select to authenticated using (public.has_role(array['admin','editor','seo']));
create policy settings_read  on public.cms_settings  for select to authenticated using (public.has_role(array['admin','editor','seo']));
create policy redirects_read on public.cms_redirects for select to authenticated using (public.has_role(array['admin','editor','seo']));
create policy revisions_read on public.cms_revisions for select to authenticated using (public.has_role(array['admin','editor','seo']));

create policy fields_ins on public.cms_fields for insert to authenticated with check (public.has_role(array['admin','editor']));
create policy fields_upd on public.cms_fields for update to authenticated using (public.has_role(array['admin','editor'])) with check (public.has_role(array['admin','editor']));
create policy seo_ins on public.cms_seo for insert to authenticated with check (public.has_role(array['admin','editor','seo']));
create policy seo_upd on public.cms_seo for update to authenticated using (public.has_role(array['admin','editor','seo'])) with check (public.has_role(array['admin','editor','seo']));
create policy pages_ins on public.cms_pages for insert to authenticated with check (public.has_role(array['admin','editor']));
create policy pages_upd on public.cms_pages for update to authenticated using (public.has_role(array['admin','editor'])) with check (public.has_role(array['admin','editor']));
create policy pages_del on public.cms_pages for delete to authenticated using (public.has_role(array['admin']));
create policy settings_ins on public.cms_settings for insert to authenticated with check (public.has_role(array['admin']) or (public.has_role(array['seo','editor']) and public.is_seo_setting(key)));
create policy settings_upd on public.cms_settings for update to authenticated using (public.has_role(array['admin']) or (public.has_role(array['seo','editor']) and public.is_seo_setting(key))) with check (public.has_role(array['admin']) or (public.has_role(array['seo','editor']) and public.is_seo_setting(key)));
create policy redirects_write on public.cms_redirects for all to authenticated using (public.has_role(array['admin','editor','seo'])) with check (public.has_role(array['admin','editor','seo']));

-- Published columns can only change through the publish functions below
revoke all on public.cms_fields, public.cms_seo, public.cms_pages, public.cms_settings, public.cms_redirects, public.cms_revisions, public.staff from anon;
revoke insert, update, delete on public.cms_fields, public.cms_seo, public.cms_pages, public.cms_settings, public.cms_revisions, public.staff from authenticated;
grant usage on schema public to authenticated, service_role;
grant all on public.staff, public.cms_fields, public.cms_seo, public.cms_pages, public.cms_settings, public.cms_redirects, public.cms_revisions to service_role;
grant usage, select on sequence public.cms_revisions_id_seq to service_role;
grant select on public.staff, public.cms_fields, public.cms_seo, public.cms_pages, public.cms_settings, public.cms_redirects, public.cms_revisions to authenticated;
grant insert (page, key, draft, updated_at, updated_by) on public.cms_fields to authenticated;
grant update (page, key, draft, updated_at, updated_by) on public.cms_fields to authenticated;
grant insert (route, draft, updated_at, updated_by) on public.cms_seo to authenticated;
grant update (route, draft, updated_at, updated_by) on public.cms_seo to authenticated;
grant insert (type, slug, draft, updated_at, updated_by) on public.cms_pages to authenticated;
grant update (slug, draft, updated_at, updated_by) on public.cms_pages to authenticated;
grant delete on public.cms_pages to authenticated;
grant insert (key, draft, updated_at, updated_by) on public.cms_settings to authenticated;
grant update (key, draft, updated_at, updated_by) on public.cms_settings to authenticated;
grant select, insert, update, delete on public.cms_redirects to authenticated;

-- ---------- Publish / unpublish / restore ----------
create or replace function public.cms_can_publish(p_entity text, p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_entity
    when 'field'   then public.has_role(array['admin','editor'])
    when 'page'    then public.has_role(array['admin','editor'])
    when 'seo'     then public.has_role(array['admin','editor','seo'])
    when 'setting' then public.has_role(array['admin']) or (public.has_role(array['seo','editor']) and public.is_seo_setting(p_key))
    else false end;
$$;

-- items: [{"entity":"field","key":"home|hero.title"}, {"entity":"seo","key":"/about"}, {"entity":"page","key":"<uuid>"}, {"entity":"setting","key":"phone"}]
create or replace function public.cms_publish(items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare it jsonb; ent text; k text; n int := 0; who text := coalesce(auth.jwt() ->> 'email', 'system'); b jsonb; a jsonb; hit boolean;
begin
  for it in select * from jsonb_array_elements(items) loop
    ent := it ->> 'entity'; k := it ->> 'key'; b := null; a := null; hit := false;
    if not public.cms_can_publish(ent, k) then raise exception 'Not allowed to publish % %', ent, k; end if;
    if ent = 'field' then
      select published into b from public.cms_fields where page = split_part(k,'|',1) and key = substr(k, position('|' in k) + 1);
      update public.cms_fields set published = draft, published_at = now(), published_by = who
       where page = split_part(k,'|',1) and key = substr(k, position('|' in k) + 1) and draft is distinct from published
       returning published into a;
      hit := found;
    elsif ent = 'seo' then
      select published into b from public.cms_seo where route = k;
      update public.cms_seo set published = draft, published_at = now(), published_by = who where route = k and draft is distinct from published returning published into a;
      hit := found;
    elsif ent = 'setting' then
      select published into b from public.cms_settings where key = k;
      update public.cms_settings set published = draft, published_at = now(), published_by = who where key = k and draft is distinct from published returning published into a;
      hit := found;
    elsif ent = 'page' then
      select published into b from public.cms_pages where id = k::uuid;
      update public.cms_pages set published = draft, status = 'published', published_at = now(), published_by = who where id = k::uuid returning published into a;
      hit := found;
    end if;
    if hit then
      n := n + 1;
      insert into public.cms_revisions (entity, entity_key, action, before, after, user_email) values (ent, k, 'publish', b, a, who);
    end if;
  end loop;
  return n;
end $$;

create or replace function public.cms_unpublish_page(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(array['admin','editor']) then raise exception 'Not allowed'; end if;
  update public.cms_pages set status = 'archived', updated_at = now() where id = p_id;
  insert into public.cms_revisions (entity, entity_key, action, user_email) values ('page', p_id::text, 'unpublish', auth.jwt() ->> 'email');
end $$;

-- Restore an earlier published version into the draft (then preview and publish as usual)
create or replace function public.cms_restore(p_revision bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r public.cms_revisions;
begin
  select * into r from public.cms_revisions where id = p_revision;
  if r.id is null then raise exception 'Revision not found'; end if;
  if not public.cms_can_publish(r.entity, r.entity_key) then raise exception 'Not allowed'; end if;
  if r.entity = 'field' then
    insert into public.cms_fields (page, key, draft, updated_at, updated_by)
    values (split_part(r.entity_key,'|',1), substr(r.entity_key, position('|' in r.entity_key) + 1), r.after, now(), auth.jwt() ->> 'email')
    on conflict (page, key) do update set draft = excluded.draft, updated_at = now(), updated_by = excluded.updated_by;
  elsif r.entity = 'seo' then
    insert into public.cms_seo (route, draft, updated_at, updated_by) values (r.entity_key, r.after, now(), auth.jwt() ->> 'email')
    on conflict (route) do update set draft = excluded.draft, updated_at = now(), updated_by = excluded.updated_by;
  elsif r.entity = 'setting' then
    insert into public.cms_settings (key, draft, updated_at, updated_by) values (r.entity_key, r.after, now(), auth.jwt() ->> 'email')
    on conflict (key) do update set draft = excluded.draft, updated_at = now(), updated_by = excluded.updated_by;
  elsif r.entity = 'page' then
    update public.cms_pages set draft = r.after, updated_at = now(), updated_by = auth.jwt() ->> 'email' where id = r.entity_key::uuid;
  end if;
  insert into public.cms_revisions (entity, entity_key, action, after, user_email) values (r.entity, r.entity_key, 'restore-to-draft', r.after, auth.jwt() ->> 'email');
end $$;

revoke all on function public.cms_publish(jsonb), public.cms_unpublish_page(uuid), public.cms_restore(bigint) from public, anon;
grant execute on function public.cms_publish(jsonb), public.cms_unpublish_page(uuid), public.cms_restore(bigint),
  public.my_role(), public.has_role(text[]), public.is_admin(), public.cms_can_publish(text,text), public.is_seo_setting(text) to authenticated;

-- ---------- Media library (Supabase Storage) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 52428800, array['image/webp','image/jpeg','image/png','image/svg+xml','image/gif','video/mp4','application/pdf'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists media_read   on storage.objects;
drop policy if exists media_insert on storage.objects;
drop policy if exists media_delete on storage.objects;
create policy media_read   on storage.objects for select using (bucket_id = 'media');
create policy media_insert on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.has_role(array['admin','editor','seo']));
create policy media_delete on storage.objects for delete to authenticated using (bucket_id = 'media' and public.has_role(array['admin','editor']));

-- ---------- Bootstrap: make the existing admin login a CMS admin ----------
insert into public.staff (user_id, email, full_name, role)
select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'full_name', ''), 'admin'
from auth.users u join public.admin_users a on lower(a.email) = lower(u.email)
on conflict (user_id) do nothing;
