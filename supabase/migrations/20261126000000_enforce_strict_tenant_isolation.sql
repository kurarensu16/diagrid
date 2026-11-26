-- ==============================================================================
-- DIAGRID: STRICT MULTI-TENANT ISOLATION & RLS POLICY PURGE
-- Ensures new or standard user accounts can NEVER read, modify, or delete
-- another user's projects or diagrams, even if legacy permissive policies
-- (e.g. dashboard defaults or pre-hardening policy names) existed previously.
-- ==============================================================================

-- 1. Guarantee every newly registered account starts strictly as an active 'user'
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  default_name text;
  provider_avatar_url text;
begin
  if new.raw_user_meta_data is not null and (new.raw_user_meta_data->>'name') is not null then
    default_name := new.raw_user_meta_data->>'name';
  elsif new.email is not null then
    default_name := initcap(split_part(new.email, '@', 1));
  else
    default_name := 'User';
  end if;

  provider_avatar_url := coalesce(
    new.raw_user_meta_data->>'avatar_url',
    new.raw_user_meta_data->>'picture'
  );

  insert into public.profiles (
    id,
    email,
    name,
    role,
    status,
    avatar_type,
    preset_avatar,
    avatar_url
  ) values (
    new.id,
    coalesce(new.email, ''),
    default_name,
    'user'::public.user_role,
    'active',
    case when provider_avatar_url is not null then 'custom'::public.avatar_type else 'preset'::public.avatar_type end,
    'terminal',
    provider_avatar_url
  )
  on conflict (id) do update
  set
    email = excluded.email,
    name = coalesce(public.profiles.name, excluded.name),
    avatar_url = coalesce(public.profiles.avatar_url, excluded.avatar_url),
    avatar_type = case
      when public.profiles.avatar_url is null and excluded.avatar_url is not null
        then 'custom'::public.avatar_type
      else public.profiles.avatar_type
    end,
    role = public.profiles.role,
    status = public.profiles.status;

  return new;
exception when others then
  raise warning 'Diagrid handle_new_user warning: %', SQLERRM;
  return new;
end;
$$;

-- 2. Re-assert security-definer role/status helpers
create or replace function public.is_admin()
returns boolean
language sql
security definer set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'::public.user_role
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
security definer set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and (status = 'active' or role = 'admin'::public.user_role)
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated;

-- 3. Enable & FORCE Row Level Security and revoke anonymous table access
alter table public.profiles enable row level security;
alter table public.profiles force row level security;
alter table public.projects enable row level security;
alter table public.projects force row level security;
alter table public.diagrams enable row level security;
alter table public.diagrams force row level security;

revoke all on public.projects from anon;
revoke all on public.diagrams from anon;

-- 4. Purge ALL existing RLS policies on profiles, projects, and diagrams
--    (PostgreSQL permissive policies combine with OR, so any leftover policy
--    with a different name would bypass owner isolation!)
do $$
declare
  pol record;
begin
  for pol in
    select tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles', 'projects', 'diagrams')
  loop
    execute format('drop policy if exists %I on public.%I', pol.policyname, pol.tablename);
  end loop;
end $$;

-- 5. Recreate strict Profiles RLS policies
create policy "Users can view their own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id or public.is_admin());

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

create policy "Admins can delete profiles"
  on public.profiles for delete
  to authenticated
  using (public.is_admin());

-- 6. Recreate strict Projects RLS policies (owner-only for standard users)
create policy "Active users can view own projects"
  on public.projects for select
  to authenticated
  using (public.is_active_user() and (auth.uid() = user_id or public.is_admin()));

create policy "Active users can create own projects"
  on public.projects for insert
  to authenticated
  with check (public.is_active_user() and auth.uid() = user_id);

create policy "Active users can update own projects"
  on public.projects for update
  to authenticated
  using (public.is_active_user() and (auth.uid() = user_id or public.is_admin()))
  with check (public.is_active_user() and (auth.uid() = user_id or public.is_admin()));

create policy "Active users can delete own projects"
  on public.projects for delete
  to authenticated
  using (public.is_active_user() and (auth.uid() = user_id or public.is_admin()));

-- 7. Recreate strict Diagrams RLS policies (owner-only + owned-project check)
create policy "Owners and admins can view diagrams"
  on public.diagrams for select
  to authenticated
  using (public.is_active_user() and (auth.uid() = user_id or public.is_admin()));

create policy "Users can create diagrams in own projects"
  on public.diagrams for insert
  to authenticated
  with check (
    public.is_active_user()
    and auth.uid() = user_id
    and exists (
      select 1 from public.projects
      where projects.id = project_id and projects.user_id = auth.uid()
    )
  );

create policy "Owners and admins can update diagrams"
  on public.diagrams for update
  to authenticated
  using (public.is_active_user() and (auth.uid() = user_id or public.is_admin()))
  with check (
    public.is_admin()
    or (
      auth.uid() = user_id
      and exists (
        select 1 from public.projects
        where projects.id = project_id and projects.user_id = auth.uid()
      )
    )
  );

create policy "Owners and admins can delete diagrams"
  on public.diagrams for delete
  to authenticated
  using (public.is_active_user() and (auth.uid() = user_id or public.is_admin()));
