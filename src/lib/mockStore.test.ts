import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MOCK_ADMIN_USER,
  MOCK_CUSTOMER_USER,
  getMockSessionRole,
  getMockSessionUser,
  getMockState,
  mockApplyAgentACommand,
  mockCreateSupportTicket,
  mockDeleteCategory,
  mockGetAnalyticsSummary,
  mockGetCustomerOrders,
  mockGetWishlist,
  mockMergeWishlist,
  mockPlaceOrder,
  mockRecordAnalyticsEvent,
  mockSaveCategory,
  mockSaveCms,
  mockSaveProduct,
  mockSavePromoCode,
  mockTrackOrder,
  mockUpdateCustomer,
  mockUpdateOrderStatus,
  mockValidatePromoCode,
  resetMockStore,
  setMockSessionRole,
} from './mockStore';

test('mockStore seeds nested categories, 7 products, promo codes, sample orders, and support tickets', () => {
  const state = resetMockStore();
  const topCats = state.categories.filter((c) => !c.parentId);
  assert.equal(topCats.length, 3);
  assert.ok(state.categories.length > 15);
  assert.equal(state.products.length, 7);
  assert.ok(state.promoCodes.some((p) => p.code === 'ELEGANCE10'));
  assert.equal(state.orders.length, 3);
  assert.equal(state.supportTickets.length, 1);

  const tracked = mockTrackOrder('fc-2026-10421');
  assert.ok(tracked);
  assert.equal(tracked.status, 'confirmed');
  assert.equal(tracked.totalBDT, 4920);
});

test('mockPlaceOrder validates promo codes, atomically decrements variant stock, and registers tracking', () => {
  const initial = resetMockStore();
  const prod1 = initial.products.find((p) => p.id === 'prod-1');
  assert.ok(prod1);
  const startStock = prod1.variants[0].stock;

  const promoCheck = mockValidatePromoCode('ELEGANCE10', 9700);
  assert.equal(promoCheck.valid, true);
  assert.equal(promoCheck.discountBDT, 970);

  const order = mockPlaceOrder({
    customerUid: MOCK_CUSTOMER_USER.uid,
    customerName: 'Nadia Rahman',
    customerPhone: '01711000111',
    address: 'Banani Road 7',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    paymentMethod: 'cod',
    promoCode: 'ELEGANCE10',
    items: [{ productId: 'prod-1', variantId: prod1.variants[0].id, quantity: 2 }],
  });

  assert.match(order.orderNumber, /^FC-\d{4}-\d{5}$/);
  assert.equal(order.subtotalBDT, 9700);
  assert.equal(order.discountBDT, 970);
  assert.equal(order.promoCode, 'ELEGANCE10');
  assert.equal(order.deliveryFeeBDT, 0);
  assert.equal(order.totalBDT, 8730);

  const after = getMockState();
  const updatedProd = after.products.find((p) => p.id === 'prod-1');
  assert.equal(updatedProd?.variants[0].stock, startStock - 2);

  const tracked = mockTrackOrder(order.orderNumber);
  assert.ok(tracked);
  assert.equal(tracked.itemCount, 2);
  assert.equal(tracked.discountBDT, 970);
  assert.equal(tracked.promoCode, 'ELEGANCE10');
  assert.equal(tracked.status, 'pending');

  const custOrders = mockGetCustomerOrders(MOCK_CUSTOMER_USER.uid);
  assert.equal(custOrders[0].orderNumber, order.orderNumber);
});

test('mockPlaceOrder throws when requested quantity exceeds stock', () => {
  resetMockStore();
  assert.throws(() => {
    mockPlaceOrder({
      customerUid: null,
      customerName: 'Test Buyer',
      customerPhone: '01700000000',
      address: 'Dhaka',
      city: 'Dhaka',
      shippingZone: 'dhaka',
      paymentMethod: 'cod',
      items: [{ productId: 'prod-4', variantId: 'v-202-36', quantity: 99 }],
    });
  }, /Insufficient stock/);
});

test('mockStore protects core categories, saves promo codes, versions CMS, and tracks wishlist + analytics', () => {
  const initial = resetMockStore();
  assert.throws(() => mockDeleteCategory('cat-unstitched'), /Core FUGLU categories/i);

  const customCat = mockSaveCategory({
    slug: 'bridal-shawls',
    parentId: 'cat-unstitched',
    level: 1,
    nameBn: 'ব্রাইডাল শাল',
    nameEn: 'Bridal Shawls',
    descriptionBn: 'সীমিত সংস্করণ',
    descriptionEn: 'Limited edition shawls',
    imageUrl: '/src/assets/images/fuglu_dress_ivory_1796247330709.jpg',
    sortOrder: 40,
    isActive: true,
    isCore: false,
  });
  const countAfterAdd = getMockState().categories.length;
  assert.equal(countAfterAdd, initial.categories.length + 1);
  mockDeleteCategory(customCat.id);
  assert.equal(getMockState().categories.length, initial.categories.length);

  // Promo code save & validate
  const savedPromo = mockSavePromoCode({
    code: 'VIP15',
    descriptionBn: '১৫% ছাড়',
    descriptionEn: '15% VIP Offer',
    discountPercent: 15,
    minOrderBDT: 1000,
    startsAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-12-31T23:59:59.000Z',
    isActive: true,
  });
  assert.equal(savedPromo.code, 'VIP15');
  assert.equal(mockValidatePromoCode('VIP15', 2000).discountBDT, 300);

  // CMS Revision History
  const versions = mockSaveCms(
    { ...initial.cms, heroTitleEn: 'Updated Hero Heading' },
    undefined,
    { label: 'Unit Test Snapshot', savedBy: 'Tester' }
  );
  assert.ok(versions.length >= 1);
  assert.equal(versions[0].label, 'Unit Test Snapshot');
  assert.equal(versions[0].cms.heroTitleEn, 'Updated Hero Heading');

  // Wishlist guest merge on login
  const merged = mockMergeWishlist(MOCK_CUSTOMER_USER.uid, ['prod-3', 'prod-7']);
  assert.ok(merged.includes('prod-3'));
  assert.ok(merged.includes('prod-7'));
  assert.deepEqual(mockGetWishlist(MOCK_CUSTOMER_USER.uid), merged);

  // First-party analytics tracking
  mockRecordAnalyticsEvent({
    visitorId: 'vis-test-1',
    sessionId: 'ses-test-1',
    eventType: 'session_start',
    path: '/',
  });
  mockRecordAnalyticsEvent({
    visitorId: 'vis-test-1',
    sessionId: 'ses-test-1',
    eventType: 'page_view',
    path: '/shop',
  });
  const traffic = mockGetAnalyticsSummary();
  assert.ok(traffic.totalVisitors >= 1);
  assert.ok(traffic.totalSessions >= 1);
  assert.ok(traffic.totalPageViews >= 1);

  const savedProd = mockSaveProduct({
    categoryId: 'cat-cosmetics',
    subcategoryId: 'cat-cos-lips',
    slug: 'saffron-lip-balm',
    titleBn: 'স্যাফরন লিপ বাম',
    titleEn: 'Saffron Lip Balm',
    subtitleBn: 'শেড ১ ও শেড ২',
    subtitleEn: 'Hydrating Tint · Shade 1 & Shade 2',
    descriptionBn: 'ন্যাচারাল',
    descriptionEn: 'Natural botanical tint',
    sku: 'FC-CM-399',
    priceBDT: 950,
    images: ['/src/assets/images/fuglu_cosmetics_luxe_1796247331951.jpg'],
    variants: [
      { id: 'v-saff-1', labelBn: 'শেড ১', labelEn: 'Shade 1', sku: 'FC-CM-399-S1', stock: 12 },
      { id: 'v-saff-2', labelBn: 'শেড ২', labelEn: 'Shade 2', sku: 'FC-CM-399-S2', stock: 10 },
    ],
    featured: false,
    isActive: true,
  });

  const cmdRes = mockApplyAgentACommand({
    commandType: 'update_price',
    summary: 'Updated price to 1100',
    targetProductId: savedProd.id,
    priceBDT: 1100,
  });
  assert.equal(cmdRes.executed, true);
  assert.equal(getMockState().products.find((p) => p.id === savedProd.id)?.priceBDT, 1100);

  mockUpdateOrderStatus({
    orderId: 'ord-demo-10421',
    orderNumber: 'FC-2026-10421',
    status: 'shipped',
  });
  assert.equal(mockTrackOrder('FC-2026-10421')?.status, 'shipped');

  mockUpdateCustomer('demo-cust-1', {
    name: 'Nadia Karim',
    phone: '01711999888',
    defaultAddress: 'Gulshan 2',
    defaultCity: 'Dhaka',
  });
  assert.equal(getMockState().customers[0].name, 'Nadia Karim');

  const ticketId = mockCreateSupportTicket({
    source: 'contact_form',
    customerName: 'Visitor',
    customerContact: '01722222222',
    question: 'Need bridal consultation',
  });
  assert.ok(getMockState().supportTickets.some((t) => t.id === ticketId));
});

test('mock session helpers toggle between guest, customer, and admin test modes', () => {
  setMockSessionRole('none');
  assert.equal(getMockSessionRole(), 'none');
  assert.equal(getMockSessionUser(), null);

  const cust = setMockSessionRole('customer');
  assert.equal(cust?.uid, MOCK_CUSTOMER_USER.uid);

  const admin = setMockSessionRole('admin');
  assert.equal(admin?.email, MOCK_ADMIN_USER.email);

  setMockSessionRole('none');
});

test('mockUpdateOrderStatus enforces transition guards and idempotently restores stock and promo usage on cancellation', () => {
  const initial = resetMockStore();
  const prod1 = initial.products.find((p) => p.id === 'prod-1');
  assert.ok(prod1);
  const startStock = prod1.variants[0].stock;
  const startPromoUsed = initial.promoCodes.find((pc) => pc.code === 'ELEGANCE10')?.usedCount || 0;

  const placed = mockPlaceOrder({
    customerUid: MOCK_CUSTOMER_USER.uid,
    customerName: 'Test Buyer',
    customerPhone: '01711000222',
    address: 'Gulshan 1',
    city: 'Dhaka',
    shippingZone: 'dhaka',
    paymentMethod: 'cod',
    promoCode: 'ELEGANCE10',
    items: [{ productId: 'prod-1', variantId: prod1.variants[0].id, quantity: 2 }],
  });

  assert.equal(
    getMockState().products.find((p) => p.id === 'prod-1')?.variants[0].stock,
    startStock - 2
  );
  assert.equal(
    getMockState().promoCodes.find((pc) => pc.code === 'ELEGANCE10')?.usedCount,
    startPromoUsed + 1
  );

  // Illegal skip from pending -> delivered throws
  assert.throws(() => {
    mockUpdateOrderStatus({
      orderId: placed.id,
      orderNumber: placed.orderNumber,
      status: 'delivered',
    });
  }, /Cannot transition order/);

  // Cancelling restores stock and decrements promo usedCount once
  const cancelRes1 = mockUpdateOrderStatus({
    orderId: placed.id,
    orderNumber: placed.orderNumber,
    status: 'cancelled',
  });
  assert.equal(cancelRes1.stockRestored, true);
  assert.equal(
    getMockState().products.find((p) => p.id === 'prod-1')?.variants[0].stock,
    startStock
  );
  assert.equal(
    getMockState().promoCodes.find((pc) => pc.code === 'ELEGANCE10')?.usedCount,
    startPromoUsed
  );

  // Idempotent repeat cancel does not double-restore
  const cancelRes2 = mockUpdateOrderStatus({
    orderId: placed.id,
    orderNumber: placed.orderNumber,
    status: 'cancelled',
  });
  assert.equal(cancelRes2.stockRestored, false);
  assert.equal(
    getMockState().products.find((p) => p.id === 'prod-1')?.variants[0].stock,
    startStock
  );

  // Duplicate product slug throws
  assert.throws(() => {
    mockSaveProduct({
      categoryId: 'cat-unstitched',
      slug: prod1.slug,
      titleBn: 'ডুপ্লিকেট',
      titleEn: 'Duplicate Slug Product',
      subtitleBn: 'Sub',
      subtitleEn: 'Sub',
      descriptionBn: 'Desc',
      descriptionEn: 'Desc',
      sku: 'FC-DUP-1',
      priceBDT: 2000,
      images: ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'],
      variants: [{ id: 'v-d1', labelBn: 'One', labelEn: 'One', sku: 'FC-DUP-1', stock: 5 }],
      featured: false,
      isActive: true,
    });
  }, /already in use/);
});
