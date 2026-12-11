// TODO: REMOVE BEFORE PRODUCTION
// Deterministic mock AI responses for Agent A (Admin CMS) and Agent B (Storefront Concierge)
// used in local development / AI Studio preview when GEMINI_API_KEY or live Supabase is absent.

import { DEFAULT_CATEGORIES, DEFAULT_CMS, DEFAULT_PRODUCTS } from '../src/lib/defaultSeed';

interface CatalogLikeProduct {
  id: string;
  categoryId: string;
  titleBn: string;
  titleEn: string;
  priceBDT: number;
  featured?: boolean;
  variants?: Array<{ id?: string; labelBn?: string; labelEn?: string; stock?: number }>;
}

interface CatalogLikeCategory {
  id: string;
  nameBn: string;
  nameEn: string;
}

const DEMO_TRACKING_SEED: Record<
  string,
  { orderNumber: string; status: string; paymentMethod: string; city: string; totalBDT: number }
> = {
  'FC-2026-10421': {
    orderNumber: 'FC-2026-10421',
    status: 'confirmed',
    paymentMethod: 'cod',
    city: 'Dhaka',
    totalBDT: 4920,
  },
  'FC-2026-10422': {
    orderNumber: 'FC-2026-10422',
    status: 'pending',
    paymentMethod: 'bkash',
    city: 'Chattogram',
    totalBDT: 3380,
  },
};

function findBestMatchingProduct(
  text: string,
  products: CatalogLikeProduct[]
): CatalogLikeProduct | undefined {
  const q = text.toLowerCase();
  let best: CatalogLikeProduct | undefined;
  let bestScore = 0;

  for (const p of products) {
    const tokens = `${p.titleEn} ${p.titleBn} ${p.id}`
      .toLowerCase()
      .split(/[^a-z0-9\u0980-\u09ff]+/)
      .filter((tok) => tok.length >= 3);
    let score = 0;
    for (const tok of tokens) {
      if (q.includes(tok)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore > 0 ? best : products[0];
}

export function buildMockAgentAResponse(body: {
  action?: 'generate_seo' | 'cms_command' | 'test_connection' | 'analyze_product_image';
  topic?: string;
  categoryName?: string;
  instruction?: string;
  lang?: 'bn' | 'en';
  mockContext?: {
    products?: CatalogLikeProduct[];
    categories?: CatalogLikeCategory[];
  };
}) {
  const model = 'gemini-4-hydrogen (mock-mode)';

  if (body.action === 'test_connection') {
    return {
      ok: true,
      mock: true,
      model,
      text: 'Agent A test-mode worker is active and ready for SEO generation and CMS commands.',
    };
  }

  if (body.action === 'analyze_product_image') {
    return {
      ok: true,
      mock: true,
      savedAsDraft: true,
      productId: 'prod-draft-mock',
      analyzedProduct: {
        titleEn: 'Exquisite Emerald Atelier Three-Piece',
        titleBn: 'এক্সকুইজিট এমারেল্ড অ্যাটেলিয়ার থ্রি-পিস',
        shortDescriptionEn: 'Curated silk unstitched ensemble with gold Zari embroidery.',
        shortDescriptionBn: 'স্বর্ণালী জারি এমব্রয়ডারি সহ বাছাইকৃত সিল্ক আনস্টিচড থ্রি-পিস।',
        longDescriptionEn: 'Hand-crafted luxury unstitched three-piece ensemble for refined festive occasions.',
        longDescriptionBn: 'উৎসব ও বিশেষ সন্ধ্যার জন্য হাতে তৈরি ঐতিহ্যবাহী বিলাসবহুল থ্রি-পিস।',
        category: 'Unstitched / Dresses',
        color: 'Emerald',
        pattern: 'Floral Damask',
        material: 'Pure Silk',
        style: 'Traditional Royal',
        seoTags: ['emerald dress', 'silk three piece', 'fuglu collection', 'unstitched'],
        suggestedPriceBDT: 5800,
      },
    };
  }

  if (body.action === 'generate_seo') {
    const topic = (body.topic || 'Signature Atelier Piece').trim();
    const catName = (body.categoryName || 'Boutique Collection').trim();
    const cleanSlugWords = topic
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
      .slice(0, 5);

    return {
      ok: true,
      mock: true,
      model,
      seoPack: {
        titleBn: `FUGLU ${topic} — অ্যাটেলিয়ার সংস্করণ`,
        titleEn: `${topic} — FUGLU Atelier Edition`,
        subtitleBn: `${catName} কালেকশনের নিখুঁত কারুকাজ ও আধুনিক আভিজাত্য`,
        subtitleEn: `Curated ${catName} artistry with refined evening finish`,
        descriptionBn: `FUGLU COLLECTION-এর "${topic}" তৈরি হয়েছে বাছাইকৃত উপকরণ ও সূক্ষ্ম নকশায়, যা বাংলাদেশের উৎসব ও বিশেষ সন্ধ্যার জন্য মানানসই।`,
        descriptionEn: `Designed for refined occasions in Bangladesh, "${topic}" blends curated craftsmanship with enduring comfort from FUGLU COLLECTION.`,
        seoTitle: `${topic} | FUGLU COLLECTION Bangladesh`,
        seoDescription: `Shop ${topic} from FUGLU COLLECTION's ${catName} edit with nationwide delivery and Cash on Delivery across Bangladesh.`,
        tags: cleanSlugWords.length > 0 ? [...cleanSlugWords, 'fuglu'] : ['fuglu', 'atelier', 'boutique'],
      },
    };
  }

  const instruction = (body.instruction || '').trim();
  const q = instruction.toLowerCase();
  const products: CatalogLikeProduct[] =
    body.mockContext?.products && body.mockContext.products.length > 0
      ? body.mockContext.products
      : DEFAULT_PRODUCTS;
  const categories: CatalogLikeCategory[] =
    body.mockContext?.categories && body.mockContext.categories.length > 0
      ? body.mockContext.categories
      : DEFAULT_CATEGORIES;

  const target = findBestMatchingProduct(instruction, products);
  const numberMatch = /(\d{2,6})/.exec(instruction.replace(/,/g, ''));
  const parsedNumber = numberMatch ? Number(numberMatch[1]) : undefined;

  if ((q.includes('create') || q.includes('add product')) && parsedNumber) {
    const titleMatch = /(?:create|add)\s+(?:product\s+)?["']?([^"'\d]+?)["']?(?:\s+at|\s+price|\s+for|\s+\d|$)/i.exec(
      instruction
    );
    const titleEn = titleMatch?.[1]?.trim() || 'Atelier Limited Edition Piece';
    const summary = `Created "${titleEn}" at BDT ${parsedNumber} in mock store.`;
    const plan = {
      commandType: 'create_product',
      summary,
      categoryId: categories[0]?.id || 'cat-unstitched',
      titleEn,
      titleBn: titleEn,
      priceBDT: parsedNumber,
      stock: 10,
      featured: true,
    };
    return {
      ok: true,
      mock: true,
      executed: true,
      commandType: plan.commandType,
      message: summary,
      mockPlan: plan,
    };
  }

  if (target && (q.includes('price') || q.includes('দাম')) && parsedNumber && parsedNumber > 0) {
    const summary = `Updated price of "${target.titleEn}" to BDT ${parsedNumber}.`;
    const plan = {
      commandType: 'update_price',
      summary,
      targetProductId: target.id,
      priceBDT: parsedNumber,
    };
    return {
      ok: true,
      mock: true,
      executed: true,
      commandType: plan.commandType,
      message: summary,
      affectedProductId: target.id,
      mockPlan: plan,
    };
  }

  if (target && (q.includes('stock') || q.includes('qty') || q.includes('স্টক')) && parsedNumber !== undefined) {
    const firstVarId = target.variants?.[0]?.id;
    const summary = `Set stock of "${target.titleEn}" to ${parsedNumber} units.`;
    const plan = {
      commandType: 'update_stock',
      summary,
      targetProductId: target.id,
      targetVariantId: firstVarId,
      stock: parsedNumber,
    };
    return {
      ok: true,
      mock: true,
      executed: true,
      commandType: plan.commandType,
      message: summary,
      affectedProductId: target.id,
      mockPlan: plan,
    };
  }

  if (target && q.includes('feature')) {
    const featured = !q.includes('unfeature') && !q.includes('remove');
    const summary = `${featured ? 'Featured' : 'Unfeatured'} "${target.titleEn}" on storefront.`;
    const plan = {
      commandType: 'toggle_featured',
      summary,
      targetProductId: target.id,
      featured,
    };
    return {
      ok: true,
      mock: true,
      executed: true,
      commandType: plan.commandType,
      message: summary,
      affectedProductId: target.id,
      mockPlan: plan,
    };
  }

  if (
    target &&
    (q.includes('delete product') ||
      (q.includes('delete') && !q.includes('feature')) ||
      q.includes('মুছে'))
  ) {
    const summary = `Deleted "${target.titleEn}" from mock catalog.`;
    const plan = {
      commandType: 'delete_product',
      summary,
      targetProductId: target.id,
    };
    return {
      ok: true,
      mock: true,
      executed: true,
      commandType: plan.commandType,
      message: summary,
      affectedProductId: target.id,
      mockPlan: plan,
    };
  }

  return {
    ok: true,
    mock: true,
    executed: false,
    commandType: 'answer_only',
    message: `Mock Agent A processed "${instruction}". Try commands like "Update price of Rose-Copper Buckle Velvet Mules to 3400" or "Set stock of Cypress Emerald to 20".`,
  };
}

export function buildMockAgentBResponse(body: {
  message?: string;
  lang?: 'bn' | 'en';
  orderNumber?: string;
  mockContext?: {
    products?: CatalogLikeProduct[];
    categories?: CatalogLikeCategory[];
    dhakaDeliveryFee?: number;
    outsideDhakaDeliveryFee?: number;
    freeShippingThreshold?: number;
    orderTracking?: {
      orderNumber: string;
      status: string;
      paymentMethod: string;
      city: string;
      totalBDT: number;
    } | null;
  };
}) {
  const lang = body.lang === 'en' ? 'en' : 'bn';
  const msg = (body.message || '').trim();
  const q = msg.toLowerCase();

  const products: CatalogLikeProduct[] =
    body.mockContext?.products && body.mockContext.products.length > 0
      ? body.mockContext.products
      : DEFAULT_PRODUCTS;

  const dhakaFee = body.mockContext?.dhakaDeliveryFee ?? DEFAULT_CMS.dhakaDeliveryFee;
  const outsideFee = body.mockContext?.outsideDhakaDeliveryFee ?? DEFAULT_CMS.outsideDhakaDeliveryFee;
  const freeThreshold =
    body.mockContext?.freeShippingThreshold ?? DEFAULT_CMS.freeShippingThreshold;

  const orderMatch = /FC-\d{4}-\d{4,8}/i.exec(body.orderNumber || msg);
  const trackingObj =
    body.mockContext?.orderTracking ||
    (orderMatch ? DEMO_TRACKING_SEED[orderMatch[0].toUpperCase()] : null);

  const needsSupportTicket =
    /(refund|damage|broken|complaint|human|agent|support|custom|bulk|exchange|রিফান্ড|সমস্যা|অভিযোগ|কথা বলতে)/i.test(
      msg
    );
  const ticketId = needsSupportTicket
    ? `tkt-mock-${Date.now().toString(36)}`
    : null;

  if (trackingObj) {
    const reply =
      lang === 'bn'
        ? `অর্ডার নম্বর ${trackingObj.orderNumber}-এর বর্তমান স্ট্যাটাস: ${trackingObj.status.toUpperCase()} (${trackingObj.city}, মোট ৳ ${trackingObj.totalBDT.toLocaleString()}, পেমেন্ট: ${trackingObj.paymentMethod.toUpperCase()})।`
        : `Order ${trackingObj.orderNumber} is currently ${trackingObj.status.toUpperCase()} for delivery to ${trackingObj.city} (Total BDT ${trackingObj.totalBDT.toLocaleString()}, method: ${trackingObj.paymentMethod.toUpperCase()}).`;
    return {
      ok: true,
      mock: true,
      reply,
      recommendedProductIds: [],
      needsSupportTicket,
      ticketId,
      model: 'gemini-4-hydrogen (mock-mode)',
    };
  }

  const scored = products
    .map((p) => {
      const hay = `${p.titleEn} ${p.titleBn} ${p.categoryId}`.toLowerCase();
      let score = 0;

      // Exact title / token overlap
      const words = `${p.titleEn} ${p.titleBn}`
        .toLowerCase()
        .split(/[^a-z0-9\u0980-\u09ff]+/)
        .filter((w) => w.length >= 3);
      for (const word of words) {
        if (q.includes(word)) score += 2;
      }

      // Department-specific boosts
      if (
        p.categoryId === 'cat-footwear' &&
        /(shoe|footwear|mule|heels?|sandal|flat|জুতা|হিল|মিউল|স্যান্ডেল)/i.test(q)
      ) {
        score += 4;
      }
      if (
        p.categoryId === 'cat-cosmetics' &&
        /(cosmetic|lip|serum|skin|shade|face|eyes|কসমেটিকস|লিপস্টিক|সিরাম|শেড)/i.test(q)
      ) {
        score += 4;
      }
      if (
        p.categoryId === 'cat-unstitched' &&
        /(dress|three[- ]?piece|stitched|unstitched|silk|georgette|chikankari|lawn|cotton|থ্রি-পিস|ড্রেস|কামিজ|স্টিচড)/i.test(
          q
        )
      ) {
        score += 4;
      }
      if (hay.includes('velvet') && q.includes('velvet')) {
        score += 1;
      }

      return { product: p, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.product);

  let matched = scored;

  if (matched.length === 0) {
    matched = products.slice(0, 2);
  } else {
    matched = matched.slice(0, 3);
  }

  const lines = matched
    .map((p) => {
      const totalStock = (p.variants || []).reduce((s, v) => s + Math.max(0, Number(v.stock || 0)), 0);
      return lang === 'bn'
        ? `• ${p.titleBn} — ৳ ${p.priceBDT.toLocaleString()} (স্টক: ${totalStock}টি)`
        : `• ${p.titleEn} — BDT ${p.priceBDT.toLocaleString()} (Stock: ${totalStock})`;
    })
    .join('\n');

  let reply = '';
  if (needsSupportTicket) {
    reply =
      lang === 'bn'
        ? `আপনার বিষয়টি গুরুত্বসহকারে গ্রহণ করা হয়েছে এবং আমাদের সাপোর্ট ডেস্কের জন্য একটি টিকিট (${ticketId}) তৈরি করা হয়েছে। ৩ দিনের মধ্যে অব্যবহৃত পণ্য এক্সচেঞ্জের সুবিধা রয়েছে।`
        : `Thank you for reaching out. We have opened support ticket ${ticketId} for our concierge desk to assist you promptly. Unused items are eligible for exchange within 3 days.`;
  } else if (/(delivery|shipping|charge|cod|bkash|nagad|ডেলিভারি|চার্জ|বিকাশ)/i.test(q)) {
    reply =
      lang === 'bn'
        ? `ঢাকার ভেতরে ডেলিভারি চার্জ ৳ ${dhakaFee} এবং ঢাকার বাইরে ৳ ${outsideFee}। ৳ ${freeThreshold.toLocaleString()}+ অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি! ক্যাশ অন ডেলিভারি ও বিকাশ/নগদ/রকেট সুবিধা চালু আছে।`
        : `Delivery is BDT ${dhakaFee} inside Dhaka and BDT ${outsideFee} nationwide (free on orders over BDT ${freeThreshold.toLocaleString()}). Cash on Delivery, bKash, Nagad, and Rocket are supported.`;
  } else {
    reply =
      lang === 'bn'
        ? `FUGLU কালেকশনে আপনার পছন্দের জন্য এই পণ্যগুলো বর্তমানে স্টকে রয়েছে:\n${lines}\n\nঢাকায় ডেলিভারি ৳ ${dhakaFee} এবং ৳ ${freeThreshold.toLocaleString()}+ অর্ডারে ফ্রি ডেলিভারি।`
        : `Here are matching pieces currently in stock at FUGLU COLLECTION:\n${lines}\n\nInside Dhaka delivery is BDT ${dhakaFee} (free over BDT ${freeThreshold.toLocaleString()}).`;
  }

  return {
    ok: true,
    mock: true,
    reply,
    recommendedProductIds: matched.map((p) => p.id),
    needsSupportTicket,
    ticketId,
    model: 'gemini-4-hydrogen (mock-mode)',
  };
}
