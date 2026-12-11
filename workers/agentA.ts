import { GoogleGenAI, Type } from '@google/genai';
import {
  HIGH_RISK_AGENT_TOOLS,
  isAgentToolAuthorized,
  isValidPublicHttpUrl,
  type AgentPermissionKey,
  type AgentPlatformConfig,
} from '../src/lib/commerce';
import { DEFAULT_AGENT_CONFIG } from '../src/lib/defaultSeed';
import {
  isMockFallbackAllowed,
  logWorkerEvent,
  resolveRequestMockHostname,
  supabaseRestDelete,
  supabaseRestGetOne,
  supabaseRestSelect,
  supabaseRestUpdate,
  supabaseRestUpsert,
  verifyAdminAccess,
  verifySupabaseToken,
  withPromiseTimeout,
  type WorkerEnv,
} from './supabaseAuth';
import { purgeStorefrontCaches } from './cacheHelper';
// TODO: REMOVE BEFORE PRODUCTION
import { buildMockAgentAResponse } from './mockFallback';

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';

function buildAi(env: WorkerEnv) {
  if (!env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isFallbackEligibleError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('not found')
  );
}

const MAX_AGENT_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_INLINE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

export function validateAgentImageInput(params: {
  imageBase64?: string;
  imageUrl?: string;
}):
  | { ok: true; inlineData?: { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string }; safeUrl?: string }
  | { ok: false; error: string } {
  const rawB64 = (params.imageBase64 || '').trim();
  const rawUrl = (params.imageUrl || '').trim();
  if (!rawB64 && !rawUrl) {
    return { ok: false, error: 'Product image (imageBase64 or imageUrl) is required.' };
  }
  if (rawUrl) {
    if (!isValidPublicHttpUrl(rawUrl)) {
      return { ok: false, error: 'Image URL must be a valid public http(s) URL.' };
    }
    return { ok: true, safeUrl: rawUrl };
  }

  let mime: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/jpeg';
  let payload = rawB64;
  if (rawB64.startsWith('data:')) {
    const match = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(rawB64);
    if (!match) {
      return { ok: false, error: 'Unsupported base64 image data URI format.' };
    }
    const declaredMime = match[1].toLowerCase().trim();
    if (declaredMime === 'image/svg+xml' || !ALLOWED_INLINE_MIMES.has(declaredMime)) {
      return { ok: false, error: 'Only PNG, JPEG, and WebP images are permitted (SVG is disallowed).' };
    }
    mime = declaredMime === 'image/jpg' ? 'image/jpeg' : (declaredMime as 'image/png' | 'image/jpeg' | 'image/webp');
    payload = match[2].replace(/\s+/g, '');
  } else {
    payload = rawB64.replace(/\s+/g, '');
  }

  const approxBytes = Math.floor((payload.length * 3) / 4);
  if (approxBytes === 0 || approxBytes > MAX_AGENT_IMAGE_BYTES) {
    return { ok: false, error: 'Image size must be under 5 MB.' };
  }

  return { ok: true, inlineData: { mimeType: mime, data: payload } };
}

const COMMAND_PERMISSION_MAP: Record<string, AgentPermissionKey> = {
  create_product: 'product_management',
  update_price: 'product_management',
  toggle_featured: 'cms_management',
  update_seo: 'content_editing',
  update_stock: 'inventory_management',
  delete_product: 'product_management',
  answer_only: 'read_only',
};

function mergePermissions(
  raw?: Partial<Record<AgentPermissionKey, boolean>>
): Record<AgentPermissionKey, boolean> {
  return {
    ...DEFAULT_AGENT_CONFIG.agentA.permissions,
    ...(raw || {}),
  };
}

export async function handleAgentA(
  request: Request,
  env: WorkerEnv,
  ctx?: { waitUntil?: (p: Promise<unknown>) => void }
): Promise<Response> {
  const reqHost = resolveRequestMockHostname(request);
  const user = await verifySupabaseToken(request.headers.get('Authorization'), env, reqHost);
  if (!user) {
    return Response.json({ error: 'Authentication required for Agent A.' }, { status: 401 });
  }
  const isAdmin = await verifyAdminAccess(user, env, reqHost);
  if (!isAdmin) {
    logWorkerEvent('warn', 'agent_a_forbidden', { uid: user.uid });
    return Response.json({ error: 'Admin privileges required for Agent A.' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'generate_seo' | 'cms_command' | 'test_connection' | 'analyze_product_image';
    topic?: string;
    categoryName?: string;
    instruction?: string;
    lang?: 'bn' | 'en';
    confirmHighRisk?: boolean;
    imageBase64?: string;
    imageUrl?: string;
    priceHint?: number;
    categoryHint?: string;
    mockContext?: {
      products?: Array<{
        id: string;
        categoryId: string;
        titleBn: string;
        titleEn: string;
        priceBDT: number;
        featured?: boolean;
        variants?: Array<{ id?: string; labelBn?: string; labelEn?: string; stock?: number }>;
      }>;
      categories?: Array<{ id: string; nameBn: string; nameEn: string }>;
    };
  };

  let agentAConfig = DEFAULT_AGENT_CONFIG.agentA;
  if (env.SUPABASE_URL && (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY)) {
    const intRow = await supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', env);
    const val = (intRow?.value as { agentConfig?: AgentPlatformConfig } | undefined)?.agentConfig;
    if (val?.agentA) {
      agentAConfig = {
        ...DEFAULT_AGENT_CONFIG.agentA,
        ...val.agentA,
        permissions: mergePermissions(val.agentA.permissions),
      };
    }
  }

  if (agentAConfig.enabled === false) {
    return Response.json(
      { error: 'Agent A is currently disabled by administrator settings.' },
      { status: 403 }
    );
  }

  if (
    isMockFallbackAllowed(env, reqHost) &&
    (user.accessToken === 'mock-admin-token' || !env.GEMINI_API_KEY)
  ) {
    const mockRes = buildMockAgentAResponse(body);
    const cmdType = (mockRes as Record<string, unknown>)?.commandType as string | undefined;
    const reqPerm = (cmdType && COMMAND_PERMISSION_MAP[cmdType]) || 'read_only';
    if (cmdType && !isAgentToolAuthorized(agentAConfig.permissions, reqPerm)) {
      return Response.json(
        { error: `Agent A is not permitted to run "${cmdType}" (missing "${reqPerm}").` },
        { status: 403 }
      );
    }
    if (
      cmdType &&
      HIGH_RISK_AGENT_TOOLS.has(cmdType) &&
      agentAConfig.requireApprovalForHighRisk &&
      !body.confirmHighRisk
    ) {
      return Response.json({
        ok: true,
        executed: false,
        requiresApproval: true,
        commandType: cmdType,
        pendingPlan: (mockRes as Record<string, unknown>)?.mockPlan,
        message: `Approval required before running high-risk command "${cmdType}": ${(mockRes as Record<string, unknown>)?.message}`,
      });
    }
    return Response.json(mockRes);
  }

  try {
    const ai = buildAi(env);
    let primaryModel = env.GEMINI_MODEL || PRIMARY_MODEL;

    if (body.action === 'test_connection') {
      let activeModel = primaryModel;
      let resp;
      try {
        resp = await withPromiseTimeout(
          ai.models.generateContent({
            model: primaryModel,
            contents: 'Respond with one concise sentence confirming Fuglu Collection Agent A is active on Gemini.',
          }),
          15000,
          'Gemini Agent A test'
        );
      } catch (err) {
        if (isFallbackEligibleError(err)) {
          activeModel = primaryModel !== PRIMARY_MODEL ? PRIMARY_MODEL : FALLBACK_MODEL;
          resp = await withPromiseTimeout(
            ai.models.generateContent({
              model: activeModel,
              contents: 'Respond with one concise sentence confirming Fuglu Collection Agent A is active on Gemini.',
            }),
            15000,
            'Gemini Agent A test fallback'
          );
        } else {
          throw err;
        }
      }
      return Response.json({
        ok: true,
        model: activeModel,
        text: resp.text || 'Agent A connected.',
      });
    }

    if (body.action === 'analyze_product_image') {
      if (!isAgentToolAuthorized(agentAConfig.permissions, 'product_management')) {
        return Response.json(
          { error: 'Agent A permission "product_management" is disabled.' },
          { status: 403 }
        );
      }

      const imageCheck = validateAgentImageInput({
        imageBase64: body.imageBase64,
        imageUrl: body.imageUrl,
      });
      if (!imageCheck.ok) {
        return Response.json({ error: imageCheck.error }, { status: 400 });
      }

      const safePriceHint =
        typeof body.priceHint === 'number' &&
        Number.isFinite(body.priceHint) &&
        body.priceHint >= 1 &&
        body.priceHint <= 5_000_000
          ? Math.round(body.priceHint)
          : undefined;

      const promptText = `Analyze this product image for Fuglu Collection (Bangladesh luxury boutique fashion: Three Piece, Footwear, Cosmetics). Optional Price Hint: ${safePriceHint || 'Auto'}, Category Hint: ${(body.categoryHint || 'Auto').slice(0, 80)}. Extract structured product data with attributes: title (titleEn & titleBn), short_description, long_description, category, color, pattern, material, style, and seo_tags.`;

      const parts: Array<string | { inlineData: { mimeType: string; data: string } }> = [promptText];
      if (imageCheck.inlineData) {
        parts.push({ inlineData: imageCheck.inlineData });
      } else if (imageCheck.safeUrl) {
        parts.push(`Image URL: ${imageCheck.safeUrl}`);
      }

      let resp;
      try {
        resp = await withPromiseTimeout(
          ai.models.generateContent({
            model: primaryModel,
            contents: parts,
            config: {
              systemInstruction: 'You are Agent A, the Product Catalog Curator for Fuglu Collection. Analyze product imagery safely and return structured JSON matching the requested schema.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  titleEn: { type: Type.STRING },
                  titleBn: { type: Type.STRING },
                  shortDescriptionEn: { type: Type.STRING },
                  shortDescriptionBn: { type: Type.STRING },
                  longDescriptionEn: { type: Type.STRING },
                  longDescriptionBn: { type: Type.STRING },
                  category: { type: Type.STRING },
                  color: { type: Type.STRING },
                  pattern: { type: Type.STRING },
                  material: { type: Type.STRING },
                  style: { type: Type.STRING },
                  seoTags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  suggestedPriceBDT: { type: Type.NUMBER },
                },
                required: [
                  'titleEn',
                  'titleBn',
                  'shortDescriptionEn',
                  'shortDescriptionBn',
                  'longDescriptionEn',
                  'longDescriptionBn',
                  'category',
                  'color',
                  'pattern',
                  'material',
                  'style',
                  'seoTags',
                  'suggestedPriceBDT',
                ],
              },
            },
          }),
          25000,
          'Gemini Agent A image analysis'
        );
      } catch (err) {
        if (isFallbackEligibleError(err)) {
          resp = await withPromiseTimeout(
            ai.models.generateContent({
              model: primaryModel !== PRIMARY_MODEL ? PRIMARY_MODEL : FALLBACK_MODEL,
              contents: parts,
              config: {
                systemInstruction: 'You are Agent A, the Product Catalog Curator for Fuglu Collection. Analyze product imagery safely and return structured JSON matching the requested schema.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    titleEn: { type: Type.STRING },
                    titleBn: { type: Type.STRING },
                    shortDescriptionEn: { type: Type.STRING },
                    shortDescriptionBn: { type: Type.STRING },
                    longDescriptionEn: { type: Type.STRING },
                    longDescriptionBn: { type: Type.STRING },
                    category: { type: Type.STRING },
                    color: { type: Type.STRING },
                    pattern: { type: Type.STRING },
                    material: { type: Type.STRING },
                    style: { type: Type.STRING },
                    seoTags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestedPriceBDT: { type: Type.NUMBER },
                  },
                  required: [
                    'titleEn',
                    'titleBn',
                    'shortDescriptionEn',
                    'shortDescriptionBn',
                    'longDescriptionEn',
                    'longDescriptionBn',
                    'category',
                    'color',
                    'pattern',
                    'material',
                    'style',
                    'seoTags',
                    'suggestedPriceBDT',
                  ],
                },
              },
            }),
            25000,
            'Gemini Agent A image analysis fallback'
          );
        } else {
          throw err;
        }
      }

      const analyzed = JSON.parse((resp.text || '{}').trim()) as {
        titleEn: string;
        titleBn: string;
        shortDescriptionEn: string;
        shortDescriptionBn: string;
        longDescriptionEn: string;
        longDescriptionBn: string;
        category: string;
        color: string;
        pattern: string;
        material: string;
        style: string;
        seoTags: string[];
        suggestedPriceBDT: number;
      };

      // Save as draft by default (is_active: false)
      const id = `prod-draft-${Date.now().toString(36)}`;
      const variantId = `v-draft-${Date.now().toString(36)}`;
      const sku = `FC-DFT-${Date.now().toString().slice(-4)}`;
      const rawAiPrice = Number(analyzed.suggestedPriceBDT);
      const safeAiPrice =
        Number.isFinite(rawAiPrice) && rawAiPrice >= 1 && rawAiPrice <= 5_000_000
          ? Math.round(rawAiPrice)
          : 4500;
      const price = safePriceHint || safeAiPrice;
      const imageUrl = imageCheck.safeUrl || '/src/assets/images/fuglu_dress_emerald_1796247328962.jpg';

      const draftRes = await supabaseRestUpsert({
        table: 'products',
        row: {
          id,
          category_id: 'cat-unstitched',
          slug: analyzed.titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || id,
          title_bn: analyzed.titleBn,
          title_en: analyzed.titleEn,
          subtitle_bn: analyzed.shortDescriptionBn,
          subtitle_en: analyzed.shortDescriptionEn,
          description_bn: analyzed.longDescriptionBn,
          description_en: analyzed.longDescriptionEn,
          seo_title: analyzed.titleEn,
          seo_description: analyzed.shortDescriptionEn,
          tags: analyzed.seoTags || [],
          sku,
          price_bdt: price,
          images: [imageUrl],
          variants: [
            {
              id: variantId,
              labelBn: 'স্ট্যান্ডার্ড',
              labelEn: 'Standard',
              sku: `${sku}-STD`,
              stock: 10,
              color: analyzed.color,
            },
          ],
          featured: false,
          is_active: false, // Saved as draft by default
        },
        env,
        userAccessToken: user.accessToken,
      });

      if (!draftRes.ok) {
        return Response.json({ error: draftRes.error || 'Failed to save product draft.' }, { status: 400 });
      }

      await supabaseRestUpsert({
        table: 'product_stock',
        row: {
          id: `${id}_${variantId}`,
          product_id: id,
          variant_id: variantId,
          stock: 10,
        },
        env,
        userAccessToken: user.accessToken,
      });

      await purgeStorefrontCaches(ctx);
      logWorkerEvent('info', 'agent_a_draft_created_from_image', { productId: id });

      return Response.json({
        ok: true,
        savedAsDraft: true,
        productId: id,
        analyzedProduct: analyzed,
      });
    }

    if (body.action === 'generate_seo') {
      if (!isAgentToolAuthorized(agentAConfig.permissions, 'content_editing')) {
        return Response.json(
          { error: 'Agent A permission "content_editing" is disabled.' },
          { status: 403 }
        );
      }
      const topic = (body.topic || '').trim();
      if (!topic) {
        return Response.json({ error: 'Topic or product name is required.' }, { status: 400 });
      }
      let resp;
      try {
        resp = await withPromiseTimeout(
          ai.models.generateContent({
            model: primaryModel,
            contents: `Generate luxury boutique e-commerce product copy and SEO metadata for Fuglu Collection (Bangladesh luxury fashion: Unstitched Dress / Three-Piece, Footwear, Cosmetics). Category: ${body.categoryName || 'Boutique'}. Topic: "${topic}".`,
            config: {
              systemInstruction: 'You are Agent A, the Luxury Editorial Merchandiser for Fuglu Collection. Return concise, authentic Bengali (Bangla script) and English copy without hype or fake discounts.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  titleBn: { type: Type.STRING },
                  titleEn: { type: Type.STRING },
                  subtitleBn: { type: Type.STRING },
                  subtitleEn: { type: Type.STRING },
                  descriptionBn: { type: Type.STRING },
                  descriptionEn: { type: Type.STRING },
                  seoTitle: { type: Type.STRING },
                  seoDescription: { type: Type.STRING },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  'titleBn',
                  'titleEn',
                  'subtitleBn',
                  'subtitleEn',
                  'descriptionBn',
                  'descriptionEn',
                  'seoTitle',
                  'seoDescription',
                  'tags',
                ],
              },
            },
          }),
          20000,
          'Gemini Agent A SEO'
        );
      } catch (err) {
        if (isFallbackEligibleError(err)) {
          resp = await withPromiseTimeout(
            ai.models.generateContent({
              model: primaryModel !== PRIMARY_MODEL ? PRIMARY_MODEL : FALLBACK_MODEL,
              contents: `Generate luxury boutique e-commerce product copy and SEO metadata for Fuglu Collection (Bangladesh luxury fashion: Unstitched Dress / Three-Piece, Footwear, Cosmetics). Category: ${body.categoryName || 'Boutique'}. Topic: "${topic}".`,
              config: {
                systemInstruction: 'You are Agent A, the Luxury Editorial Merchandiser for Fuglu Collection. Return concise, authentic Bengali (Bangla script) and English copy without hype or fake discounts.',
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    titleBn: { type: Type.STRING },
                    titleEn: { type: Type.STRING },
                    subtitleBn: { type: Type.STRING },
                    subtitleEn: { type: Type.STRING },
                    descriptionBn: { type: Type.STRING },
                    descriptionEn: { type: Type.STRING },
                    seoTitle: { type: Type.STRING },
                    seoDescription: { type: Type.STRING },
                    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'titleBn',
                    'titleEn',
                    'subtitleBn',
                    'subtitleEn',
                    'descriptionBn',
                    'descriptionEn',
                    'seoTitle',
                    'seoDescription',
                    'tags',
                  ],
                },
              },
            }),
            20000,
            'Gemini Agent A SEO fallback'
          );
        } else {
          throw err;
        }
      }
      const parsed = JSON.parse((resp.text || '{}').trim());
      return Response.json({ ok: true, model: primaryModel, seoPack: parsed });
    }

    const instruction = (body.instruction || '').trim();
    if (!instruction) {
      return Response.json({ error: 'Management instruction is required.' }, { status: 400 });
    }

    const [products, categories] = await Promise.all([
      supabaseRestSelect('products', 'select=*&limit=200', env, user.accessToken),
      supabaseRestSelect('categories', 'select=*&limit=100', env, user.accessToken),
    ]);

    const catalogContext = products.map((p) => ({
      id: p.id,
      titleEn: p.title_en ?? p.titleEn,
      titleBn: p.title_bn ?? p.titleBn,
      categoryId: p.category_id ?? p.categoryId,
      priceBDT: p.price_bdt ?? p.priceBDT,
      featured: p.featured,
      isActive: p.is_active ?? p.isActive,
      variants: Array.isArray(p.variants)
        ? (p.variants as Array<Record<string, unknown>>).map((v) => ({
            id: v.id,
            labelEn: v.labelEn,
            stock: v.stock,
          }))
        : [],
    }));

    const catContext = categories.map((c) => ({
      id: c.id,
      nameEn: c.name_en ?? c.nameEn,
      nameBn: c.name_bn ?? c.nameBn,
    }));

    let cmdResp;
    try {
      cmdResp = await withPromiseTimeout(
        ai.models.generateContent({
          model: primaryModel,
          contents: `Admin instruction: "${instruction}"\nCategories: ${JSON.stringify(catContext)}\nCurrent Products: ${JSON.stringify(catalogContext)}`,
          config: {
            systemInstruction: 'You are Agent A (Fuglu Collection Admin CMS Operator). Map the admin instruction strictly into one structured command. Never invent product IDs that do not exist when updating/deleting. Use BDT currency.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                commandType: {
                  type: Type.STRING,
                  description: 'One of: create_product, update_price, update_stock, toggle_featured, update_seo, delete_product, answer_only',
                },
                summary: { type: Type.STRING },
                targetProductId: { type: Type.STRING },
                targetVariantId: { type: Type.STRING },
                categoryId: { type: Type.STRING },
                titleBn: { type: Type.STRING },
                titleEn: { type: Type.STRING },
                subtitleBn: { type: Type.STRING },
                subtitleEn: { type: Type.STRING },
                descriptionBn: { type: Type.STRING },
                descriptionEn: { type: Type.STRING },
                seoTitle: { type: Type.STRING },
                seoDescription: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                priceBDT: { type: Type.NUMBER },
                stock: { type: Type.INTEGER },
                featured: { type: Type.BOOLEAN },
              },
              required: ['commandType', 'summary'],
            },
          },
        }),
        20000,
        'Gemini Agent A command'
      );
    } catch (err) {
      if (isFallbackEligibleError(err)) {
        cmdResp = await withPromiseTimeout(
          ai.models.generateContent({
            model: primaryModel !== PRIMARY_MODEL ? PRIMARY_MODEL : FALLBACK_MODEL,
            contents: `Admin instruction: "${instruction}"\nCategories: ${JSON.stringify(catContext)}\nCurrent Products: ${JSON.stringify(catalogContext)}`,
            config: {
              systemInstruction: 'You are Agent A (Fuglu Collection Admin CMS Operator). Map the admin instruction strictly into one structured command. Never invent product IDs that do not exist when updating/deleting. Use BDT currency.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  commandType: {
                    type: Type.STRING,
                    description: 'One of: create_product, update_price, update_stock, toggle_featured, update_seo, delete_product, answer_only',
                  },
                  summary: { type: Type.STRING },
                  targetProductId: { type: Type.STRING },
                  targetVariantId: { type: Type.STRING },
                  categoryId: { type: Type.STRING },
                  titleBn: { type: Type.STRING },
                  titleEn: { type: Type.STRING },
                  subtitleBn: { type: Type.STRING },
                  subtitleEn: { type: Type.STRING },
                  descriptionBn: { type: Type.STRING },
                  descriptionEn: { type: Type.STRING },
                  seoTitle: { type: Type.STRING },
                  seoDescription: { type: Type.STRING },
                  tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  priceBDT: { type: Type.NUMBER },
                  stock: { type: Type.INTEGER },
                  featured: { type: Type.BOOLEAN },
                },
                required: ['commandType', 'summary'],
              },
            },
          }),
          20000,
          'Gemini Agent A command fallback'
        );
      } else {
        throw err;
      }
    }

    const plan = JSON.parse((cmdResp.text || '{}').trim()) as {
      commandType: string;
      summary: string;
      targetProductId?: string;
      targetVariantId?: string;
      categoryId?: string;
      titleBn?: string;
      titleEn?: string;
      subtitleBn?: string;
      subtitleEn?: string;
      descriptionBn?: string;
      descriptionEn?: string;
      seoTitle?: string;
      seoDescription?: string;
      tags?: string[];
      priceBDT?: number;
      stock?: number;
      featured?: boolean;
    };

    const requiredPermission = COMMAND_PERMISSION_MAP[plan.commandType] || 'read_only';
    if (!isAgentToolAuthorized(agentAConfig.permissions, requiredPermission)) {
      return Response.json(
        { error: `Agent A is not permitted to run "${plan.commandType}" (missing "${requiredPermission}").` },
        { status: 403 }
      );
    }

    if (
      HIGH_RISK_AGENT_TOOLS.has(plan.commandType) &&
      agentAConfig.requireApprovalForHighRisk &&
      !body.confirmHighRisk
    ) {
      return Response.json({
        ok: true,
        executed: false,
        requiresApproval: true,
        commandType: plan.commandType,
        pendingPlan: plan,
        message: `Approval required before running high-risk command "${plan.commandType}": ${plan.summary}`,
      });
    }

    if (plan.commandType === 'create_product' && plan.titleEn && plan.priceBDT) {
      const id = `prod-ag-${Date.now().toString(36)}`;
      const catId =
        categories.find((c) => c.id === plan.categoryId)?.id ||
        categories[0]?.id ||
        'cat-unstitched';
      const variantId = `v-${Date.now().toString(36)}`;
      const initialStock = Math.max(0, Math.floor(Number(plan.stock ?? 10)));
      const slug = plan.titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const skuSuffix = Date.now().toString().slice(-4);

      const prodRes = await supabaseRestUpsert({
        table: 'products',
        row: {
          id,
          category_id: String(catId),
          slug: slug || id,
          title_bn: (plan.titleBn || plan.titleEn).slice(0, 200),
          title_en: plan.titleEn.slice(0, 200),
          subtitle_bn: (plan.subtitleBn || '').slice(0, 300),
          subtitle_en: (plan.subtitleEn || '').slice(0, 300),
          description_bn: (plan.descriptionBn || '').slice(0, 3000),
          description_en: (plan.descriptionEn || '').slice(0, 3000),
          seo_title: (plan.seoTitle || plan.titleEn).slice(0, 180),
          seo_description: (plan.seoDescription || '').slice(0, 360),
          tags: Array.isArray(plan.tags) ? plan.tags.slice(0, 20) : [],
          sku: `FC-AG-${skuSuffix}`,
          price_bdt: Math.max(1, Number(plan.priceBDT)),
          compare_at_price_bdt: null,
          images: ['/src/assets/images/fuglu_dress_emerald_1796247328962.jpg'],
          promo_video_url: null,
          variants: [
            {
              id: variantId,
              labelBn: 'স্ট্যান্ডার্ড',
              labelEn: 'Standard',
              sku: `FC-AG-${skuSuffix}-STD`,
              stock: initialStock,
            },
          ],
          featured: plan.featured !== false,
          is_active: true,
        },
        env,
        userAccessToken: user.accessToken,
      });
      if (!prodRes.ok) {
        return Response.json({ error: prodRes.error || 'Failed to create product.' }, { status: 400 });
      }

      await supabaseRestUpsert({
        table: 'product_stock',
        row: {
          id: `${id}_${variantId}`,
          product_id: id,
          variant_id: variantId,
          stock: initialStock,
        },
        env,
        userAccessToken: user.accessToken,
      });

      await purgeStorefrontCaches(ctx);
      return Response.json({
        ok: true,
        executed: true,
        commandType: plan.commandType,
        message: plan.summary,
        affectedProductId: id,
      });
    }

    if (
      (plan.commandType === 'update_price' ||
        plan.commandType === 'toggle_featured' ||
        plan.commandType === 'update_seo' ||
        plan.commandType === 'update_stock') &&
      plan.targetProductId
    ) {
      const existing = await supabaseRestGetOne(
        'products',
        `id=eq.${encodeURIComponent(plan.targetProductId)}`,
        env,
        user.accessToken
      );
      if (!existing) {
        return Response.json({
          ok: true,
          executed: false,
          message: `Product ${plan.targetProductId} was not found.`,
        });
      }

      if (plan.commandType === 'update_price' && typeof plan.priceBDT === 'number' && plan.priceBDT > 0) {
        await supabaseRestUpdate({
          table: 'products',
          filterQuery: `id=eq.${encodeURIComponent(plan.targetProductId)}`,
          patch: { price_bdt: Math.round(plan.priceBDT), updated_at: new Date().toISOString() },
          env,
          userAccessToken: user.accessToken,
        });
      } else if (plan.commandType === 'toggle_featured') {
        await supabaseRestUpdate({
          table: 'products',
          filterQuery: `id=eq.${encodeURIComponent(plan.targetProductId)}`,
          patch: { featured: Boolean(plan.featured), updated_at: new Date().toISOString() },
          env,
          userAccessToken: user.accessToken,
        });
      } else if (plan.commandType === 'update_seo') {
        await supabaseRestUpdate({
          table: 'products',
          filterQuery: `id=eq.${encodeURIComponent(plan.targetProductId)}`,
          patch: {
            seo_title: (plan.seoTitle || String(existing.seo_title || '')).slice(0, 180),
            seo_description: (plan.seoDescription || String(existing.seo_description || '')).slice(0, 360),
            tags: Array.isArray(plan.tags) ? plan.tags.slice(0, 20) : (existing.tags as string[]) || [],
            updated_at: new Date().toISOString(),
          },
          env,
          userAccessToken: user.accessToken,
        });
      } else if (plan.commandType === 'update_stock' && typeof plan.stock === 'number') {
        const variants = Array.isArray(existing.variants) ? (existing.variants as Array<Record<string, unknown>>) : [];
        const targetVar = variants.find((v) => v.id === plan.targetVariantId) || variants[0];
        if (targetVar?.id) {
          const nextStock = Math.max(0, Math.floor(plan.stock));
          const updatedVariants = variants.map((v) => (v.id === targetVar.id ? { ...v, stock: nextStock } : v));
          await supabaseRestUpdate({
            table: 'products',
            filterQuery: `id=eq.${encodeURIComponent(plan.targetProductId)}`,
            patch: { variants: updatedVariants, updated_at: new Date().toISOString() },
            env,
            userAccessToken: user.accessToken,
          });
          await supabaseRestUpsert({
            table: 'product_stock',
            row: {
              id: `${plan.targetProductId}_${String(targetVar.id)}`,
              product_id: plan.targetProductId,
              variant_id: String(targetVar.id),
              stock: nextStock,
              updated_at: new Date().toISOString(),
            },
            env,
            userAccessToken: user.accessToken,
          });
        }
      }

      await purgeStorefrontCaches(ctx);
      return Response.json({
        ok: true,
        executed: true,
        commandType: plan.commandType,
        message: plan.summary,
        affectedProductId: plan.targetProductId,
      });
    }

    if (plan.commandType === 'delete_product' && plan.targetProductId) {
      await supabaseRestDelete({
        table: 'product_stock',
        filterQuery: `product_id=eq.${encodeURIComponent(plan.targetProductId)}`,
        env,
        userAccessToken: user.accessToken,
      });
      await supabaseRestDelete({
        table: 'products',
        filterQuery: `id=eq.${encodeURIComponent(plan.targetProductId)}`,
        env,
        userAccessToken: user.accessToken,
      });

      await purgeStorefrontCaches(ctx);
      return Response.json({
        ok: true,
        executed: true,
        commandType: plan.commandType,
        message: plan.summary,
        affectedProductId: plan.targetProductId,
      });
    }

    return Response.json({
      ok: true,
      executed: false,
      commandType: 'answer_only',
      message: plan.summary,
    });
  } catch (error) {
    if (isMockFallbackAllowed(env, reqHost)) {
      return Response.json(buildMockAgentAResponse(body));
    }
    const message = error instanceof Error ? error.message : 'Agent A execution failed.';
    logWorkerEvent('error', 'agent_a_failed', { error: message });
    return Response.json({ error: message }, { status: 502 });
  }
}
