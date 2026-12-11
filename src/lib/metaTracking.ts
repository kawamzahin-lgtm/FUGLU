import { isValidPublicHttpUrl, type TrackingConfig } from './commerce';

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
    gtag?: (...args: unknown[]) => void;
    ttq?: {
      track: (event: string, data?: Record<string, unknown>, opts?: { event_id?: string }) => void;
      page: () => void;
      load: (id: string) => void;
      methods?: string[];
      _i?: Record<string, unknown>;
    };
  }
  interface Navigator {
    globalPrivacyControl?: boolean;
  }
}

export type MetaStandardEventName =
  | 'PageView'
  | 'ViewContent'
  | 'AddToCart'
  | 'InitiateCheckout'
  | 'Purchase'
  | 'Search'
  | 'Lead';

export type TrackingConsentMode = 'granted' | 'essential';

export interface StoreTrackingEventParams {
  eventName: MetaStandardEventName;
  valueBDT?: number;
  orderNumber?: string;
  contentIds?: string[];
  contentName?: string;
  searchQuery?: string;
  userEmail?: string;
  userPhone?: string;
  externalId?: string;
  eventIdOverride?: string;
}

const CONSENT_STORAGE_KEY = 'fuglu_tracking_consent';

const ENV_FALLBACK_META_PIXEL_ID = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_META_PIXEL_ID) ||
  ''
).trim();

let injectedGtmId = '';
let injectedGa4Id = '';
let injectedPixelId = '';
let injectedTiktokId = '';

export function getTrackingConsent(): TrackingConsentMode {
  if (typeof navigator !== 'undefined' && navigator.globalPrivacyControl === true) {
    return 'essential';
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(CONSENT_STORAGE_KEY);
      if (saved === 'essential' || saved === 'granted') {
        return saved;
      }
    } catch {
      // ignore storage restrictions
    }
  }
  return 'granted';
}

export function setTrackingConsent(mode: TrackingConsentMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, mode);
  } catch {
    // ignore storage restrictions
  }
}

export function createMetaEventId(prefix = 'fc'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function resolveEffectiveMetaPixelId(config: Partial<TrackingConfig>): string {
  const configured = (config.metaPixelId || '').trim();
  if (/^[0-9]{8,20}$/.test(configured)) return configured;
  if (/^[0-9]{8,20}$/.test(ENV_FALLBACK_META_PIXEL_ID)) return ENV_FALLBACK_META_PIXEL_ID;
  return '';
}

export function resolveSafeStapeHost(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed || !isValidPublicHttpUrl(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.origin : '';
  } catch {
    return '';
  }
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
  if (getTrackingConsent() !== 'granted') return;

  window.dataLayer = window.dataLayer || [];
  const stapeOrigin = resolveSafeStapeHost(config.stapeServerUrl);

  // 1. Google Tag Manager (custom Stape sGTM host when configured safely over HTTPS)
  const gtmId = (config.gtmContainerId || '').trim();
  if (gtmId && /^GTM-[A-Z0-9]+$/i.test(gtmId) && injectedGtmId !== gtmId) {
    injectedGtmId = gtmId;
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    const gtmHost = stapeOrigin || 'https://www.googletagmanager.com';
    const s = document.createElement('script');
    s.async = true;
    s.src = `${gtmHost}/gtm.js?id=${encodeURIComponent(gtmId)}`;
    document.head.appendChild(s);
  }

  // 2. Google Analytics 4 (gtag.js)
  const ga4Id = (config.ga4MeasurementId || '').trim();
  if (ga4Id && /^G-[A-Z0-9]{4,18}$/i.test(ga4Id) && injectedGa4Id !== ga4Id) {
    injectedGa4Id = ga4Id;
    if (!window.gtag) {
      window.gtag = function (...args: unknown[]) {
        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push(args as unknown as Record<string, unknown>);
      };
      const gaScript = document.createElement('script');
      gaScript.async = true;
      gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`;
      document.head.appendChild(gaScript);
    }
    window.gtag('js', new Date());
    window.gtag('config', ga4Id, {
      send_page_view: false,
      ...(stapeOrigin ? { transport_url: stapeOrigin } : {}),
    });
  }

  // 3. Meta Pixel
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

  // 4. TikTok Pixel
  const tiktokId = (config.tiktokPixelId || '').trim();
  if (
    config.tiktokAdsEnabled === true &&
    tiktokId &&
    /^[A-Z0-9]{6,32}$/i.test(tiktokId) &&
    injectedTiktokId !== tiktokId
  ) {
    injectedTiktokId = tiktokId;
    if (!window.ttq) {
      const ttqObj = {
        _i: {} as Record<string, unknown>,
        track: (...args: unknown[]) => {
          window.dataLayer = window.dataLayer || [];
          window.dataLayer.push({ event: 'tiktok_queued', args });
        },
        page: () => {},
        load: (id: string) => {
          ttqObj._i[id] = true;
        },
      };
      window.ttq = ttqObj;
      const ttScript = document.createElement('script');
      ttScript.async = true;
      ttScript.src = `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(tiktokId)}`;
      document.head.appendChild(ttScript);
    }
    window.ttq.load(tiktokId);
  }
}

function mapEventToGa4Name(eventName: MetaStandardEventName): string {
  switch (eventName) {
    case 'PageView':
      return 'page_view';
    case 'ViewContent':
      return 'view_item';
    case 'AddToCart':
      return 'add_to_cart';
    case 'InitiateCheckout':
      return 'begin_checkout';
    case 'Purchase':
      return 'purchase';
    case 'Search':
      return 'search';
    case 'Lead':
      return 'generate_lead';
  }
}

export async function trackStoreEvent(params: StoreTrackingEventParams) {
  if (typeof window === 'undefined') return;
  if (getTrackingConsent() !== 'granted') return;

  const eventId = params.eventIdOverride?.trim() || createMetaEventId('fc');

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
    search_term: params.searchQuery,
  });

  // 2. GA4 dispatch
  if (typeof window.gtag === 'function') {
    window.gtag('event', mapEventToGa4Name(params.eventName), {
      currency: 'BDT',
      value: params.valueBDT ?? 0,
      transaction_id: params.orderNumber,
      search_term: params.searchQuery,
      items: (params.contentIds || []).map((id) => ({
        item_id: id,
        item_name: params.contentName || id,
      })),
    });
  }

  // 3. Meta Pixel browser dispatch (deduplicated with shared eventID)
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
        ...(params.searchQuery ? { search_string: params.searchQuery } : {}),
      },
      { eventID: eventId }
    );
  }

  // 4. TikTok Pixel browser dispatch
  if (window.ttq && typeof window.ttq.track === 'function') {
    const ttEvent =
      params.eventName === 'AddToCart'
        ? 'AddToCart'
        : params.eventName === 'InitiateCheckout'
          ? 'InitiateCheckout'
          : params.eventName === 'Purchase'
            ? 'CompletePayment'
            : params.eventName === 'Search'
              ? 'Search'
              : params.eventName === 'Lead'
                ? 'SubmitForm'
                : 'ViewContent';
    window.ttq.track(
      ttEvent,
      {
        currency: 'BDT',
        value: params.valueBDT ?? 0,
        content_id: params.contentIds?.[0],
        content_name: params.contentName,
        query: params.searchQuery,
      },
      { event_id: eventId }
    );
  }

  // 5. Server-side Cloudflare Worker Meta Conversions API (CAPI) Relay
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
