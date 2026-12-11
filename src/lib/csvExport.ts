import type { AdminOrderAnalyticsReport, CustomerPublic, Order } from './commerce';

const FORMULA_TRIGGER_RE = /^[\s]*[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = FORMULA_TRIGGER_RE.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(','));
  // Prepend UTF-8 BOM so Bengali text displays properly in Excel
  return `\uFEFF${[headerLine, ...dataLines].join('\n')}`;
}

export function buildOrdersCsv(orders: Order[]): string {
  const headers = [
    'OrderNumber',
    'CreatedAt',
    'CustomerName',
    'Phone',
    'Email',
    'City',
    'ShippingZone',
    'ItemsCount',
    'PromoCode',
    'DiscountBDT',
    'DeliveryFeeBDT',
    'PaymentMethod',
    'PaymentReference',
    'PaymentVerification',
    'Status',
    'TotalBDT',
  ];

  const rows = orders.map((o) => [
    o.orderNumber,
    o.createdAt,
    o.customerName,
    o.customerPhone,
    o.customerEmail || '',
    o.city,
    o.shippingZone,
    o.items.reduce((s, it) => s + Math.max(1, it.quantity), 0),
    o.promoCode || '',
    o.discountBDT || 0,
    o.deliveryFeeBDT || 0,
    o.paymentMethod,
    o.paymentReference || '',
    o.paymentVerificationStatus || 'pending_cod',
    o.status,
    o.totalBDT,
  ]);

  return buildCsvDocument(headers, rows);
}

export function buildCustomersCsv(customers: CustomerPublic[]): string {
  const headers = ['ID', 'Name', 'Email', 'Phone', 'DefaultCity', 'DefaultAddress', 'JoinedAt'];
  const rows = customers.map((c) => [
    c.id,
    c.name,
    c.email,
    c.phone,
    c.defaultCity,
    c.defaultAddress,
    c.createdAt,
  ]);
  return buildCsvDocument(headers, rows);
}

export function buildTopProductsCsv(
  topProducts: AdminOrderAnalyticsReport['topProducts']
): string {
  const headers = ['ProductID', 'TitleEN', 'TitleBN', 'UnitsSold', 'GrossRevenueBDT'];
  const rows = topProducts.map((tp) => [
    tp.productId,
    tp.titleEn,
    tp.titleBn,
    tp.units,
    tp.revenue,
  ]);
  return buildCsvDocument(headers, rows);
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
