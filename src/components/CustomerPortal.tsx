import { useState, type FormEvent } from 'react';
import { LogOut, Package, Save, User } from 'lucide-react';
import { formatBDT, type CustomerPublic, type Language, type Order } from '../lib/commerce';
import { t } from '../lib/i18n';

interface CustomerPortalProps {
  lang: Language;
  customer: CustomerPublic | null;
  customerToken: string | null;
  customerOrders: Order[];
  onAuthSuccess: (token: string, customer: CustomerPublic, orders: Order[]) => void;
  onProfileUpdated: (customer: CustomerPublic) => void;
  onLogout: () => void;
}

export function CustomerPortal({
  lang,
  customer,
  customerToken,
  customerOrders,
  onAuthSuccess,
  onProfileUpdated,
  onLogout,
}: CustomerPortalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Dhaka');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Profile editor state when signed in
  const [editName, setEditName] = useState(customer?.name || '');
  const [editPhone, setEditPhone] = useState(customer?.phone || '');
  const [editCity, setEditCity] = useState(customer?.defaultCity || 'Dhaka');
  const [editAddress, setEditAddress] = useState(customer?.defaultAddress || '');
  const [profileNotice, setProfileNotice] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { email, password }
          : { name, email, phone, password, defaultAddress: address, defaultCity: city };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'FugluSPA',
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Authentication failed');

      const meRes = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${data.token}` },
      });
      const meData = meRes.ok ? await meRes.json() : { orders: [] };
      setEditName(data.customer.name || '');
      setEditPhone(data.customer.phone || '');
      setEditCity(data.customer.defaultCity || 'Dhaka');
      setEditAddress(data.customer.defaultAddress || '');
      onAuthSuccess(data.token, data.customer, meData.orders || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice('');
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'FugluSPA',
      };
      if (customerToken) headers.Authorization = `Bearer ${customerToken}`;
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          name: editName,
          phone: editPhone,
          defaultCity: editCity,
          defaultAddress: editAddress,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      onProfileUpdated(data.customer);
      setProfileNotice(lang === 'bn' ? 'প্রোফাইল তথ্য সংরক্ষিত হয়েছে।' : 'Profile details saved.');
    } catch (err) {
      setProfileNotice(err instanceof Error ? err.message : 'Update error');
    } finally {
      setSavingProfile(false);
    }
  }

  if (customer) {
    return (
      <div className="max-w-5xl mx-auto px-6 py-12 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#F4EFE6]/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[#CE8B73]/15 border border-[#CE8B73]/40 flex items-center justify-center text-[#CE8B73]">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-semibold text-[#F4EFE6]">
                {customer.name}
              </h1>
              <p className="text-xs text-[#A9A297]">
                {customer.email} · {customer.phone || '—'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 rounded-lg border border-[#F4EFE6]/15 text-xs text-[#F4EFE6] hover:border-[#CE8B73] flex items-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t(lang, 'logout')}</span>
          </button>
        </div>

        {/* Profile Management */}
        <form
          onSubmit={handleUpdateProfile}
          className="bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F4EFE6]">
              {lang === 'bn' ? 'ডেলিভারি প্রোফাইল ও ঠিকানা' : 'Saved Delivery Profile'}
            </h2>
            {profileNotice && (
              <span className="text-xs text-[#CE8B73]">{profileNotice}</span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="prof-name">
                {t(lang, 'fullName')}
              </label>
              <input
                id="prof-name"
                value={editName || customer.name}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="prof-phone">
                {t(lang, 'phone')}
              </label>
              <input
                id="prof-phone"
                value={editPhone}
                placeholder={customer.phone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 font-mono-num text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="prof-city">
                {t(lang, 'city')}
              </label>
              <input
                id="prof-city"
                value={editCity}
                placeholder={customer.defaultCity}
                onChange={(e) => setEditCity(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-[#F4EFE6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A9A297] mb-1" htmlFor="prof-addr">
                {t(lang, 'address')}
              </label>
              <input
                id="prof-addr"
                value={editAddress}
                placeholder={customer.defaultAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-[#F4EFE6]"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 rounded-lg bg-[#CE8B73] text-[#0B1211] text-xs font-semibold flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'প্রোফাইল আপডেট করুন' : 'Save Profile'}</span>
            </button>
          </div>
        </form>

        <div className="space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F4EFE6] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#CE8B73]" />
            <span>{t(lang, 'trackOrders')}</span>
          </h2>

          {customerOrders.length === 0 ? (
            <div className="p-8 rounded-xl bg-[#121C1A] border border-[#F4EFE6]/10 text-center text-sm text-[#A9A297]">
              {lang === 'bn'
                ? 'আপনার অ্যাকাউন্টে এখনো কোনো অর্ডার নেই।'
                : 'No orders placed under this customer account yet.'}
            </div>
          ) : (
            <div className="space-y-4">
              {customerOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="bg-[#121C1A] border border-[#F4EFE6]/12 rounded-xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="font-mono-num font-semibold text-[#CE8B73]">
                      {ord.orderNumber}
                    </div>
                    <div className="text-xs text-[#A9A297]">
                      {new Date(ord.createdAt).toLocaleDateString()} ·{' '}
                      <span className="uppercase text-[#F4EFE6]">{ord.status}</span>
                    </div>
                  </div>
                  <div className="text-xs text-[#A9A297]">
                    {ord.items.map((i) => `${lang === 'bn' ? i.titleBn : i.titleEn} × ${i.quantity}`).join(', ')}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#F4EFE6]/10 text-sm">
                    <span className="text-xs text-[#A9A297] uppercase">
                      {ord.paymentMethod} ({ord.paymentVerificationStatus || 'pending'})
                    </span>
                    <span className="font-mono-num font-semibold text-[#F4EFE6]">
                      {formatBDT(ord.totalBDT, lang)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-6 py-16">
      <div className="bg-[#121C1A] border border-[#F4EFE6]/15 rounded-xl p-7 space-y-6 atelier-card-shadow">
        <div className="space-y-1">
          <div className="text-xs text-[#CE8B73] tracking-wide font-sans-ui">
            {t(lang, 'customerPortal')}
          </div>
          <h1 className="font-display text-2xl font-semibold text-[#F4EFE6]">
            {mode === 'login' ? t(lang, 'customerLogin') : t(lang, 'customerRegister')}
          </h1>
          <p className="text-xs text-[#A9A297]">
            {lang === 'bn'
              ? 'এটি সাধারণ ক্রেতাদের আলাদা লগইন পোর্টাল। অর্ডার ট্র্যাক ও ইনভয়েস দেখুন।'
              : 'Dedicated shopper portal to track orders and manage delivery preferences.'}
          </p>
        </div>

        <div className="grid grid-cols-2 p-1 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 text-xs">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2 rounded-md font-medium transition-colors ${
              mode === 'login' ? 'bg-[#CE8B73] text-[#0B1211]' : 'text-[#A9A297]'
            }`}
          >
            {t(lang, 'customerLogin')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`py-2 rounded-md font-medium transition-colors ${
              mode === 'register' ? 'bg-[#CE8B73] text-[#0B1211]' : 'text-[#A9A297]'
            }`}
          >
            {t(lang, 'customerRegister')}
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-400/30 text-xs text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cust-name">
                  {t(lang, 'fullName')}
                </label>
                <input
                  id="cust-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cust-phone">
                    {t(lang, 'phone')}
                  </label>
                  <input
                    id="cust-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm font-mono-num text-[#F4EFE6]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cust-city">
                    {t(lang, 'city')}
                  </label>
                  <input
                    id="cust-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cust-addr">
                  {t(lang, 'address')}
                </label>
                <input
                  id="cust-addr"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cust-email">
              Email
            </label>
            <input
              id="cust-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A9A297] mb-1" htmlFor="cust-pass">
              Password
            </label>
            <input
              id="cust-pass"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/15 text-sm text-[#F4EFE6]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-lg bg-[#CE8B73] hover:bg-[#DF9E87] text-[#0B1211] font-semibold text-sm transition-colors disabled:opacity-50"
          >
            {loading
              ? '...'
              : mode === 'login'
                ? t(lang, 'customerLogin')
                : t(lang, 'customerRegister')}
          </button>
        </form>
      </div>
    </div>
  );
}
