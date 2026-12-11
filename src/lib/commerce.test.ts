import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIGH_RISK_AGENT_TOOLS,
  calculateCartTotals,
  calculateShippingFee,
  evaluatePromoCode,
  formatBDT,
  getDescendantCategoryIds,
  getTotalProductStock,
  isAgentToolAuthorized,
  isSafeMediaUrl,
  isValidPublicHttpUrl,
  maskSecretValue,
  type AgentPermissionKey,
  type Category,
  type PromoCode,
} from './commerce';
import { DEFAULT_CATEGORIES, DEFAULT_PRODUCTS } from './defaultSeed';

test('calculateShippingFee applies Dhaka, outside Dhaka, and free threshold accurately', () => {
  assert.equal(calculateShippingFee('dhaka', 1500, 5000, 70, 130), 70);
  assert.equal(calculateShippingFee('outside_dhaka', 1500, 5000, 70, 130), 130);
  assert.equal(calculateShippingFee('outside_dhaka', 5000, 5000, 70, 130), 0);
  assert.equal(calculateShippingFee('dhaka', 0, 5000, 70, 130), 0);
});

test('calculateCartTotals computes itemCount, subtotal, discount, deliveryFee, and total', () => {
  const result = calculateCartTotals(
    [
      { unitPriceBDT: 2000, quantity: 2 },
      { unitPriceBDT: 500, quantity: 1 },
    ],
    'dhaka',
    5000,
    70,
    130,
    450
  );
  assert.equal(result.itemCount, 3);
  assert.equal(result.subtotalBDT, 4500);
  assert.equal(result.discountBDT, 450);
  assert.equal(result.deliveryFeeBDT, 70);
  assert.equal(result.totalBDT, 4120);
});

test('evaluatePromoCode validates active code, min order, cap, expiry, and usage limit', () => {
  const promo: PromoCode = {
    id: 'code-test',
    code: 'ELEGANCE10',
    descriptionBn: '১০% ছাড়',
    descriptionEn: '10% off',
    discountPercent: 10,
    minOrderBDT: 2500,
    maxDiscountBDT: 1000,
    startsAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-12-31T23:59:59.000Z',
    usageLimit: 100,
    usedCount: 5,
    isActive: true,
  };

  const tooLow = evaluatePromoCode(promo, 1500, '2026-06-01T00:00:00.000Z');
  assert.equal(tooLow.valid, false);

  const ok = evaluatePromoCode(promo, 4000, '2026-06-01T00:00:00.000Z');
  assert.equal(ok.valid, true);
  assert.equal(ok.discountBDT, 400);

  const capped = evaluatePromoCode(promo, 15000, '2026-06-01T00:00:00.000Z');
  assert.equal(capped.valid, true);
  assert.equal(capped.discountBDT, 1000);

  const expired = evaluatePromoCode(promo, 4000, '2028-01-01T00:00:00.000Z');
  assert.equal(expired.valid, false);
});

test('getDescendantCategoryIds collects nested level-1 and level-2 categories cleanly', () => {
  const tree: Category[] = [
    {
      id: 'root',
      slug: 'three-piece',
      parentId: null,
      level: 0,
      nameBn: 'থ্রি পিস',
      nameEn: 'Three Piece',
      descriptionBn: '',
      descriptionEn: '',
      imageUrl: '',
      sortOrder: 1,
      isActive: true,
    },
    {
      id: 'l1',
      slug: 'stitched',
      parentId: 'root',
      level: 1,
      nameBn: 'স্টিচড',
      nameEn: 'Stitched',
      descriptionBn: '',
      descriptionEn: '',
      imageUrl: '',
      sortOrder: 2,
      isActive: true,
    },
    {
      id: 'l2',
      slug: 'georgette',
      parentId: 'l1',
      level: 2,
      nameBn: 'জর্জেট',
      nameEn: 'Georgette',
      descriptionBn: '',
      descriptionEn: '',
      imageUrl: '',
      sortOrder: 3,
      isActive: true,
    },
  ];
  const ids = getDescendantCategoryIds(tree, 'root');
  assert.deepEqual(ids.sort(), ['l1', 'l2', 'root']);
});

test('Default seed enforces 3 core departments, nested subcategories, and strict Shade 1 & Shade 2 cosmetics', () => {
  const coreCats = DEFAULT_CATEGORIES.filter((c) => !c.parentId);
  assert.deepEqual(
    coreCats.map((c) => c.nameEn),
    ['Three Piece Collection', 'Shoes Collection', 'Cosmetics Collection']
  );

  const cosmetics = DEFAULT_PRODUCTS.filter((p) => p.categoryId === 'cat-cosmetics');
  assert.ok(cosmetics.length >= 2);
  for (const item of cosmetics) {
    assert.deepEqual(
      item.variants.map((v) => v.labelEn),
      ['Shade 1', 'Shade 2']
    );
  }
});

test('getTotalProductStock sums positive variant stock counts', () => {
  const total = getTotalProductStock({
    variants: [
      { id: '1', labelBn: 'A', labelEn: 'A', sku: 'S1', stock: 5 },
      { id: '2', labelBn: 'B', labelEn: 'B', sku: 'S2', stock: 8 },
    ],
  });
  assert.equal(total, 13);
});

test('formatBDT formats currency in Bengali and English', () => {
  assert.equal(formatBDT(4850, 'bn'), '৳ 4,850');
  assert.equal(formatBDT(4850, 'en'), 'BDT 4,850');
});

test('SSRF and media URL validators block private hosts and javascript schemes', () => {
  assert.equal(isValidPublicHttpUrl('https://api.openai.com/v1'), true);
  assert.equal(isValidPublicHttpUrl('http://127.0.0.1:8080'), false);
  assert.equal(isValidPublicHttpUrl('http://169.254.169.254/latest'), false);
  assert.equal(isValidPublicHttpUrl('http://192.168.1.1/admin'), false);
  assert.equal(isValidPublicHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUrl('/src/assets/images/test.jpg'), true);
  assert.equal(isSafeMediaUrl('/uploads/file.png'), true);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
});

test('maskSecretValue masks secrets safely without exposing middle characters', () => {
  assert.equal(maskSecretValue(undefined), '');
  assert.equal(maskSecretValue(''), '');
  assert.equal(maskSecretValue('123456'), '••••••');
  assert.equal(maskSecretValue('AIzaSyD123456789XY'), 'AIza••••XY');
});

test('Agent A authorization and high-risk tool gates enforce permissions properly', () => {
  const basePerms: Record<AgentPermissionKey, boolean> = {
    read_only: true,
    content_editing: false,
    product_management: false,
    product_image_management: false,
    inventory_management: false,
    order_management: false,
    customer_support_tools: false,
    cms_management: false,
    full_approved_website_management: false,
  };

  assert.equal(isAgentToolAuthorized(basePerms, 'read_only'), true);
  assert.equal(isAgentToolAuthorized(basePerms, 'product_management'), false);
  assert.equal(isAgentToolAuthorized(basePerms, 'order_management'), false);

  const productPerms = { ...basePerms, product_management: true };
  assert.equal(isAgentToolAuthorized(productPerms, 'product_management'), true);
  assert.equal(isAgentToolAuthorized(productPerms, 'read_only'), true);
  assert.equal(isAgentToolAuthorized(productPerms, 'order_management'), false);

  const fullPerms = { ...basePerms, full_approved_website_management: true };
  assert.equal(isAgentToolAuthorized(fullPerms, 'order_management'), true);
  assert.equal(isAgentToolAuthorized(fullPerms, 'cms_management'), true);

  assert.equal(HIGH_RISK_AGENT_TOOLS.has('delete_product'), true);
  assert.equal(HIGH_RISK_AGENT_TOOLS.has('update_order_status'), true);
  assert.equal(HIGH_RISK_AGENT_TOOLS.has('update_payment_config'), true);
  assert.equal(HIGH_RISK_AGENT_TOOLS.has('generate_sales_inventory_report'), false);
});
