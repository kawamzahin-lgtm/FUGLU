import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MessageCircle, Send, Sparkles, TicketCheck, X } from 'lucide-react';
import {
  buildMessengerUrl,
  buildWhatsAppUrl,
  isValidPublicHttpUrl,
  type CustomerPublic,
  type Language,
  type Product,
  type SiteCMSConfig,
} from '../lib/commerce';
import type { AppAuthUser } from '../lib/supabaseClient';
import { isLocalMockModeEnabled } from '../lib/supabaseService';
import { t } from '../lib/i18n';
// TODO: REMOVE BEFORE PRODUCTION
import { getMockSessionRole, getMockState, mockCreateSupportTicket, mockTrackOrder } from '../lib/mockStore';
import { ATELIER_EASE } from './MotionPrimitives';

interface AIConciergeWidgetProps {
  lang: Language;
  cms: SiteCMSConfig;
  customer: CustomerPublic | null;
  authUser: AppAuthUser | null;
  products: Product[];
  onOpenProduct: (product: Product) => void;
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
  recommendedProductIds?: string[];
  ticketId?: string | null;
}

export function AIConciergeWidget({
  lang,
  cms,
  customer,
  authUser,
  products,
  onOpenProduct,
}: AIConciergeWidgetProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [customerContact, setCustomerContact] = useState('');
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
      const trimmedOrder = orderNumber.trim();
      const useMockCtx = isLocalMockModeEnabled() && getMockSessionRole() !== 'none';
      const mockState = useMockCtx ? getMockState() : null;
      const mockOrderSummary = useMockCtx && trimmedOrder ? mockTrackOrder(trimmedOrder) : null;

      const res = await fetch('/api/agent-b', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: trimmed,
          lang,
          customerName: customer?.name || authUser?.displayName || undefined,
          customerContact:
            customerContact.trim() || customer?.phone || customer?.email || undefined,
          customerUid: authUser?.uid || null,
          orderNumber: trimmedOrder || undefined,
          ...(useMockCtx && mockState
            ? {
                mockContext: {
                  products,
                  categories: mockState.categories,
                  dhakaDeliveryFee: cms.dhakaDeliveryFee,
                  outsideDhakaDeliveryFee: cms.outsideDhakaDeliveryFee,
                  freeShippingThreshold: cms.freeShippingThreshold,
                  orderTracking: mockOrderSummary,
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Agent B could not respond.');
      }

      if (useMockCtx && data.needsSupportTicket && data.ticketId) {
        mockCreateSupportTicket({
          id: String(data.ticketId),
          source: 'agent_b',
          customerUid: authUser?.uid || null,
          customerName: customer?.name || authUser?.displayName || 'Store Visitor',
          customerContact: customerContact.trim() || customer?.phone || customer?.email || '',
          orderNumber: trimmedOrder || undefined,
          question: trimmed,
          agentReplySummary: data.reply || '',
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply || '',
          recommendedProductIds: Array.isArray(data.recommendedProductIds)
            ? data.recommendedProductIds
            : [],
          ticketId: data.ticketId || null,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'error',
          text: err instanceof Error ? err.message : 'Unable to reach Agent B concierge.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  const whatsappUrl = buildWhatsAppUrl(
    cms.socialLinks.whatsappNumber,
    orderNumber.trim()
      ? `Hello FUGLU COLLECTION concierge, I need assistance with Order ${orderNumber.trim().toUpperCase()}.`
      : undefined
  );
  const messengerUrl = buildMessengerUrl(cms.socialLinks.messengerUsername);
  const safeFacebookUrl = isValidPublicHttpUrl(cms.socialLinks.facebookUrl)
    ? cms.socialLinks.facebookUrl.trim()
    : '';

  return (
    <div className="no-print fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2.5">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.2, ease: ATELIER_EASE }}
            className="w-[calc(100vw-2rem)] sm:w-96 atelier-glass-modal rounded-2xl overflow-hidden shadow-2xl"
            role="dialog"
            aria-label={t(lang, 'aiConciergeTitle')}
          >
            <div className="px-4 py-3.5 bg-[#11110F]/90 border-b border-[#F3EEE3]/12 flex items-center justify-between">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-[#F3EEE3] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#C8A45D]" aria-hidden="true" />
                  <span>{t(lang, 'aiConciergeTitle')}</span>
                </div>
                <div className="text-[11px] text-[#9B9488]">{t(lang, 'aiConciergeSubtitle')}</div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close AI assistant"
                className="w-8 h-8 rounded-md text-[#9B9488] hover:text-[#F3EEE3] hover:bg-[#1A1916] flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-64 overflow-y-auto p-4 space-y-3 text-sm">
              {messages.length === 0 && (
                <div className="p-3.5 rounded-lg bg-[#11110F]/80 border border-[#F3EEE3]/12 text-xs text-[#9B9488] leading-relaxed">
                  {lang === 'bn'
                    ? 'আসসালামু আলাইকুম! FUGLU COLLECTION-এর থ্রি-পিস, জুতা বা কসমেটিকসের লাইভ স্টক, সাইজ, ডেলিভারি চার্জ এবং আপনার অর্ডার স্ট্যাটাস জানতে প্রশ্ন করুন।'
                    : 'Welcome to FUGLU COLLECTION. Ask about live stock, shoe sizes, delivery rules, or check an order number.'}
                </div>
              )}
              {messages.map((m, idx) => (
                <div key={idx} className="space-y-2">
                  <div
                    className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'ml-8 bg-[#C8A45D]/18 border border-[#C8A45D]/35 text-[#F3EEE3]'
                        : m.role === 'error'
                          ? 'bg-red-950/50 border border-red-400/30 text-red-200'
                          : 'mr-6 bg-[#11110F]/85 border border-[#F3EEE3]/12 text-[#F3EEE3]'
                    }`}
                  >
                    {m.text}
                  </div>
                  {m.recommendedProductIds && m.recommendedProductIds.length > 0 && (
                    <div className="mr-6 flex flex-wrap gap-1.5">
                      {m.recommendedProductIds
                        .map((id) => products.find((p) => p.id === id))
                        .filter((p): p is Product => Boolean(p))
                        .slice(0, 3)
                        .map((prod) => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => onOpenProduct(prod)}
                            className="px-2.5 py-1 rounded bg-[#11110F] border border-[#C8A45D]/45 text-[11px] text-[#C8A45D] hover:bg-[#C8A45D]/15 transition-colors text-left"
                          >
                            {lang === 'bn' ? prod.titleBn : prod.titleEn}
                          </button>
                        ))}
                    </div>
                  )}
                  {m.ticketId && (
                    <div className="mr-6 px-3 py-2 rounded-lg bg-[#C8A45D]/14 border border-[#C8A45D]/35 text-[11px] text-[#F3EEE3] flex items-center gap-2">
                      <TicketCheck className="w-3.5 h-3.5 text-[#C8A45D] shrink-0" />
                      <span>
                        {lang === 'bn'
                          ? `সাপোর্ট টিকিট খোলা হয়েছে: ${m.ticketId}`
                          : `Support ticket opened: ${m.ticketId}`}
                      </span>
                    </div>
                  )}
                </div>
              ))}
              {loading && (
                <div className="mr-8 p-3 rounded-lg bg-[#11110F]/85 border border-[#F3EEE3]/12 text-xs text-[#9B9488]">
                  {lang === 'bn' ? 'লাইভ ক্যাটালগ যাচাই করা হচ্ছে...' : 'Checking live catalog...'}
                </div>
              )}
            </div>

            <div className="px-4 py-2.5 bg-[#11110F]/80 border-t border-[#F3EEE3]/12 space-y-2 text-[11px] text-[#9B9488]">
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={orderNumber}
                  onChange={(e) => setOrderNumber(e.target.value)}
                  placeholder={lang === 'bn' ? 'অর্ডার # (ঐচ্ছিক)' : 'Order # (optional)'}
                  aria-label="Order Number for AI Lookup"
                  className="px-2 py-1.5 rounded bg-[#1A1916] border border-[#F3EEE3]/18 font-mono-num text-[#F3EEE3] text-[11px] focus:outline-none focus:border-[#C8A45D]"
                />
                <input
                  value={customerContact}
                  onChange={(e) => setCustomerContact(e.target.value)}
                  placeholder={lang === 'bn' ? 'ফোন/ইমেইল (ঐচ্ছিক)' : 'Phone/Email (optional)'}
                  aria-label="Contact info for support ticket"
                  className="px-2 py-1.5 rounded bg-[#1A1916] border border-[#F3EEE3]/18 text-[#F3EEE3] text-[11px] focus:outline-none focus:border-[#C8A45D]"
                />
              </div>

              {(whatsappUrl || messengerUrl || safeFacebookUrl) && (
                <div className="flex items-center justify-between pt-1.5 border-t border-[#F3EEE3]/10">
                  <span>{lang === 'bn' ? 'সরাসরি চ্যাট:' : 'Direct channels:'}</span>
                  <div className="flex items-center gap-3">
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8A45D] hover:underline"
                      >
                        {t(lang, 'chatWhatsApp')}
                      </a>
                    )}
                    {messengerUrl && (
                      <a
                        href={messengerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8A45D] hover:underline"
                      >
                        {t(lang, 'chatMessenger')}
                      </a>
                    )}
                    {safeFacebookUrl && (
                      <a
                        href={safeFacebookUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#C8A45D] hover:underline"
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
              className="p-3 bg-[#11110F] border-t border-[#F3EEE3]/12 flex gap-2"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={t(lang, 'aiAskPlaceholder')}
                aria-label={t(lang, 'aiAskPlaceholder')}
                className="flex-1 px-3 py-2 rounded-lg bg-[#1A1916] border border-[#F3EEE3]/18 text-xs text-[#F3EEE3] focus:outline-none focus:border-[#C8A45D]"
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
        className="px-4 py-2.5 rounded-full bg-[#11110F] hover:bg-[#1A1916] text-[#F3EEE3] border border-[#C8A45D]/60 font-semibold text-xs shadow-xl flex items-center gap-2 transition-colors whitespace-nowrap"
      >
        <MessageCircle className="w-4 h-4 text-[#C8A45D]" />
        <span>{t(lang, 'aiConciergeTitle')}</span>
      </button>
    </div>
  );
}
