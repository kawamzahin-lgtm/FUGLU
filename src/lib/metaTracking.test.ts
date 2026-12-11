import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMetaRelayPayload,
  createMetaEventId,
  getTrackingConsent,
  resolveEffectiveMetaPixelId,
  resolveSafeStapeHost,
  setTrackingConsent,
} from './metaTracking';
import { sanitizeStorageFilename, validateMediaUploadFile } from './supabaseStorage';

test('createMetaEventId generates unique deduplication IDs with prefix', () => {
  const a = createMetaEventId('fc');
  const b = createMetaEventId('fc');
  assert.ok(a.startsWith('fc-'));
  assert.ok(b.startsWith('fc-'));
  assert.notEqual(a, b);
});

test('resolveEffectiveMetaPixelId accepts valid numeric Meta Pixel IDs and rejects invalid ones', () => {
  assert.equal(resolveEffectiveMetaPixelId({ metaPixelId: '123456789012345' }), '123456789012345');
  assert.equal(resolveEffectiveMetaPixelId({ metaPixelId: 'not-a-pixel' }), '');
});

test('resolveSafeStapeHost requires HTTPS public host and rejects insecure or internal hosts', () => {
  assert.equal(resolveSafeStapeHost('https://sgtm.fuglu.example/'), 'https://sgtm.fuglu.example');
  assert.equal(resolveSafeStapeHost('http://sgtm.fuglu.example'), '');
  assert.equal(resolveSafeStapeHost('https://localhost:8080'), '');
  assert.equal(resolveSafeStapeHost('https://127.0.0.1'), '');
  assert.equal(resolveSafeStapeHost('javascript:alert(1)'), '');
});

test('getTrackingConsent honors Global Privacy Control (GPC) and stored preference', () => {
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const origWinDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');

  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { globalPrivacyControl: false },
  });

  try {
    assert.equal(getTrackingConsent(), 'granted');
    setTrackingConsent('essential');
    assert.equal(getTrackingConsent(), 'essential');
    setTrackingConsent('granted');
    assert.equal(getTrackingConsent(), 'granted');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { globalPrivacyControl: true },
    });
    assert.equal(getTrackingConsent(), 'essential');
  } finally {
    if (origNavDesc) Object.defineProperty(globalThis, 'navigator', origNavDesc);
    if (origWinDesc) Object.defineProperty(globalThis, 'window', origWinDesc);
  }
});

test('buildMetaRelayPayload preserves shared eventId and BDT currency for Search and Purchase events', () => {
  const purchase = buildMetaRelayPayload(
    {
      eventName: 'Purchase',
      valueBDT: 4920,
      orderNumber: 'FC-2026-10421',
      contentIds: ['prod-1'],
      userEmail: 'client@example.com',
      userPhone: '01711000111',
      externalId: 'cust-1',
    },
    'fc-evt-99',
    'https://fuglu.example/checkout'
  );

  assert.equal(purchase.eventId, 'fc-evt-99');
  assert.equal(purchase.currency, 'BDT');
  assert.equal(purchase.valueBDT, 4920);
  assert.equal(purchase.orderNumber, 'FC-2026-10421');
  assert.deepEqual(purchase.contentIds, ['prod-1']);
  assert.equal(purchase.userData.email, 'client@example.com');

  const search = buildMetaRelayPayload(
    { eventName: 'Search', searchQuery: 'emerald' },
    'fc-search-1',
    'https://fuglu.example/shop'
  );
  assert.equal(search.eventName, 'Search');
  assert.equal(search.eventId, 'fc-search-1');
});

test('validateMediaUploadFile blocks SVG uploads and enforces raster MIME + 5MB cap', () => {
  assert.equal(
    validateMediaUploadFile({ type: 'image/svg+xml', size: 500, name: 'logo.svg' }).ok,
    false
  );
  assert.equal(
    validateMediaUploadFile({ type: 'application/octet-stream', size: 500, name: 'evil.svg' }).ok,
    false
  );
  assert.equal(
    validateMediaUploadFile({ type: 'image/png', size: 6 * 1024 * 1024, name: 'huge.png' }).ok,
    false
  );
  const okRes = validateMediaUploadFile({ type: 'image/webp', size: 120_000, name: 'My Dress!!.webp' });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.extension, 'webp');
  assert.ok(sanitizeStorageFilename('My Dress!!.webp', okRes.extension).endsWith('-my-dress.webp'));
});
