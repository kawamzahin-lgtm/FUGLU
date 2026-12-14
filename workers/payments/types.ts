import type { Order, PaymentMethod } from '../../src/lib/commerce';

export type DirectGatewayId = 'bkash' | 'nagad' | 'rocket';
export type AllGatewayId = 'sslcommerz' | DirectGatewayId;

export interface GatewayHealthStatus {
  configured: boolean;
  sandbox: boolean;
  baseUrl?: string;
  supported: boolean;
  reason?: string;
}

export interface GatewaySessionInitResult {
  ok: true;
  gateway: AllGatewayId;
  gatewayUrl: string;
  tranId: string;
  gatewayTxId?: string;
  sessionKey?: string;
  sandbox: boolean;
}

export interface GatewaySessionInitFailure {
  ok: false;
  gateway: AllGatewayId;
  status: number;
  configured: boolean;
  error: string;
}

export type GatewayInitResponse = GatewaySessionInitResult | GatewaySessionInitFailure;

export interface GatewayRefundResult {
  ok: true;
  gateway: AllGatewayId;
  tranId: string;
  refundRefId: string;
  refundAmountBDT: number;
  refundStatus: 'refunded' | 'refund_pending';
  stockRestored: boolean;
}

export interface GatewayRefundFailure {
  ok: false;
  status: number;
  error: string;
}

export type GatewayRefundResponse = GatewayRefundResult | GatewayRefundFailure;

export function getPaymentIntegrationMode(
  cmsVal: Record<string, unknown>,
  method: PaymentMethod
): 'manual' | 'merchant_api' {
  const paymentCfg = cmsVal.paymentConfig as
    | { methods?: Record<string, { integrationMode?: string }> }
    | undefined;
  const mode = paymentCfg?.methods?.[method]?.integrationMode;
  return mode === 'merchant_api' ? 'merchant_api' : 'manual';
}

export function mapDbOrderRowToOrder(row: Record<string, unknown>): Order {
  return {
    id: String(row.id || ''),
    orderNumber: String(row.order_number || ''),
    invoiceNumber:
      typeof row.invoice_number === 'string' && row.invoice_number
        ? row.invoice_number
        : `INV-${String(row.order_number || '')}`,
    customerUid: typeof row.customer_uid === 'string' ? row.customer_uid : null,
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    customerEmail: typeof row.customer_email === 'string' ? row.customer_email : undefined,
    address: String(row.address || ''),
    city: String(row.city || ''),
    shippingZone: row.shipping_zone === 'outside_dhaka' ? 'outside_dhaka' : 'dhaka',
    items: Array.isArray(row.items) ? (row.items as Order['items']) : [],
    subtotalBDT: Number(row.subtotal_bdt || 0),
    discountBDT: Number(row.discount_bdt || 0),
    promoCode: typeof row.promo_code === 'string' ? row.promo_code : undefined,
    deliveryFeeBDT: Number(row.delivery_fee_bdt || 0),
    totalBDT: Number(row.total_bdt || 0),
    paymentMethod: String(row.payment_method || 'card') as Order['paymentMethod'],
    paymentReference:
      typeof row.payment_reference === 'string' ? row.payment_reference : undefined,
    paymentVerificationStatus: String(
      row.payment_verification_status || 'awaiting_gateway'
    ) as Order['paymentVerificationStatus'],
    paymentGateway: typeof row.payment_gateway === 'string' ? row.payment_gateway : undefined,
    paymentTxId: typeof row.payment_tx_id === 'string' ? row.payment_tx_id : undefined,
    paidAt: typeof row.paid_at === 'string' ? row.paid_at : undefined,
    stockRestoredAt: typeof row.stock_restored_at === 'string' ? row.stock_restored_at : undefined,
    status: String(row.status || 'pending') as Order['status'],
    notes: typeof row.notes === 'string' ? row.notes : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}
