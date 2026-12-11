-- ============================================================================
-- FUGLU COLLECTION — Manager Role Support & Owner/Manager Provisioning (010)
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 through 009.
--
-- Purpose:
--   1. Extends public.admins.role to support 'manager' alongside 'admin' and
--      'super_admin' with full storefront/admin read, write, and test access.
--   2. Updates public.manage_admin_account() to accept 'manager' while
--      preserving the last-super-admin protection invariant.
--   3. Links fuglucollection@gmail.com from auth.users into public.admins as
--      'manager' (without storing any password in SQL or source code).
--
-- Prerequisites in Supabase Dashboard -> Authentication -> Users:
--   Create the Auth user for fuglucollection@gmail.com with your desired
--   password (and mark Email Confirmed), then execute this migration in
--   Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Expand public.admins role check constraint to include 'manager'
alter table public.admins drop constraint if exists admins_role_check;
alter table public.admins
  add constraint admins_role_check
  check (role in ('super_admin', 'admin', 'manager'));

-- 2. Update serialized Admin Account Management RPC to support 'manager'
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
    if p_role not in ('manager', 'admin', 'super_admin') then
      raise exception 'Invalid admin role. Role must be manager, admin, or super_admin.';
    end if;

    if p_role in ('admin', 'manager') and exists (select 1 from public.admins where uid = p_target_uid and role = 'super_admin') then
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

-- 3. Provision fuglucollection@gmail.com in public.admins as 'manager' if present in auth.users
do $$
declare
  v_user_id uuid;
begin
  select id into v_user_id
  from auth.users
  where lower(email) = 'fuglucollection@gmail.com'
  order by created_at asc
  limit 1;

  if v_user_id is not null then
    insert into public.admins (uid, email, role, created_at, updated_at)
    values (v_user_id, 'fuglucollection@gmail.com', 'manager', now(), now())
    on conflict (uid) do update
    set email = excluded.email,
        role = case
          when public.admins.role = 'super_admin' then 'super_admin'
          else 'manager'
        end,
        updated_at = now();
  end if;
end
$$;
