import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMockAgentAResponse, buildMockAgentBResponse } from './mockFallback';

test('buildMockAgentAResponse supports test_connection, generate_seo, and price/stock cms_command', () => {
  const ping = buildMockAgentAResponse({ action: 'test_connection', lang: 'en' });
  assert.equal(ping.ok, true);
  assert.equal(ping.mock, true);

  const seo = buildMockAgentAResponse({
    action: 'generate_seo',
    topic: 'Royal Silk Three-Piece',
    categoryName: 'Unstitched Dress',
    lang: 'en',
  });
  assert.equal(seo.ok, true);
  assert.ok(seo.seoPack?.seoTitle.includes('Royal Silk Three-Piece'));
  assert.ok(seo.seoPack?.tags.includes('fuglu'));

  const priceCmd = buildMockAgentAResponse({
    action: 'cms_command',
    instruction: 'Update price of Rose-Copper Buckle Velvet Mules to 3400',
    lang: 'en',
  });
  assert.equal(priceCmd.executed, true);
  assert.equal(priceCmd.commandType, 'update_price');
  const pricePlan = priceCmd.mockPlan as { targetProductId?: string; priceBDT?: number } | undefined;
  assert.equal(pricePlan?.targetProductId, 'prod-3');
  assert.equal(pricePlan?.priceBDT, 3400);

  const stockCmd = buildMockAgentAResponse({
    action: 'cms_command',
    instruction: 'Set stock of Cypress Emerald to 20',
    lang: 'en',
  });
  assert.equal(stockCmd.executed, true);
  assert.equal(stockCmd.commandType, 'update_stock');
  const stockPlan = stockCmd.mockPlan as { stock?: number } | undefined;
  assert.equal(stockPlan?.stock, 20);
});

test('buildMockAgentBResponse answers order tracking, catalog queries, and ticket escalation', () => {
  const orderResp = buildMockAgentBResponse({
    message: 'Where is my order?',
    lang: 'en',
    orderNumber: 'FC-2026-10421',
  });
  assert.equal(orderResp.ok, true);
  assert.match(orderResp.reply, /FC-2026-10421/);
  assert.match(orderResp.reply, /CONFIRMED/);

  const productResp = buildMockAgentBResponse({
    message: 'Do you have velvet mules or heels?',
    lang: 'en',
  });
  assert.equal(productResp.ok, true);
  assert.ok(productResp.recommendedProductIds.includes('prod-3'));

  const ticketResp = buildMockAgentBResponse({
    message: 'I want to exchange my size with support',
    lang: 'en',
  });
  assert.equal(ticketResp.needsSupportTicket, true);
  assert.ok(ticketResp.ticketId);
});
