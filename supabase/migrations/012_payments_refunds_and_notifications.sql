-- ============================================================================
-- FUGLU COLLECTION — Migration 012: Direct Gateways, Refunds, Timeout
-- Reconciliation, Email Deduplication & SMS Delivery Logs
-- Safe & Idempotent: Run in Supabase SQL Editor AFTER 001 through 011.
-- ============================================================================

-- 1. Expand public.payment_transactions for multi-gateway refunds & expiry tracking
alter table public.payment_transactions
  add column if not exists gateway_tx_id text,
  add column if not exists refund_ref_id text,
  add column if not exists refund_amount_bdt numeric(12, 2),
  add column if not exists refund_status text,
  add column if not exists refund_reason text,
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_response_json jsonb not null default '{}'::jsonb,
  add column if not exists expires_at timestamptz;

do $$
declare
  v_con_name text;
begin
  for v_con_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'payment_transactions'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%initiated%'
  loop
    execute format('alter table public.payment_transactions drop constraint if exists %I', v_con_name);
  end loop;

  alter table public.payment_transactions
    add constraint payment_transactions_status_check
    check (
      status in (
        'initiated',
        'validated',
        'failed',
        'cancelled',
        'expired',
        'refund_pending',
        'refunded',
        'amount_mismatch',
        'currency_mismatch'
      )
    );
end $$;

create index if not exists idx_payment_tx_gateway_status
  on public.payment_transactions(gateway, status, created_at desc);

create index if not exists idx_payment_tx_expires_at
  on public.payment_transactions(expires_at)
  where status = 'initiated' and expires_at is not null;

-- 2. Prevent duplicate transactional email sends per (order_number, template)
do $$
begin
  if not exists (
    select 1
    from public.email_logs
    where status = 'sent' and order_number is not null
    group by order_number, template
    having count(*) > 1
  ) then
    create unique index if not exists uq_email_logs_order_template_sent
      on public.email_logs(order_number, template)
      where status = 'sent' and order_number is not null;
  end if;
end $$;

-- 3. Transactional SMS Delivery Logs
create table if not exists public.sms_logs (
  id text primary key,
  order_number text,
  template text not null,
  recipient_phone text not null,
  provider text not null default 'unconfigured',
  status text not null check (status in ('sent', 'failed', 'not_configured')),
  provider_message_id text,
  attempts integer not null default 1 check (attempts >= 1),
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sms_logs_order_created
  on public.sms_logs(order_number, created_at desc);

create unique index if not exists uq_sms_logs_order_template_sent
  on public.sms_logs(order_number, template)
  where status = 'sent' and order_number is not null;

alter table public.sms_logs enable row level security;

drop policy if exists "sms_logs_admin_read" on public.sms_logs;
create policy "sms_logs_admin_read" on public.sms_logs
  for select
  using (public.is_fuglu_admin());
