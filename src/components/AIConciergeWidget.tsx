import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MessageCircle, Send, Sparkles, X } from 'lucide-react';
import type { Language, SiteCMSConfig } from '../lib/commerce';
import { t } from '../lib/i18n';
import { ATELIER_EASE } from './MotionPrimitives';

interface AIConciergeWidgetProps {
  lang: Language;
  cms: SiteCMSConfig;
  customerToken: string | null;
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
}

export function AIConciergeWidget({ lang, cms, customerToken }: AIConciergeWidgetProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [verifyPhoneLast4, setVerifyPhoneLast4] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  async function handleAsk(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'FugluSPA',
      };
      if (customerToken) headers.Authorization = `Bearer ${customerToken}`;

      const res = await fetch('/api/ai/customer-reply', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: trimmed,
          lang,
          phoneLast4: verifyPhoneLast4.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI service could not respond.');
      }
      setMessages((prev) => [...prev, { role: 'assistant', text: data.text }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'error',
          text: err instanceof Error ? err.message : 'Unable to reach AI assistant.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const hasWhatsapp = Boolean(cms.socialLinks.whatsappNumber.replace(/[^0-9]/g, ''));
  const hasMessenger = Boolean(cms.socialLinks.messengerUsername.trim());

  return (
    <div className="no-print fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2.5">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.2, ease: ATELIER_EASE }}
            className="w-[calc(100vw-2rem)] sm:w-96 bg-[#121C1A] border border-[#CE8B73]/35 rounded-xl overflow-hidden shadow-2xl"
            role="dialog"
            aria-label={t(lang, 'aiConciergeTitle')}
          >
            <div className="px-4 py-3.5 bg-[#0B1211] border-b border-[#F4EFE6]/10 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-[#F4EFE6] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#CE8B73]" aria-hidden="true" />
                  <span>{t(lang, 'aiConciergeTitle')}</span>
                </div>
                <div className="text-[11px] text-[#A9A297]">{t(lang, 'aiConciergeSubtitle')}</div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close AI assistant"
                className="w-8 h-8 rounded-md text-[#A9A297] hover:text-[#F4EFE6] hover:bg-[#172422] flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-64 overflow-y-auto p-4 space-y-3 text-sm">
              {messages.length === 0 && (
                <div className="p-3.5 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 text-xs text-[#A9A297] leading-relaxed">
                  {lang === 'bn'
                    ? 'আসসালামু আলাইকুম! ফুগলু কালেকশনের থ্রি-পিস, জুতা বা কসমেটিকসের লাইভ স্টক, সাইজ, পেমেন্ট এবং আপনার অর্ডারের স্ট্যাটাস জানতে প্রশ্ন করুন।'
                    : 'Welcome to Fuglu Collection. Ask about live stock, shoe sizes, payment methods, or your verified order status.'}
                </div>
              )}
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'ml-8 bg-[#CE8B73]/18 border border-[#CE8B73]/30 text-[#F4EFE6]'
                      : m.role === 'error'
                        ? 'bg-red-950/50 border border-red-400/30 text-red-200'
                        : 'mr-6 bg-[#0B1211] border border-[#F4EFE6]/10 text-[#F4EFE6]'
                  }`}
                >
                  {m.text}
                </div>
              ))}
              {loading && (
                <div className="mr-8 p-3 rounded-lg bg-[#0B1211] border border-[#F4EFE6]/10 text-xs text-[#A9A297]">
                  {lang === 'bn' ? 'লাইভ ডেটা যাচাই করা হচ্ছে...' : 'Checking live backend catalog...'}
                </div>
              )}
            </div>

            {/* Optional Order Verification + Configured Direct Channels */}
            <div className="px-4 py-2.5 bg-[#0B1211]/75 border-t border-[#F4EFE6]/10 space-y-2 text-[11px] text-[#A9A297]">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="ai-phone-last4" className="shrink-0">
                  {lang === 'bn' ? 'অর্ডার যাচাই (ফোন শেষ ৪):' : 'Order verify (Phone last 4):'}
                </label>
                <input
                  id="ai-phone-last4"
                  maxLength={4}
                  value={verifyPhoneLast4}
                  onChange={(e) => setVerifyPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="e.g. 0412"
                  className="w-24 px-2 py-1 rounded bg-[#121C1A] border border-[#F4EFE6]/15 font-mono-num text-[#F4EFE6] text-[11px] focus:outline-none focus:border-[#CE8B73]"
                />
              </div>

              {(hasWhatsapp || hasMessenger || cms.socialLinks.facebookUrl) && (
                <div className="flex items-center justify-between pt-1.5 border-t border-[#F4EFE6]/10">
                  <span>{lang === 'bn' ? 'সরাসরি চ্যাট:' : 'Direct channels:'}</span>
                  <div className="flex items-center gap-3">
                    {hasWhatsapp && (
                      <a
                        href={`https://wa.me/${cms.socialLinks.whatsappNumber.replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#CE8B73] hover:underline"
                      >
                        {t(lang, 'chatWhatsApp')}
                      </a>
                    )}
                    {hasMessenger && (
                      <a
                        href={`https://m.me/${cms.socialLinks.messengerUsername}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#CE8B73] hover:underline"
                      >
                        {t(lang, 'chatMessenger')}
                      </a>
                    )}
                    {cms.socialLinks.facebookUrl && (
                      <a
                        href={cms.socialLinks.facebookUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#CE8B73] hover:underline"
                      >
                        Facebook
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={handleAsk}
              className="p-3 bg-[#0B1211] border-t border-[#F4EFE6]/10 flex gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t(lang, 'aiAskPlaceholder')}
                aria-label={t(lang, 'aiAskPlaceholder')}
                className="flex-1 px-3 py-2 rounded-lg bg-[#121C1A] border border-[#F4EFE6]/15 text-xs text-[#F4EFE6] focus:outline-none focus:border-[#CE8B73]"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                aria-label={t(lang, 'send')}
                className="atelier-btn-primary px-3.5 py-2 text-xs flex items-center gap-1 disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t(lang, 'aiConciergeTitle')}
        className="px-4 py-2.5 rounded-full bg-[#CE8B73] hover:bg-[#DF9E87] text-[#0B1211] font-semibold text-xs shadow-lg flex items-center gap-2 transition-colors whitespace-nowrap"
      >
        <MessageCircle className="w-4 h-4" />
        <span>{t(lang, 'aiConciergeTitle')}</span>
      </button>
    </div>
  );
}
