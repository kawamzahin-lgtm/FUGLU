import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCsvDocument,
  buildCustomersCsv,
  buildOrdersCsv,
  buildTopProductsCsv,
  sanitizeCsvCell,
} from './csvExport';
import type { CustomerPublic, Order } from './commerce';

test('sanitizeCsvCell neutralizes spreadsheet formula injection prefixes and escapes quotes', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(sanitizeCsvCell('+1+2'), '"\'+1+2"');
  assert.equal(sanitizeCsvCell('-SUM(A1:A2)'), '"\'-SUM(A1:A2)"');
  assert.equal(sanitizeCsvCell('@HYPERLINK'), '"\'@HYPERLINK"');
  assert.equal(sanitizeCsvCell('  =1+1'), '"\'  =1+1"');
  assert.equal(sanitizeCsvCell('Safe "Text"'), '"Safe ""Text"""');
});

test('buildCsvDocument adds UTF-8 BOM and properly formats rows', () => {
  const doc = buildCsvDocument(['ColA', 'ColB'], [['এমারেল্ড', '=evil']]);
  assert.ok(doc.startsWith('\uFEFF'));
  assert.ok(doc.includes('"ColA","ColB"'));
  assert.ok(doc.includes('"এমারেল্ড","\'=evil"'));
});

test('buildOrdersCsv, buildCustomersCsv, and buildTopProductsCsv produce expected columns', () => {
  const sampleOrders: Order[] = [
    {
      id: 'ord-1',
      orderNumber: 'FC-2026-1001',
      customerName: '=Malicious Name',
      customerPhone: '01711000111',
      customerEmail: 'buyer@example.com',
      address: 'Road 5, Banani',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      items: [
        {
          productId: 'p1',
          variantId: 'v1',
          titleBn: 'থ্রি-পিস',
          titleEn: 'Three Piece',
          variantLabel: 'M',
          sku: 'FC-01',
          unitPriceBDT: 4200,
          quantity: 2,
        },
      ],
      subtotalBDT: 8400,
      discountBDT: 400,
      promoCode: 'EID10',
      deliveryFeeBDT: 0,
      totalBDT: 8000,
      paymentMethod: 'cod',
      paymentVerificationStatus: 'pending_cod',
      status: 'confirmed',
      createdAt: '2026-03-01T10:00:00Z',
    },
  ];

  const ordersCsv = buildOrdersCsv(sampleOrders);
  assert.ok(ordersCsv.includes('"FC-2026-1001"'));
  assert.ok(ordersCsv.includes('"\'=Malicious Name"'));
  assert.ok(ordersCsv.includes('"8000"'));

  const customers: CustomerPublic[] = [
    {
      id: 'u1',
      name: '+Samira',
      email: 'samira@example.com',
      phone: '01711223344',
      defaultAddress: 'Gulshan 1',
      defaultCity: 'Dhaka',
      createdAt: '2026-02-01T00:00:00Z',
    },
  ];
  const customersCsv = buildCustomersCsv(customers);
  assert.ok(customersCsv.includes('"\'+Samira"'));

  const topCsv = buildTopProductsCsv([
    { productId: 'p1', titleEn: 'Emerald Dress', titleBn: 'এমারেল্ড', units: 5, revenue: 21000 },
  ]);
  assert.ok(topCsv.includes('"Emerald Dress","এমারেল্ড","5","21000"'));
});
