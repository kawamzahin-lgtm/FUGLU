import 'regenerator-runtime/runtime';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { Language, Order } from '../src/lib/commerce';
import { getHindSiliguriFontBytes } from './fonts/hindSiliguriData';

interface MixedRun {
  text: string;
  script: 'bn' | 'latin';
}

const BENGALI_CHAR_RE = /[\u0980-\u09FF\u200C\u200D]/;

function sanitizePdfText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00B7/g, '|')
    // Keep printable ASCII + Bengali Unicode block (including ৳ U+09F3) + ZWJ/ZWNJ
    .replace(/[^\x20-\x7E\u0980-\u09FF\u200C\u200D]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeMixedPdfRuns(rawText: string): MixedRun[] {
  const clean = sanitizePdfText(rawText);
  if (!clean) return [];

  const runs: MixedRun[] = [];
  let current = '';
  let currentScript: 'bn' | 'latin' | null = null;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    let script: 'bn' | 'latin';
    if (BENGALI_CHAR_RE.test(ch)) {
      script = 'bn';
    } else if (ch === ' ' && currentScript === 'bn') {
      // Keep single spaces bridging Bengali words inside the Bengali font run
      const next = clean[i + 1] || '';
      script = BENGALI_CHAR_RE.test(next) ? 'bn' : 'latin';
    } else {
      script = 'latin';
    }

    if (currentScript === null) {
      currentScript = script;
      current = ch;
    } else if (currentScript === script) {
      current += ch;
    } else {
      runs.push({ text: current, script: currentScript });
      currentScript = script;
      current = ch;
    }
  }
  if (current && currentScript) {
    runs.push({ text: current, script: currentScript });
  }
  return runs;
}

function fmtMoney(amount: number, lang: Language): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = num.toLocaleString('en-US');
  return lang === 'bn' ? `৳ ${formatted}` : `BDT ${formatted}`;
}

export async function buildOrderInvoicePdfBytes(
  order: Order,
  brand?: {
    brandName?: string;
    brandNameBn?: string;
    contactPhone?: string;
    contactEmail?: string;
    contactAddress?: string;
  },
  options?: {
    lang?: Language;
  }
): Promise<Uint8Array> {
  const lang: Language = options?.lang === 'bn' ? 'bn' : 'en';
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);

  const fontBytes = getHindSiliguriFontBytes();
  const fontBn = await doc.embedFont(fontBytes.bengaliRegular, { subset: true });
  const fontLatin = await doc.embedFont(fontBytes.latinRegular, { subset: true });
  const fontLatinBold = await doc.embedFont(fontBytes.latinBold, { subset: true });

  const pickFont = (script: 'bn' | 'latin', bold = false): PDFFont =>
    script === 'bn' ? fontBn : bold ? fontLatinBold : fontLatin;

  const measureWidth = (text: string, size: number, bold = false): number => {
    let total = 0;
    for (const run of tokenizeMixedPdfRuns(text)) {
      try {
        total += pickFont(run.script, bold).widthOfTextAtSize(run.text, size);
      } catch {
        // Skip unmeasurable fallback glyph
      }
    }
    return total;
  };

  const wrapMixedText = (text: string, maxWidth: number, size: number, bold = false): string[] => {
    const clean = sanitizePdfText(text);
    if (!clean) return [''];
    if (measureWidth(clean, size, bold) <= maxWidth) return [clean];

    const words = clean.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (measureWidth(candidate, size, bold) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (measureWidth(w, size, bold) <= maxWidth) {
          current = w;
        } else {
          // Hard split long token safely
          let chunk = '';
          for (const ch of w) {
            if (measureWidth(chunk + ch, size, bold) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  const PAGE_WIDTH = 595.28;
  const PAGE_HEIGHT = 841.89;
  const MARGIN_X = 44;
  const RIGHT_X = PAGE_WIDTH - MARGIN_X;

  let page: PDFPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = 782;

  const drawMixedText = (
    targetPage: PDFPage,
    text: string,
    x: number,
    yPos: number,
    opts?: {
      size?: number;
      bold?: boolean;
      color?: [number, number, number];
      align?: 'left' | 'right';
    }
  ) => {
    const size = opts?.size ?? 10;
    const bold = Boolean(opts?.bold);
    const [r, g, b] = opts?.color ?? [0.07, 0.07, 0.06];
    const runs = tokenizeMixedPdfRuns(text);
    if (runs.length === 0) return;

    const totalWidth = measureWidth(text, size, bold);
    let cursorX = opts?.align === 'right' ? x - totalWidth : x;

    for (const run of runs) {
      const font = pickFont(run.script, bold);
      try {
        targetPage.drawText(run.text, {
          x: cursorX,
          y: yPos,
          size,
          font,
          color: rgb(r, g, b),
        });
        cursorX += font.widthOfTextAtSize(run.text, size);
      } catch {
        // Ignore unencodable character gracefully without breaking PDF generation
      }
    }
  };

  const drawRule = (
    targetPage: PDFPage,
    yPos: number,
    thickness = 0.7,
    color: [number, number, number] = [0.78, 0.64, 0.36]
  ) => {
    targetPage.drawLine({
      start: { x: MARGIN_X, y: yPos },
      end: { x: RIGHT_X, y: yPos },
      thickness,
      color: rgb(color[0], color[1], color[2]),
    });
  };

  const brandName = sanitizePdfText(
    lang === 'bn'
      ? brand?.brandNameBn || 'ফুগলু কালেকশন · FUGLU COLLECTION'
      : brand?.brandName || 'FUGLU COLLECTION'
  );
  const invoiceNumber = sanitizePdfText(order.invoiceNumber || `INV-${order.orderNumber}`);
  const orderDate = sanitizePdfText(
    order.createdAt
      ? new Date(order.createdAt).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  );

  // Header luxury obsidian band
  page.drawRectangle({
    x: MARGIN_X,
    y: 736,
    width: RIGHT_X - MARGIN_X,
    height: 64,
    color: rgb(0.07, 0.07, 0.06),
  });

  drawMixedText(page, brandName, 58, 772, {
    size: 16,
    bold: true,
    color: [0.78, 0.64, 0.36],
  });
  drawMixedText(
    page,
    lang === 'bn' ? 'অফিশিয়াল কমার্শিয়াল ইনভয়েস' : 'OFFICIAL COMMERCIAL INVOICE',
    58,
    750,
    { size: 9, color: [0.95, 0.93, 0.89] }
  );

  drawMixedText(page, `${lang === 'bn' ? 'ইনভয়েস' : 'Invoice'}: ${invoiceNumber}`, RIGHT_X - 14, 774, {
    size: 10,
    bold: true,
    color: [1, 1, 1],
    align: 'right',
  });
  drawMixedText(page, `${lang === 'bn' ? 'অর্ডার' : 'Order'}: ${order.orderNumber}`, RIGHT_X - 14, 758, {
    size: 9,
    color: [0.95, 0.93, 0.89],
    align: 'right',
  });
  drawMixedText(page, `${lang === 'bn' ? 'তারিখ' : 'Date'}: ${orderDate}`, RIGHT_X - 14, 743, {
    size: 9,
    color: [0.95, 0.93, 0.89],
    align: 'right',
  });

  y = 708;
  drawMixedText(page, lang === 'bn' ? 'বিল ও ডেলিভারি ঠিকানা' : 'BILL & SHIP TO', MARGIN_X, y, {
    size: 9,
    bold: true,
    color: [0.56, 0.43, 0.17],
  });
  drawMixedText(page, lang === 'bn' ? 'পেমেন্ট ও ডেলিভারি তথ্য' : 'PAYMENT & FULFILLMENT', 320, y, {
    size: 9,
    bold: true,
    color: [0.56, 0.43, 0.17],
  });
  y -= 16;

  drawMixedText(page, order.customerName || (lang === 'bn' ? 'সম্মানিত ক্রেতা' : 'Valued Guest'), MARGIN_X, y, {
    size: 10,
    bold: true,
  });
  drawMixedText(
    page,
    `${lang === 'bn' ? 'স্ট্যাটাস' : 'Status'}: ${String(order.status || 'pending').toUpperCase()}`,
    320,
    y,
    { size: 10, bold: true }
  );
  y -= 14;

  drawMixedText(page, `${lang === 'bn' ? 'ফোন' : 'Phone'}: ${order.customerPhone || '-'}`, MARGIN_X, y, {
    size: 9.5,
  });
  drawMixedText(
    page,
    `${lang === 'bn' ? 'মাধ্যম' : 'Method'}: ${String(order.paymentMethod || 'cod').toUpperCase()}`,
    320,
    y,
    { size: 9.5 }
  );
  y -= 14;

  if (order.customerEmail) {
    drawMixedText(page, `${lang === 'bn' ? 'ইমেইল' : 'Email'}: ${order.customerEmail}`, MARGIN_X, y, {
      size: 9.5,
    });
  }
  drawMixedText(
    page,
    `${lang === 'bn' ? 'ভেরিফিকেশন' : 'Verification'}: ${String(order.paymentVerificationStatus || 'pending_cod')
      .replace(/_/g, ' ')
      .toUpperCase()}`,
    320,
    y,
    { size: 9.5 }
  );
  y -= 14;

  const addrLines = wrapMixedText(`${order.address}, ${order.city} (${order.shippingZone})`, 255, 9.5);
  for (let i = 0; i < addrLines.length; i += 1) {
    drawMixedText(page, addrLines[i], MARGIN_X, y, { size: 9.5 });
    if (i === 0 && (order.paymentTxId || order.paymentReference)) {
      drawMixedText(
        page,
        `Ref / TxID: ${order.paymentTxId || order.paymentReference}`,
        320,
        y,
        { size: 9.5 }
      );
    }
    y -= 14;
  }

  y -= 6;
  drawRule(page, y, 1);
  y -= 16;

  const drawTableHeader = (targetPage: PDFPage, yPos: number) => {
    drawMixedText(targetPage, lang === 'bn' ? 'পণ্য ও ভ্যারিয়েশন' : 'ITEM & VARIATION', MARGIN_X, yPos, {
      size: 9,
      bold: true,
      color: [0.56, 0.43, 0.17],
    });
    drawMixedText(targetPage, 'SKU', 316, yPos, {
      size: 9,
      bold: true,
      color: [0.56, 0.43, 0.17],
    });
    drawMixedText(targetPage, lang === 'bn' ? 'পরিমাণ' : 'QTY', 410, yPos, {
      size: 9,
      bold: true,
      color: [0.56, 0.43, 0.17],
      align: 'right',
    });
    drawMixedText(targetPage, lang === 'bn' ? 'মূল্য' : 'UNIT', 475, yPos, {
      size: 9,
      bold: true,
      color: [0.56, 0.43, 0.17],
      align: 'right',
    });
    drawMixedText(targetPage, lang === 'bn' ? 'মোট' : 'TOTAL', RIGHT_X, yPos, {
      size: 9,
      bold: true,
      color: [0.56, 0.43, 0.17],
      align: 'right',
    });
  };

  drawTableHeader(page, y);
  y -= 8;
  drawRule(page, y, 0.5, [0.8, 0.78, 0.72]);
  y -= 16;

  const ensureSpace = (needed: number) => {
    if (y - needed >= 110) return;
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = 770;
    drawTableHeader(page, y);
    y -= 8;
    drawRule(page, y, 0.5, [0.8, 0.78, 0.72]);
    y -= 16;
  };

  const items = Array.isArray(order.items) ? order.items : [];
  for (const item of items.slice(0, 50)) {
    const primaryTitle =
      lang === 'bn'
        ? item.titleBn || item.titleEn || 'পণ্য'
        : item.titleEn || item.titleBn || 'Boutique Item';
    const titleLines = wrapMixedText(primaryTitle, 260, 9.5, true);
    const metaParts = [
      item.variantLabel,
      item.color ? `${lang === 'bn' ? 'রং' : 'Color'}: ${lang === 'bn' && item.colorBn ? item.colorBn : item.color}` : '',
      item.size ? `${lang === 'bn' ? 'সাইজ' : 'Size'}: ${item.size}` : '',
    ].filter(Boolean);
    const metaText = metaParts.join(' | ');
    const neededHeight = titleLines.length * 13 + (metaText ? 13 : 0) + 10;
    ensureSpace(neededHeight);

    drawMixedText(page, titleLines[0] || 'Boutique Item', MARGIN_X, y, { size: 9.5, bold: true });
    drawMixedText(page, String(item.sku || '-').slice(0, 14), 316, y, { size: 8.5 });
    drawMixedText(page, String(item.quantity || 1), 410, y, { size: 9.5, align: 'right' });
    drawMixedText(page, fmtMoney(item.unitPriceBDT, lang), 475, y, { size: 9, align: 'right' });
    drawMixedText(page, fmtMoney(item.unitPriceBDT * item.quantity, lang), RIGHT_X, y, {
      size: 9.5,
      bold: true,
      align: 'right',
    });
    y -= 13;

    for (let li = 1; li < titleLines.length; li += 1) {
      drawMixedText(page, titleLines[li], MARGIN_X, y, { size: 9.5, bold: true });
      y -= 12;
    }

    if (metaText) {
      drawMixedText(page, metaText.slice(0, 68), MARGIN_X, y, {
        size: 8.2,
        color: [0.35, 0.34, 0.31],
      });
      y -= 13;
    }

    drawRule(page, y + 4, 0.3, [0.9, 0.88, 0.84]);
    y -= 5;
  }

  ensureSpace(95);
  y -= 6;
  drawRule(page, y + 10, 0.8);

  const labelX = 350;

  drawMixedText(page, lang === 'bn' ? 'সাবটোটাল:' : 'Subtotal:', labelX, y, { size: 9.5 });
  drawMixedText(page, fmtMoney(order.subtotalBDT, lang), RIGHT_X, y, { size: 9.5, align: 'right' });
  y -= 15;

  if (order.discountBDT && order.discountBDT > 0) {
    drawMixedText(
      page,
      `${lang === 'bn' ? 'ডিসকাউন্ট' : 'Discount'}${order.promoCode ? ` (${order.promoCode})` : ''}:`,
      labelX,
      y,
      { size: 9.5 }
    );
    drawMixedText(page, `-${fmtMoney(order.discountBDT, lang)}`, RIGHT_X, y, {
      size: 9.5,
      align: 'right',
    });
    y -= 15;
  }

  drawMixedText(page, lang === 'bn' ? 'ডেলিভারি চার্জ:' : 'Delivery Charge:', labelX, y, { size: 9.5 });
  drawMixedText(
    page,
    order.deliveryFeeBDT === 0
      ? lang === 'bn'
        ? 'ফ্রি ডেলিভারি'
        : 'Complimentary'
      : fmtMoney(order.deliveryFeeBDT, lang),
    RIGHT_X,
    y,
    { size: 9.5, align: 'right' }
  );
  y -= 18;

  drawRule(page, y + 12, 1);
  drawMixedText(page, lang === 'bn' ? 'সর্বমোট:' : 'GRAND TOTAL:', labelX, y - 2, {
    size: 11,
    bold: true,
  });
  drawMixedText(page, fmtMoney(order.totalBDT, lang), RIGHT_X, y - 2, {
    size: 11,
    bold: true,
    color: [0.56, 0.43, 0.17],
    align: 'right',
  });
  y -= 28;

  if (order.notes) {
    drawMixedText(
      page,
      `${lang === 'bn' ? 'ক্রেতার নোট' : 'Customer Note'}: ${String(order.notes).slice(0, 85)}`,
      MARGIN_X,
      y,
      { size: 8.5, color: [0.35, 0.34, 0.31] }
    );
  }

  // Footer on the final page
  const footerLine = [
    brandName,
    brand?.contactPhone || '+880 1700-000000',
    brand?.contactEmail || 'concierge@fuglucollection.com',
  ]
    .filter(Boolean)
    .join(' | ');
  drawRule(page, 66, 0.5, [0.85, 0.82, 0.75]);
  drawMixedText(page, footerLine, MARGIN_X, 52, { size: 8, color: [0.4, 0.38, 0.35] });
  drawMixedText(
    page,
    lang === 'bn'
      ? 'ফুগলু কালেকশন বেছে নেওয়ার জন্য ধন্যবাদ — প্রতিটি বুননে আভিজাত্য।'
      : 'Thank you for choosing FUGLU COLLECTION - Elegance in Every Thread.',
    MARGIN_X,
    38,
    { size: 8.5, color: [0.56, 0.43, 0.17] }
  );

  return doc.save({ useObjectStreams: false });
}
