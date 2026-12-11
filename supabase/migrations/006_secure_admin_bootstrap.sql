-- ============================================================================
-- FUGLU COLLECTION — Secure Super Admin Initialization & Management (006)
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 through 005.
-- Removes public bootstrap RPCs. Enforces dashboard-controlled, privileged
-- first Super Admin promotion and secure ongoing Super Admin account management.
-- ============================================================================

-- Clean up any prior temporary bootstrap RPCs
drop function if exists public.bootstrap_first_admin();
drop function if exists public.is_bootstrap_available();

-- 1. Privileged First Super Admin Initialization Function
-- Only callable by database administrator (postgres in SQL Editor / service_role).
-- Promotes an existing auth.users record (created via Supabase Dashboard) to initial Super Admin.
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

  -- 1. Transactional advisory lock to prevent concurrent initialization race conditions
  perform pg_advisory_xact_lock(hashtext('fuglu_init_super_admin'));

  -- 2. Verify if an admin already exists. Initial setup closes permanently once the first admin is initialized.
  select count(*) into v_admin_count from public.admins;
  if v_admin_count > 0 then
    raise exception 'Initial Super Admin setup is closed. % admin account(s) already exist. Use manage_admin_account from an authenticated Super Admin or contact database administrator.', v_admin_count;
  end if;

  -- 3. Verify that the target user physically exists in auth.users
  select id, email into v_user
  from auth.users
  where id = p_user_uid;

  if not found then
    raise exception 'Target user UUID % not found in auth.users. Please create the user first in Supabase Dashboard -> Authentication -> Users.', p_user_uid;
  end if;

  -- 4. Atomically insert initial Super Admin
  insert into public.admins (uid, email, role, created_at, updated_at)
  values (v_user.id, lower(trim(coalesce(v_user.email, 'admin@fuglucollection.local'))), 'super_admin', now(), now())
  on conflict (uid) do update
  set role = 'super_admin',
      updated_at = now();

  return jsonb_build_object(
    'success', true,
    'uid', v_user.id,
    'email', lower(trim(v_user.email)),
    'role', 'super_admin',
    'initializedAt', now()
  );
end;
$$;

-- Block public, anonymous, and normal authenticated users from executing this function.
-- Only the database superuser (postgres in SQL Editor) or service_role can execute.
revoke all on function public.initialize_first_super_admin(uuid) from public, anon, authenticated;
grant execute on function public.initialize_first_super_admin(uuid) to service_role;

-- 2. Super Admin Account Management Function
-- Callable ONLY by an existing authenticated Super Admin to manage other admin accounts.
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
  if not public.is_fuglu_admin() then
    raise exception 'Unauthorized: Admin privileges required.';
  end if;

  -- Strictly verify caller has super_admin role in public.admins
  if not exists (
    select 1 from public.admins
    where uid = auth.uid() and role = 'super_admin'
  ) then
    raise exception 'Unauthorized: Only Super Admin can manage admin accounts.';
  end if;

  if p_action = 'delete' then
    if p_target_uid = auth.uid() then
      raise exception 'Cannot delete your own super admin account.';
    end if;

    -- Guard against deleting the last Super Admin in the system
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

    -- Guard against demoting the last Super Admin in the system
    if p_role = 'admin' and exists (select 1 from public.admins where uid = p_target_uid and role = 'super_admin') then
      if (select count(*) from public.admins where role = 'super_admin' and uid <> p_target_uid) = 0 then
        raise exception 'Cannot demote the last Super Admin in the system.';
      end if;
    end if;

    -- Verify target user exists in auth.users
    select id, email into v_target_user
    from auth.users
    where id = p_target_uid;

    if not found then
      raise exception 'Target user UUID % not found in auth.users.', p_target_uid;
    end if;

    insert into public.admins (uid, email, role, updated_at)
    values (
      p_target_uid,
      lower(trim(coalesce(p_target_email, v_target_user.email))),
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
