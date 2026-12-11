import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMetaRelayPayload,
  createMetaEventId,
  resolveEffectiveMetaPixelId,
} from './metaTracking';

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

test('buildMetaRelayPayload preserves shared eventId and BDT currency for CAPI deduplication', () => {
  const payload = buildMetaRelayPayload(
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

  assert.equal(payload.eventId, 'fc-evt-99');
  assert.equal(payload.currency, 'BDT');
  assert.equal(payload.valueBDT, 4920);
  assert.equal(payload.orderNumber, 'FC-2026-10421');
  assert.deepEqual(payload.contentIds, ['prod-1']);
  assert.equal(payload.userData.email, 'client@example.com');
});
