import type { TrackingConfig } from './commerce';

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
  }
}

export type MetaStandardEventName =
  | 'PageView'
  | 'ViewContent'
  | 'AddToCart'
  | 'InitiateCheckout'
  | 'Purchase';

export interface StoreTrackingEventParams {
  eventName: MetaStandardEventName;
  valueBDT?: number;
  orderNumber?: string;
  contentIds?: string[];
  contentName?: string;
  userEmail?: string;
  userPhone?: string;
  externalId?: string;
}

const ENV_FALLBACK_META_PIXEL_ID = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_META_PIXEL_ID) ||
  ''
).trim();

let injectedGtmId = '';
let injectedPixelId = '';

export function createMetaEventId(prefix = 'fc'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function resolveEffectiveMetaPixelId(config: Partial<TrackingConfig>): string {
  const configured = (config.metaPixelId || '').trim();
  if (/^[0-9]{8,20}$/.test(configured)) return configured;
  if (/^[0-9]{8,20}$/.test(ENV_FALLBACK_META_PIXEL_ID)) return ENV_FALLBACK_META_PIXEL_ID;
  return '';
}

export function buildMetaRelayPayload(
  params: StoreTrackingEventParams,
  eventId: string,
  eventSourceUrl: string
) {
  return {
    eventName: params.eventName,
    eventId,
    eventSourceUrl,
    valueBDT: params.valueBDT,
    currency: 'BDT' as const,
    orderNumber: params.orderNumber,
    contentIds: params.contentIds,
    userData: {
      email: params.userEmail,
      phone: params.userPhone,
      externalId: params.externalId,
    },
  };
}

export function initClientTrackingScripts(config: Partial<TrackingConfig>) {
  if (typeof window === 'undefined') return;

  window.dataLayer = window.dataLayer || [];

  const gtmId = (config.gtmContainerId || '').trim();
  if (gtmId && /^GTM-[A-Z0-9]+$/i.test(gtmId) && injectedGtmId !== gtmId) {
    injectedGtmId = gtmId;
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
    document.head.appendChild(s);
  }

  const pixelId = resolveEffectiveMetaPixelId(config);
  if (pixelId && injectedPixelId !== pixelId) {
    injectedPixelId = pixelId;
    if (!window.fbq) {
      const fbqFn: ((...args: unknown[]) => void) & {
        callMethod?: (...args: unknown[]) => void;
        queue: unknown[];
        loaded: boolean;
        version: string;
        push?: (...args: unknown[]) => void;
      } = function (...args: unknown[]) {
        if (fbqFn.callMethod) {
          fbqFn.callMethod(...args);
        } else {
          fbqFn.queue.push(args);
        }
      };
      fbqFn.push = fbqFn;
      fbqFn.loaded = true;
      fbqFn.version = '2.0';
      fbqFn.queue = [];
      window.fbq = fbqFn;
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://connect.facebook.net/en_US/fbevents.js';
      document.head.appendChild(script);
    }
    window.fbq('init', pixelId);
  }
}

export async function trackStoreEvent(params: StoreTrackingEventParams) {
  if (typeof window === 'undefined') return;

  const eventId = createMetaEventId('fc');

  // 1. GTM dataLayer push
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: params.eventName,
    event_id: eventId,
    currency: 'BDT',
    value: params.valueBDT ?? 0,
    order_id: params.orderNumber,
    content_ids: params.contentIds || [],
    content_name: params.contentName,
  });

  // 2. Meta Pixel browser dispatch (deduplicated with shared eventID)
  if (typeof window.fbq === 'function') {
    window.fbq(
      'track',
      params.eventName,
      {
        currency: 'BDT',
        value: params.valueBDT ?? 0,
        content_ids: params.contentIds || [],
        content_name: params.contentName,
        content_type: 'product',
      },
      { eventID: eventId }
    );
  }

  // 3. Server-side Cloudflare Worker Meta Conversions API (CAPI) Relay
  try {
    await fetch('/api/tracking/meta-capi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildMetaRelayPayload(params, eventId, window.location.href)),
    });
  } catch {
    // Non-blocking analytics relay
  }
}
