import { useState, type FormEvent } from 'react';
import {
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { AdminAccountRecord, AdminRole, Language } from '../../lib/commerce';

interface AdminRolesSectionProps {
  lang: Language;
  currentUserUid: string;
  currentUserEmail?: string | null;
  currentRole: AdminRole | null;
  adminAccounts: AdminAccountRecord[];
  loadingAdmins: boolean;
  busy: boolean;
  onManageAdmin: (params: {
    targetUid: string;
    targetEmail: string;
    role: AdminRole;
    action: 'upsert' | 'delete';
  }) => Promise<void>;
  onRefreshAdmins: () => Promise<void>;
}

const SQL_BOOTSTRAP_SNIPPET = `-- Run in Supabase Dashboard → SQL Editor after creating the first user in Authentication → Users
SELECT id, email FROM auth.users ORDER BY created_at DESC LIMIT 10;
SELECT public.initialize_first_super_admin('<TARGET_AUTH_USER_UUID>'::uuid);`;

export function AdminRolesSection({
  lang,
  currentUserUid,
  currentUserEmail,
  currentRole,
  adminAccounts,
  loadingAdmins,
  busy,
  onManageAdmin,
  onRefreshAdmins,
}: AdminRolesSectionProps) {
  const [targetUid, setTargetUid] = useState('');
  const [targetEmail, setTargetEmail] = useState('');
  const [targetRole, setTargetRole] = useState<AdminRole>('admin');
  const [copiedSql, setCopiedSql] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    targetUid: string;
    targetEmail: string;
    role: AdminRole;
    action: 'upsert' | 'delete';
    summary: string;
  } | null>(null);

  const isSuperAdmin = currentRole === 'super_admin';
  const superAdminCount = adminAccounts.filter((a) => a.role === 'super_admin').length;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!targetUid.trim() || !targetEmail.trim()) return;
    await onManageAdmin({
      targetUid: targetUid.trim(),
      targetEmail: targetEmail.trim().toLowerCase(),
      role: targetRole,
      action: 'upsert',
    });
    setTargetUid('');
    setTargetEmail('');
    setTargetRole('admin');
  }

  async function copySqlSnippet() {
    try {
      await navigator.clipboard.writeText(SQL_BOOTSTRAP_SNIPPET);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  }

  return (
    <div className="space-y-8">
      <div className="atelier-panel p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] uppercase tracking-[0.18em] text-[#8F6E2C] font-sans-ui font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'সুপাবেস অ্যাডমিন RBAC ও ভূমিকা' : 'Database-Backed Admin RBAC'}</span>
          </div>
          <h2 className="font-display text-2xl font-semibold text-[#11110F]">
            {lang === 'bn' ? 'অ্যাডমিন অ্যাকাউন্ট ও সুপার অ্যাডমিন ব্যবস্থাপনা' : 'Admin Access & Super Admin Controls'}
          </h2>
          <p className="text-xs text-[#5A5750]">
            Signed in as{' '}
            <span className="font-mono-num text-[#11110F] font-medium">
              {currentUserEmail || currentUserUid}
            </span>{' '}
            · Role:{' '}
            <span className="font-mono-num uppercase text-[#8F6E2C] font-semibold">
              {currentRole || 'admin'}
            </span>
          </p>
        </div>
        <button
          type="button"
          disabled={loadingAdmins || busy}
          onClick={() => void onRefreshAdmins()}
          className="atelier-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#8F6E2C] ${loadingAdmins ? 'animate-spin' : ''}`} />
          <span>Refresh List</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 atelier-panel border-[#C8A45D]/40 p-6 space-y-4"
        >
          <div className="border-b border-[#11110F]/10 pb-3">
            <h3 className="font-display text-xl font-semibold text-[#11110F] flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#8F6E2C]" />
              <span>Promote / Update Admin Account</span>
            </h3>
            <p className="text-xs text-[#5A5750] mt-1 leading-relaxed">
              Only a verified <span className="font-mono-num text-[#11110F]">super_admin</span> can
              promote existing Supabase Auth users by UUID via{' '}
              <span className="font-mono-num">public.manage_admin_account</span>.
            </p>
          </div>

          {!isSuperAdmin && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Your account has <span className="font-mono-num">{currentRole || 'admin'}</span> privileges.
              You can read, write, and test storefront, catalog, order, CMS, and AI features.
              Admin role modifications require a <span className="font-mono-num">super_admin</span>.
            </div>
          )}

          <div>
            <label className="block text-xs text-[#5A5750] mb-1.5">
              Supabase Auth User UUID
            </label>
            <input
              required
              disabled={!isSuperAdmin || busy}
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              placeholder="00000000-0000-0000-0000-000000000000"
              className="atelier-input text-xs py-2 font-mono-num disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs text-[#5A5750] mb-1.5">
              Registered Auth Email
            </label>
            <input
              type="email"
              required
              disabled={!isSuperAdmin || busy}
              value={targetEmail}
              onChange={(e) => setTargetEmail(e.target.value)}
              placeholder="manager@example.com"
              className="atelier-input text-xs py-2 disabled:opacity-60"
            />
          </div>

          <div>
            <label className="block text-xs text-[#5A5750] mb-1.5">Role</label>
            <select
              aria-label="Target admin role"
              disabled={!isSuperAdmin || busy}
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value as AdminRole)}
              className="atelier-input text-xs py-2 disabled:opacity-60"
            >
              <option value="manager">Manager (Read, Write &amp; Test All Features)</option>
              <option value="admin">Admin (Catalog, Orders &amp; CMS)</option>
              <option value="super_admin">Super Admin (Full RBAC + Admin Management)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={!isSuperAdmin || busy}
            className="atelier-btn-primary w-full py-2.5 text-xs disabled:opacity-50"
          >
            {busy ? 'Saving...' : 'Save Admin Role'}
          </button>

          <div className="pt-3 border-t border-[#11110F]/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#11110F] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#8F6E2C]" />
                <span>Owner First Super Admin SQL Procedure</span>
              </span>
              <button
                type="button"
                onClick={() => void copySqlSnippet()}
                className="text-[11px] text-[#8F6E2C] hover:text-[#11110F] inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedSql ? 'Copied' : 'Copy SQL'}</span>
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-[#11110F] text-[#F3EEE3] text-[11px] font-mono-num overflow-x-auto leading-relaxed">
              {SQL_BOOTSTRAP_SNIPPET}
            </pre>
          </div>
        </form>

        <div className="xl:col-span-7 atelier-panel overflow-hidden">
          <div className="px-6 py-4 border-b border-[#11110F]/10 flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold text-[#11110F]">
              Authorized Administrators ({adminAccounts.length})
            </h3>
            <span className="text-xs font-mono-num text-[#5A5750]">
              {superAdminCount} Super Admin{superAdminCount === 1 ? '' : 's'}
            </span>
          </div>

          {pendingAction && (
            <div className="mx-6 mt-4 p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5 text-xs text-amber-950">
              <div className="font-semibold">Confirm Admin Access Change</div>
              <p className="leading-relaxed">{pendingAction.summary}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const next = pendingAction;
                    setPendingAction(null);
                    await onManageAdmin({
                      targetUid: next.targetUid,
                      targetEmail: next.targetEmail,
                      role: next.role,
                      action: next.action,
                    });
                  }}
                  className="atelier-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
                >
                  Confirm Change
                </button>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="atelier-btn-secondary px-4 py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {adminAccounts.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#5A5750]">
              No admin accounts loaded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#11110F]/10">
              {adminAccounts.map((acc) => {
                const isLastSuper = acc.role === 'super_admin' && superAdminCount <= 1;
                const isSelf = acc.uid === currentUserUid;
                return (
                  <div
                    key={acc.uid}
                    className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F3EEE3]/50"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-[#11110F]">
                          {acc.email || 'Admin User'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono-num uppercase font-semibold ${
                            acc.role === 'super_admin'
                              ? 'bg-[#11110F] text-[#C8A45D]'
                              : 'bg-[#F3EEE3] text-[#5A5750] border border-[#11110F]/15'
                          }`}
                        >
                          {acc.role}
                        </span>
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px]">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-num text-[#5A5750] truncate">
                        UID: {acc.uid}
                      </div>
                    </div>

                    {isSuperAdmin && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy || (acc.role === 'super_admin' && isLastSuper)}
                          onClick={() =>
                            setPendingAction({
                              targetUid: acc.uid,
                              targetEmail: acc.email,
                              role: acc.role === 'super_admin' ? 'admin' : 'super_admin',
                              action: 'upsert',
                              summary:
                                acc.role === 'super_admin'
                                  ? `Demote ${acc.email || acc.uid} from Super Admin to standard Admin?`
                                  : `Promote ${acc.email || acc.uid} to Super Admin with full RBAC privileges?`,
                            })
                          }
                          className="atelier-btn-secondary px-3 py-1.5 text-[11px] disabled:opacity-40"
                        >
                          {acc.role === 'super_admin' ? 'Demote to Admin' : 'Make Super Admin'}
                        </button>
                        <button
                          type="button"
                          disabled={busy || isSelf || isLastSuper}
                          aria-label={`Revoke admin ${acc.email}`}
                          onClick={() =>
                            setPendingAction({
                              targetUid: acc.uid,
                              targetEmail: acc.email,
                              role: acc.role,
                              action: 'delete',
                              summary: `Permanently revoke admin access for ${acc.email || acc.uid}?`,
                            })
                          }
                          className="p-2 text-[#5A5750] hover:text-red-600 disabled:opacity-30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
