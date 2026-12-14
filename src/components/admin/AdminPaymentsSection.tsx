import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  CreditCard,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type {
  GatewayHealthStatusMap,
  Language,
  PaymentMethod,
  PaymentMethodSetting,
  PaymentTransactionRecord,
  SiteCMSConfig,
} from '../../lib/commerce';
import {
  fetchAdminPaymentTransactions,
  fetchGatewayHealthStatus,
  initiateAdminGatewayRefund,
  reconcileAdminPaymentTransaction,
} from '../../lib/supabaseService';

interface AdminPaymentsSectionProps {
  lang: Language;
  cms: SiteCMSConfig;
  setCms: (next: SiteCMSConfig) => void;
  onSaveCms: (e: FormEvent) => Promise<void>;
  onTransactionsChanged?: () => void;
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
  onTransactionsChanged,
}: AdminPaymentsSectionProps) {
  const [health, setHealth] = useState<GatewayHealthStatusMap | null>(null);
  const [transactions, setTransactions] = useState<PaymentTransactionRecord[]>([]);
  const [txGatewayFilter, setTxGatewayFilter] = useState('all');
  const [txOrderSearch, setTxOrderSearch] = useState('');
  const [loadingTx, setLoadingTx] = useState(false);
  const [txBusyId, setTxBusyId] = useState<string | null>(null);
  const [txNotice, setTxNotice] = useState('');
  const [txError, setTxError] = useState('');

  // Inline refund target state
  const [refundTarget, setRefundTarget] = useState<PaymentTransactionRecord | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundReasonInput, setRefundReasonInput] = useState('Customer refund request');

  const loadTransactions = useCallback(
    async (gateway = txGatewayFilter, orderNumber = txOrderSearch) => {
      setLoadingTx(true);
      setTxError('');
      try {
        const rows = await fetchAdminPaymentTransactions({
          gateway,
          orderNumber,
          limit: 40,
        });
        setTransactions(rows);
      } catch (err) {
        setTxError(err instanceof Error ? err.message : 'Unable to load gateway transactions.');
      } finally {
        setLoadingTx(false);
      }
    },
    [txGatewayFilter, txOrderSearch]
  );

  useEffect(() => {
    let active = true;
    void fetchGatewayHealthStatus().then((h) => {
      if (active && h) {
        setHealth(h);
      }
    });
    void loadTransactions('all', '');
    return () => {
      active = false;
    };
  }, [loadTransactions]);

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

  async function handleReconcileTransaction(tx: PaymentTransactionRecord) {
    setTxBusyId(tx.id);
    setTxError('');
    setTxNotice('');
    try {
      const res = await reconcileAdminPaymentTransaction(tx.tranId, true);
      setTxNotice(
        `${tx.orderNumber}: ${res.message || res.outcome || 'Transaction checked.'}${
          res.stockRestored ? ' Stock restored.' : ''
        }`
      );
      await loadTransactions();
      onTransactionsChanged?.();
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Failed to reconcile transaction.');
    } finally {
      setTxBusyId(null);
    }
  }

  async function handleSubmitRefund(e: FormEvent) {
    e.preventDefault();
    if (!refundTarget) return;
    const amount = Number(refundAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setTxError('Enter a valid positive refund amount in BDT.');
      return;
    }
    setTxBusyId(refundTarget.id);
    setTxError('');
    setTxNotice('');
    try {
      const res = await initiateAdminGatewayRefund({
        orderNumber: refundTarget.orderNumber,
        gateway: refundTarget.gateway,
        amountBDT: amount,
        reason: refundReasonInput.trim() || 'Admin refund request',
      });
      setTxNotice(
        `${refundTarget.orderNumber}: ${res.message || `Refund status: ${res.refundStatus || 'submitted'}`}${
          res.refundRefId ? ` (Ref: ${res.refundRefId})` : ''
        }`
      );
      setRefundTarget(null);
      await loadTransactions();
      onTransactionsChanged?.();
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Failed to initiate refund.');
    } finally {
      setTxBusyId(null);
    }
  }

  async function handleCheckRefundStatus(tx: PaymentTransactionRecord) {
    if (!tx.refundRefId) return;
    setTxBusyId(tx.id);
    setTxError('');
    setTxNotice('');
    try {
      const res = await initiateAdminGatewayRefund({ refundRefId: tx.refundRefId });
      setTxNotice(
        `${tx.orderNumber}: ${res.message || `Refund status: ${res.refundStatus || 'updated'}`}`
      );
      await loadTransactions();
      onTransactionsChanged?.();
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Failed to check refund status.');
    } finally {
      setTxBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="atelier-panel border-[#C8A45D]/45 p-5 sm:p-6 flex items-start gap-3.5">
        <ShieldAlert className="w-5 h-5 text-[#8F6E2C] shrink-0 mt-0.5" />
        <div className="text-xs text-[#5C574E] leading-relaxed space-y-1.5">
          <div className="font-semibold text-sm text-[#11110F]">
            {lang === 'bn'
              ? 'পেমেন্ট গেটওয়ে ও ম্যানুয়াল ভেরিফিকেশন নীতি'
              : 'Payment Gateway & Verification Policy'}
          </div>
          <p>
            {lang === 'bn'
              ? 'কোনো ভুয়া গেটওয়ে ক্রেডেনশিয়াল বা নম্বর এখানে আগে থেকে সেট করা হয়নি। বিকাশ, নগদ ও রকেটে Manual মোড রাখলে চেকআউটে ক্রেতা TrxID জমা দেবেন। bKash এবং Nagad-এ Merchant API মোড চালু করতে সার্ভার এনভায়রনমেন্ট ভ্যারিয়েবল কনফিগার থাকতে হবে।'
              : 'No placeholder merchant credentials are pre-filled. Setting bKash, Nagad, or Rocket to Manual mode collects verified account TrxIDs at checkout. Switching bKash or Nagad to Merchant API redirects directly to their official gateways once server secrets are configured. DBBL Rocket Merchant API remains fail-closed until bank onboarding is completed.'}
          </p>
        </div>
      </div>

      {/* Runtime Readiness Matrix */}
      <div className="atelier-panel p-5 sm:p-6 space-y-4 border-[#11110F]/15">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#11110F]">
            <ShieldCheck className="w-4 h-4 text-[#8F6E2C]" />
            <span>Server Runtime Readiness Matrix</span>
          </div>
          <span className="text-[11px] font-mono-num text-[#5C574E]">
            Live read from /api/health (secrets stay server-side)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-1">
            <div className="font-semibold text-[#11110F]">SSLCommerz (Card / Wallet)</div>
            <span
              className={`inline-block px-2 py-0.5 rounded font-mono-num text-[11px] ${
                health?.sslcommerz?.configured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {health?.sslcommerz?.configured
                ? health.sslcommerz.sandbox
                  ? 'Configured (Sandbox)'
                  : 'Configured (Live)'
                : 'Awaiting SSLCZ_STORE_ID / SSLCZ_STORE_PASSWD'}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-1">
            <div className="font-semibold text-[#11110F]">bKash Tokenized Checkout</div>
            <span
              className={`inline-block px-2 py-0.5 rounded font-mono-num text-[11px] ${
                health?.bkash?.configured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {health?.bkash?.configured
                ? health.bkash.sandbox
                  ? 'Configured (Sandbox)'
                  : 'Configured (Live)'
                : 'Awaiting BKASH_* Server Secrets'}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-1">
            <div className="font-semibold text-[#11110F]">Nagad Merchant PGW</div>
            <span
              className={`inline-block px-2 py-0.5 rounded font-mono-num text-[11px] ${
                health?.nagad?.configured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {health?.nagad?.configured
                ? health.nagad.sandbox
                  ? 'Configured (Sandbox)'
                  : 'Configured (Live)'
                : 'Awaiting NAGAD_* Server Secrets'}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-1">
            <div className="font-semibold text-[#11110F]">DBBL Rocket Direct API</div>
            <span className="inline-block px-2 py-0.5 rounded font-mono-num text-[11px] bg-amber-50 text-amber-900 border border-amber-200">
              {health?.rocket?.integrationBlockedReason
                ? 'Fail-Closed · Bank Onboarding Required'
                : 'Manual TrxID Mode Recommended'}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-1">
            <div className="font-semibold text-[#11110F]">Transactional SMS</div>
            <span
              className={`inline-block px-2 py-0.5 rounded font-mono-num text-[11px] ${
                health?.sms?.configured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {health?.sms?.configured
                ? `Configured (${health.sms.provider})`
                : 'Awaiting SMS Gateway Secrets'}
            </span>
          </div>

          <div className="p-3 rounded-lg bg-[#F3EEE3] border border-[#11110F]/10 space-y-1">
            <div className="font-semibold text-[#11110F]">Transactional Email</div>
            <span
              className={`inline-block px-2 py-0.5 rounded font-mono-num text-[11px] ${
                health?.emailConfigured
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border border-amber-200'
              }`}
            >
              {health?.emailConfigured
                ? 'Configured (Resend / Postmark)'
                : 'Awaiting RESEND_API_KEY / POSTMARK_SERVER_TOKEN'}
            </span>
          </div>
        </div>

        <div className="text-[11px] text-[#5C574E] font-mono-num leading-relaxed">
          Callbacks: /api/payments/sslcommerz/&#123;success,fail,cancel,ipn&#125; ·
          /api/payments/bkash/callback · /api/payments/nagad/callback ·
          /api/payments/rocket/callback
        </div>
      </div>

      {/* CMS Payment Methods Configuration Form */}
      <form onSubmit={onSaveCms} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {METHOD_KEYS.map(({ key, label, hasAccountNumber }) => {
            const m = cms.paymentConfig.methods[key];
            const runtimeReady =
              (key === 'card' && Boolean(health?.sslcommerz?.configured)) ||
              (key === 'bkash' && Boolean(health?.bkash?.configured)) ||
              (key === 'nagad' && Boolean(health?.nagad?.configured));

            return (
              <div
                key={key}
                className={`atelier-panel p-5 sm:p-6 space-y-4 transition-colors ${
                  m.enabled ? 'border-[#C8A45D]/55' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-3 border-b border-[#11110F]/10 pb-3.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {key === 'card' ? (
                      <CreditCard className="w-4 h-4 text-[#8F6E2C] shrink-0" />
                    ) : (
                      <Wallet className="w-4 h-4 text-[#8F6E2C] shrink-0" />
                    )}
                    <h3 className="font-display text-lg font-semibold text-[#11110F] truncate">
                      {label}
                    </h3>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[#11110F] cursor-pointer shrink-0 select-none">
                    <input
                      type="checkbox"
                      checked={m.enabled}
                      onChange={(e) => updateMethod(key, { enabled: e.target.checked })}
                      className="accent-[#11110F]"
                    />
                    <span className={m.enabled ? 'text-[#8F6E2C] font-semibold' : 'text-[#5C574E]'}>
                      {m.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">
                      Display Name (BN)
                    </label>
                    <input
                      value={m.displayNameBn}
                      onChange={(e) => updateMethod(key, { displayNameBn: e.target.value })}
                      className="atelier-input text-xs py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">
                      Display Name (EN)
                    </label>
                    <input
                      value={m.displayNameEn}
                      onChange={(e) => updateMethod(key, { displayNameEn: e.target.value })}
                      className="atelier-input text-xs py-2"
                    />
                  </div>
                </div>

                {hasAccountNumber && (
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">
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
                      className="atelier-input text-xs py-2 font-mono-num"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">
                      Checkout Instructions (BN)
                    </label>
                    <textarea
                      rows={2}
                      value={m.instructionsBn}
                      onChange={(e) => updateMethod(key, { instructionsBn: e.target.value })}
                      className="atelier-input text-xs py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">
                      Checkout Instructions (EN)
                    </label>
                    <textarea
                      rows={2}
                      value={m.instructionsEn}
                      onChange={(e) => updateMethod(key, { instructionsEn: e.target.value })}
                      className="atelier-input text-xs py-2"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">
                      Integration Mode
                    </label>
                    <select
                      value={m.integrationMode}
                      onChange={(e) => {
                        const mode = e.target.value as 'manual' | 'merchant_api';
                        updateMethod(key, {
                          integrationMode: mode,
                          apiConnectionStatus:
                            mode === 'manual'
                              ? 'manual_only'
                              : runtimeReady
                                ? 'configured'
                                : 'not_configured',
                        });
                      }}
                      className="atelier-input text-xs py-2"
                    >
                      <option value="manual">Manual Payment / COD</option>
                      <option value="merchant_api">Merchant API (External)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">Environment</label>
                    <select
                      value={m.environmentMode}
                      onChange={(e) =>
                        updateMethod(key, { environmentMode: e.target.value as 'test' | 'live' })
                      }
                      className="atelier-input text-xs py-2"
                    >
                      <option value="test">Test / Sandbox</option>
                      <option value="live">Live Production</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#5C574E] mb-1.5">API Status</label>
                    <div className="px-3 py-2 rounded-lg bg-[#F3EEE3] border border-[#11110F]/12 text-[11px] font-mono-num text-[#8F6E2C] truncate">
                      {m.integrationMode === 'merchant_api' && runtimeReady
                        ? 'configured (server)'
                        : m.apiConnectionStatus}
                    </div>
                  </div>
                </div>

                {key === 'rocket' && m.integrationMode === 'merchant_api' && (
                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                    Direct DBBL Rocket Merchant API requires bank onboarding and fails closed (503) at checkout. Switch Rocket to Manual Payment to accept customer TrxID verification.
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end">
          <button type="submit" className="atelier-btn-primary px-6 py-3 text-sm">
            {lang === 'bn' ? 'পেমেন্ট সেটিংস সংরক্ষণ করুন' : 'Save Payment Configuration'}
          </button>
        </div>
      </form>

      {/* Gateway Transactions Ledger, Reconciliation & Refund Console */}
      <div className="atelier-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#11110F]/10 pb-3.5">
          <div>
            <h3 className="font-display text-xl font-semibold text-[#11110F]">
              Gateway Transactions & Refund Console ({transactions.length})
            </h3>
            <p className="text-xs text-[#5C574E]">
              Inspect SSLCommerz, bKash, and Nagad sessions, verify/expire abandoned checkouts, and issue gateway refunds.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter transactions by gateway"
              value={txGatewayFilter}
              onChange={(e) => {
                const nextGw = e.target.value;
                setTxGatewayFilter(nextGw);
                void loadTransactions(nextGw, txOrderSearch);
              }}
              className="atelier-input text-xs py-1.5 px-2.5 w-auto"
            >
              <option value="all">All Gateways</option>
              <option value="sslcommerz">SSLCommerz</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
            </select>
            <input
              value={txOrderSearch}
              onChange={(e) => setTxOrderSearch(e.target.value.toUpperCase())}
              placeholder="Order # (e.g. FC-2026-...)"
              className="atelier-input text-xs py-1.5 px-3 w-44 font-mono-num uppercase"
            />
            <button
              type="button"
              disabled={loadingTx}
              onClick={() => void loadTransactions(txGatewayFilter, txOrderSearch)}
              className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#8F6E2C] ${loadingTx ? 'animate-spin' : ''}`} />
              <span>{loadingTx ? 'Loading...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {txNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{txNotice}</span>
          </div>
        )}
        {txError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {txError}
          </div>
        )}

        {refundTarget && (
          <form
            onSubmit={handleSubmitRefund}
            className="p-4 rounded-xl bg-[#F3EEE3] border border-[#C8A45D]/50 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#11110F]">
                Initiate {refundTarget.gateway.toUpperCase()} Refund · Order {refundTarget.orderNumber}
              </span>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="text-[#5C574E] hover:text-[#11110F] underline"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#5C574E] mb-1">
                  Refund Amount (BDT · Max {refundTarget.amountBDT})
                </label>
                <input
                  type="number"
                  min={1}
                  max={refundTarget.amountBDT}
                  step="0.01"
                  required
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  className="atelier-input text-xs py-1.5 font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-[#5C574E] mb-1">Refund Reason</label>
                <input
                  required
                  value={refundReasonInput}
                  onChange={(e) => setRefundReasonInput(e.target.value)}
                  className="atelier-input text-xs py-1.5"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={txBusyId === refundTarget.id}
                className="atelier-btn-primary px-4 py-2 text-xs disabled:opacity-50"
              >
                {txBusyId === refundTarget.id ? 'Processing Refund...' : 'Confirm Gateway Refund'}
              </button>
            </div>
          </form>
        )}

        {transactions.length === 0 ? (
          <p className="text-xs text-[#5C574E]">
            No online gateway transactions recorded yet for the selected filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F3EEE3] text-[10px] uppercase tracking-wider text-[#5A5750] border-b border-[#11110F]/10">
                <tr>
                  <th className="text-left px-3 py-2.5">Order / Gateway</th>
                  <th className="text-left px-3 py-2.5">Transaction IDs</th>
                  <th className="text-right px-3 py-2.5">Amount</th>
                  <th className="text-left px-3 py-2.5">Status</th>
                  <th className="text-left px-3 py-2.5">Refund</th>
                  <th className="text-right px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#11110F]/10">
                {transactions.map((tx) => {
                  const isBusy = txBusyId === tx.id;
                  const canReconcile = tx.status === 'initiated';
                  const canRefund =
                    tx.status === 'validated' &&
                    (tx.gateway === 'sslcommerz' || tx.gateway === 'bkash') &&
                    tx.refundStatus !== 'refunded';
                  const canCheckRefundStatus =
                    tx.gateway === 'sslcommerz' &&
                    Boolean(tx.refundRefId) &&
                    tx.refundStatus !== 'refunded';

                  return (
                    <tr key={tx.id} className="hover:bg-[#F3EEE3]/50">
                      <td className="px-3 py-2.5 font-mono-num">
                        <div className="font-semibold text-[#8F6E2C]">{tx.orderNumber}</div>
                        <div className="uppercase text-[10px] text-[#5C574E]">{tx.gateway}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono-num text-[11px] text-[#11110F]">
                        <div className="truncate max-w-[200px]">{tx.tranId}</div>
                        {(tx.gatewayTxId || tx.bankTranId || tx.valId) && (
                          <div className="text-[10px] text-[#5C574E] truncate max-w-[200px]">
                            GW: {tx.gatewayTxId || tx.bankTranId || tx.valId}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-semibold text-[#11110F]">
                        {tx.currency} {tx.amountBDT.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded font-mono-num text-[10px] uppercase font-semibold border ${
                            tx.status === 'validated'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : tx.status === 'refunded' || tx.status === 'refund_pending'
                                ? 'bg-sky-50 text-sky-800 border-sky-200'
                                : tx.status === 'failed' ||
                                    tx.status === 'cancelled' ||
                                    tx.status === 'expired' ||
                                    tx.status === 'amount_mismatch'
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {tx.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] font-mono-num text-[#5C574E]">
                        {tx.refundStatus ? (
                          <div>
                            <div className="uppercase text-[#11110F]">{tx.refundStatus}</div>
                            {tx.refundAmountBDT ? <div>BDT {tx.refundAmountBDT}</div> : null}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        {canReconcile && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReconcileTransaction(tx)}
                            className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3 text-[#8F6E2C]" />
                            <span>Verify / Expire</span>
                          </button>
                        )}
                        {canRefund && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRefundTarget(tx);
                              setRefundAmountInput(String(tx.amountBDT));
                              setRefundReasonInput('Customer refund request');
                            }}
                            className="atelier-btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3 text-[#8F6E2C]" />
                            <span>Refund</span>
                          </button>
                        )}
                        {canCheckRefundStatus && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCheckRefundStatus(tx)}
                            className="atelier-btn-secondary px-2.5 py-1 text-[11px] disabled:opacity-50"
                          >
                            Check Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

