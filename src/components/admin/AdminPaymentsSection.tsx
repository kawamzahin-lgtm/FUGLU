import type { FormEvent } from 'react';
import { CreditCard, ShieldAlert, Wallet } from 'lucide-react';
import type { Language, PaymentMethod, PaymentMethodSetting, SiteCMSConfig } from '../../lib/commerce';

interface AdminPaymentsSectionProps {
  lang: Language;
  cms: SiteCMSConfig;
  setCms: (next: SiteCMSConfig) => void;
  onSaveCms: (e: FormEvent) => Promise<void>;
}

const METHOD_KEYS: { key: PaymentMethod; label: string; hasAccountNumber: boolean }[] = [
  { key: 'cod', label: 'Cash on Delivery (COD)', hasAccountNumber: false },
  { key: 'bkash', label: 'bKash', hasAccountNumber: true },
  { key: 'nagad', label: 'Nagad', hasAccountNumber: true },
  { key: 'rocket', label: 'Rocket (DBBL)', hasAccountNumber: true },
  { key: 'card', label: 'Card / Online Gateway (SSLCommerz / Visa / MC)', hasAccountNumber: true },
];

export function AdminPaymentsSection({
  lang,
  cms,
  setCms,
  onSaveCms,
}: AdminPaymentsSectionProps) {
  function updateMethod(key: PaymentMethod, patch: Partial<PaymentMethodSetting>) {
    const current = cms.paymentConfig.methods[key];
    const updatedMethod: PaymentMethodSetting = { ...current, ...patch };
    const nextPaymentConfig = {
      ...cms.paymentConfig,
      methods: {
        ...cms.paymentConfig.methods,
        [key]: updatedMethod,
      },
    };
    if (key === 'cod' && patch.enabled !== undefined) {
      nextPaymentConfig.codEnabled = patch.enabled;
    }
    if (key === 'bkash') {
      if (patch.enabled !== undefined) nextPaymentConfig.bkashEnabled = patch.enabled;
      if (patch.accountNumber !== undefined) nextPaymentConfig.bkashNumber = patch.accountNumber;
    }
    if (key === 'nagad') {
      if (patch.enabled !== undefined) nextPaymentConfig.nagadEnabled = patch.enabled;
      if (patch.accountNumber !== undefined) nextPaymentConfig.nagadNumber = patch.accountNumber;
    }
    if (key === 'rocket') {
      if (patch.enabled !== undefined) nextPaymentConfig.rocketEnabled = patch.enabled;
      if (patch.accountNumber !== undefined) nextPaymentConfig.rocketNumber = patch.accountNumber;
    }
    if (key === 'card' && patch.enabled !== undefined) {
      nextPaymentConfig.cardEnabled = patch.enabled;
    }

    setCms({
      ...cms,
      paymentConfig: nextPaymentConfig,
    });
  }

  return (
    <form onSubmit={onSaveCms} className="space-y-6">
      <div className="bg-[#121C1A] border border-[#CE8B73]/30 rounded-xl p-5 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#CE8B73] shrink-0 mt-0.5" />
        <div className="text-xs text-[#A9A297] leading-relaxed space-y-1">
          <div className="font-semibold text-[#F4EFE6]">
            {lang === 'bn'
              ? 'পেমেন্ট গেটওয়ে ও ম্যানুয়াল ভেরিফিকেশন নীতি'
              : 'Payment Gateway & Manual Verification Transparency'}
          </div>
          <p>
            {lang === 'bn'
              ? 'কোনো ভুয়া গেটওয়ে ক্রেডেনশিয়াল বা নম্বর এখানে আগে থেকে সেট করা হয়নি। বিকাশ, নগদ ও রকেট নম্বর এখান থেকে সেট করলে চেকআউটে ম্যানুয়াল TrxID ভেরিফিকেশন হিসেবে কাজ করবে। কার্ড বা মার্চেন্ট API পেমেন্টের জন্য প্রোডাকশন .env-এ আসল API কী প্রয়োজন।'
              : 'No placeholder merchant numbers or fake gateway credentials are pre-filled. Configuring bKash, Nagad, or Rocket account numbers enables transparent manual Transaction ID collection at checkout. Live Merchant API verification (SSLCommerz / bKash Merchant / Nagad API) requires real server environment credentials.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {METHOD_KEYS.map(({ key, label, hasAccountNumber }) => {
          const m = cms.paymentConfig.methods[key];
          return (
            <div
              key={key}
              className="bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[#F4EFE6]/10 pb-3">
                <div className="flex items-center gap-2.5">
                  {key === 'card' ? (
                    <CreditCard className="w-4 h-4 text-[#CE8B73]" />
                  ) : (
                    <Wallet className="w-4 h-4 text-[#CE8B73]" />
                  )}
                  <h3 className="font-display text-lg text-[#F4EFE6]">{label}</h3>
                </div>
                <label className="flex items-center gap-2 text-xs text-[#F4EFE6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    onChange={(e) => updateMethod(key, { enabled: e.target.checked })}
                  />
                  <span>{m.enabled ? 'Enabled' : 'Disabled'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">Display Name (BN)</label>
                  <input
                    value={m.displayNameBn}
                    onChange={(e) => updateMethod(key, { displayNameBn: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">Display Name (EN)</label>
                  <input
                    value={m.displayNameEn}
                    onChange={(e) => updateMethod(key, { displayNameEn: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6]"
                  />
                </div>
              </div>

              {hasAccountNumber && (
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">
                    {key === 'card'
                      ? 'Merchant Store / Gateway Identifier'
                      : `${key.toUpperCase()} Merchant / Personal Number`}
                  </label>
                  <input
                    value={m.accountNumber || ''}
                    onChange={(e) => updateMethod(key, { accountNumber: e.target.value })}
                    placeholder={
                      key === 'card'
                        ? 'Enter SSLCommerz Store ID when ready'
                        : 'Enter verified 01XXXXXXXXX number'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs font-mono-num text-[#F4EFE6]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">
                    Checkout Instructions (BN)
                  </label>
                  <textarea
                    rows={2}
                    value={m.instructionsBn}
                    onChange={(e) => updateMethod(key, { instructionsBn: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">
                    Checkout Instructions (EN)
                  </label>
                  <textarea
                    rows={2}
                    value={m.instructionsEn}
                    onChange={(e) => updateMethod(key, { instructionsEn: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">Integration Mode</label>
                  <select
                    value={m.integrationMode}
                    onChange={(e) => {
                      const mode = e.target.value as 'manual' | 'merchant_api';
                      updateMethod(key, {
                        integrationMode: mode,
                        apiConnectionStatus: mode === 'manual' ? 'manual_only' : 'not_configured',
                      });
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6]"
                  >
                    <option value="manual">Manual Payment / COD</option>
                    <option value="merchant_api">Merchant API (External)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">Environment</label>
                  <select
                    value={m.environmentMode}
                    onChange={(e) =>
                      updateMethod(key, { environmentMode: e.target.value as 'test' | 'live' })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6]"
                  >
                    <option value="test">Test / Sandbox</option>
                    <option value="live">Live Production</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#A9A297] mb-1">API Status</label>
                  <div className="px-2.5 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 text-[11px] font-mono-num text-[#CE8B73]">
                    {m.apiConnectionStatus}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          className="px-6 py-3 rounded-lg bg-[#CE8B73] hover:bg-[#DF9E87] text-[#0B1211] font-semibold text-sm transition-colors"
        >
          {lang === 'bn' ? 'পেমেন্ট সেটিংস সংরক্ষণ করুন' : 'Save Payment Configuration'}
        </button>
      </div>
    </form>
  );
}
