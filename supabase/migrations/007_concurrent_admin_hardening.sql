-- ============================================================================
-- FUGLU COLLECTION — Concurrent Super Admin & Support RLS Hardening (007)
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 through 006.
-- Closes direct RLS write bypasses on public.admins, serializes concurrent
-- Super Admin mutations via a single shared transaction-scoped advisory lock,
-- enforces a database trigger invariant protecting the last Super Admin, and
-- prevents bypassing Worker Turnstile checks on support_tickets.
-- ============================================================================

-- 1. Close direct RLS write bypass on public.admins
-- Previously "admins_write" allowed any row in public.admins (including role='admin')
-- to promote themselves to 'super_admin' or delete Super Admins directly via PostgREST.
-- Only SECURITY DEFINER RPCs and privileged dashboard operators may mutate public.admins.
drop policy if exists "admins_write" on public.admins;

-- Keep read-only admins_select policy intact for RBAC checks
drop policy if exists "admins_select" on public.admins;
create policy "admins_select" on public.admins
  for select
  using (public.is_fuglu_admin());

-- 2. Strict Super Admin RBAC helper
create or replace function public.is_fuglu_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.admins a
      where a.uid = auth.uid()
        and a.role = 'super_admin'
    );
$$;

revoke all on function public.is_fuglu_super_admin() from public, anon;
grant execute on function public.is_fuglu_super_admin() to authenticated, service_role;

-- 3. Unify transactional advisory locking across initialization and management
-- Single shared lock key 'fuglu_admin_rbac_mutation' prevents race conditions
-- and guarantees deadlock-free serialization of concurrent admin modifications.
create or replace function public.initialize_first_super_admin(p_user_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user record;
  v_admin_count integer;
begin
  if p_user_uid is null then
    raise exception 'Target user UUID cannot be null.';
  end if;

  -- Serialize all admin RBAC writes inside this transaction
  perform pg_advisory_xact_lock(hashtext('fuglu_admin_rbac_mutation'));

  -- Initial setup closes permanently once any admin exists
  select count(*) into v_admin_count from public.admins;
  if v_admin_count > 0 then
    raise exception 'Initial Super Admin setup is closed. % admin account(s) already exist. Use manage_admin_account from an authenticated Super Admin or contact database administrator.', v_admin_count;
  end if;

  -- Target user must already exist in auth.users
  select id, email into v_user
  from auth.users
  where id = p_user_uid;

  if not found then
    raise exception 'Target user UUID % not found in auth.users. Please create the user first in Supabase Dashboard -> Authentication -> Users.', p_user_uid;
  end if;

  insert into public.admins (uid, email, role, created_at, updated_at)
  values (
    v_user.id,
    lower(trim(coalesce(nullif(v_user.email, ''), 'admin@fuglucollection.local'))),
    'super_admin',
    now(),
    now()
  )
  on conflict (uid) do update
  set role = 'super_admin',
      updated_at = now();

  return jsonb_build_object(
    'success', true,
    'uid', v_user.id,
    'email', lower(trim(coalesce(nullif(v_user.email, ''), 'admin@fuglucollection.local'))),
    'role', 'super_admin',
    'initializedAt', now()
  );
end;
$$;

revoke all on function public.initialize_first_super_admin(uuid) from public, anon, authenticated;
grant execute on function public.initialize_first_super_admin(uuid) to service_role;

-- 4. Serialized Super Admin Account Management RPC
create or replace function public.manage_admin_account(
  p_target_uid uuid,
  p_target_email text,
  p_role text,
  p_action text -- 'upsert' or 'delete'
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_target_user record;
begin
  if p_target_uid is null then
    raise exception 'Target user UUID cannot be null.';
  end if;

  if not public.is_fuglu_admin() then
    raise exception 'Unauthorized: Admin privileges required.';
  end if;

  if not public.is_fuglu_super_admin() then
    raise exception 'Unauthorized: Only Super Admin can manage admin accounts.';
  end if;

  -- Serialize concurrent Super Admin delete/demote/upsert operations
  perform pg_advisory_xact_lock(hashtext('fuglu_admin_rbac_mutation'));

  if p_action = 'delete' then
    if p_target_uid = auth.uid() then
      raise exception 'Cannot delete your own super admin account.';
    end if;

    if exists (select 1 from public.admins where uid = p_target_uid and role = 'super_admin') then
      if (select count(*) from public.admins where role = 'super_admin' and uid <> p_target_uid) = 0 then
        raise exception 'Cannot delete the last Super Admin in the system.';
      end if;
    end if;

    delete from public.admins where uid = p_target_uid;
  elsif p_action = 'upsert' then
    if p_role not in ('admin', 'super_admin') then
      raise exception 'Invalid admin role. Role must be admin or super_admin.';
    end if;

    if p_role = 'admin' and exists (select 1 from public.admins where uid = p_target_uid and role = 'super_admin') then
      if (select count(*) from public.admins where role = 'super_admin' and uid <> p_target_uid) = 0 then
        raise exception 'Cannot demote the last Super Admin in the system.';
      end if;
    end if;

    select id, email into v_target_user
    from auth.users
    where id = p_target_uid;

    if not found then
      raise exception 'Target user UUID % not found in auth.users.', p_target_uid;
    end if;

    insert into public.admins (uid, email, role, updated_at)
    values (
      p_target_uid,
      lower(trim(coalesce(nullif(p_target_email, ''), v_target_user.email))),
      p_role,
      now()
    )
    on conflict (uid) do update
    set email = excluded.email,
        role = excluded.role,
        updated_at = now();
  else
    raise exception 'Invalid action "%". Action must be "upsert" or "delete".', p_action;
  end if;
end;
$$;

revoke all on function public.manage_admin_account(uuid, text, text, text) from public, anon;
grant execute on function public.manage_admin_account(uuid, text, text, text) to authenticated;

-- 5. Unbypassable Table Trigger Guard Protecting the Last Super Admin
create or replace function public.prevent_last_super_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  perform pg_advisory_xact_lock(hashtext('fuglu_admin_rbac_mutation'));

  if old.role = 'super_admin' then
    if tg_op = 'DELETE' then
      -- Allow Supabase Dashboard auth.users cascade deletion
      if not exists (select 1 from auth.users where id = old.uid) then
        return old;
      end if;

      if not exists (
        select 1 from public.admins
        where role = 'super_admin' and uid <> old.uid
      ) then
        raise exception 'Cannot delete the last Super Admin in the system.';
      end if;

      return old;
    elsif tg_op = 'UPDATE' and new.role <> 'super_admin' then
      if not exists (
        select 1 from public.admins
        where role = 'super_admin' and uid <> old.uid
      ) then
        raise exception 'Cannot demote the last Super Admin in the system.';
      end if;
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

revoke all on function public.prevent_last_super_admin_removal() from public, anon, authenticated;

drop trigger if exists trg_prevent_last_super_admin_removal on public.admins;
create trigger trg_prevent_last_super_admin_removal
  before update or delete on public.admins
  for each row
  execute function public.prevent_last_super_admin_removal();

-- 6. Prevent Direct PostgREST Bypass of Worker Turnstile on support_tickets
-- All public/customer support ticket submissions must go through Worker /api/support/ticket
-- (which validates Turnstile + rate limits and writes via service_role).
drop policy if exists "support_tickets_authenticated_create" on public.support_tickets;
drop policy if exists "support_tickets_admin_insert" on public.support_tickets;
create policy "support_tickets_admin_insert" on public.support_tickets
  for insert
  with check (public.is_fuglu_admin());
