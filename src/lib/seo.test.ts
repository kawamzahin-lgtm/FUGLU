import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CATEGORIES, DEFAULT_CMS, DEFAULT_PRODUCTS, DEFAULT_PROMO_PAGES, DEFAULT_TRACKING } from './defaultSeed';
import {
  auditCatalogSeo,
  buildJsonLdGraphs,
  buildRobotsTxt,
  buildRouteSeo,
  buildXmlSitemap,
} from './seo';

test('buildRouteSeo generates canonical, product ogType, and noindex for private/404 routes', () => {
  const prod = DEFAULT_PRODUCTS[0];
  const productSeo = buildRouteSeo({
    route: 'product',
    lang: 'en',
    origin: 'https://shop.fuglu.example',
    pathname: `/product/${prod.slug}`,
    cms: DEFAULT_CMS,
    activeProduct: prod,
  });
  assert.equal(productSeo.robots, 'index, follow');
  assert.equal(productSeo.ogType, 'product');
  assert.equal(productSeo.canonicalUrl, `https://shop.fuglu.example/product/${prod.slug}`);
  assert.ok(productSeo.title.includes('FUGLU COLLECTION'));
  assert.equal(
    productSeo.title.match(/FUGLU COLLECTION/gi)?.length,
    1,
    'brand suffix should not be duplicated when seoTitle already includes it'
  );

  const localSitemap = buildXmlSitemap({
    origin: 'http://localhost:3000',
    products: DEFAULT_PRODUCTS.slice(0, 1),
    promoPages: [],
  });
  assert.ok(localSitemap.includes('<urlset'));
  assert.ok(localSitemap.includes('http://localhost:3000/product/'));

  const unsafeSitemap = buildXmlSitemap({
    origin: 'http://169.254.169.254',
    products: DEFAULT_PRODUCTS.slice(0, 1),
    promoPages: [],
  });
  assert.equal(unsafeSitemap, '');

  const notFoundSeo = buildRouteSeo({
    route: 'not_found',
    lang: 'en',
    origin: 'https://shop.fuglu.example',
    pathname: '/missing-page',
    cms: DEFAULT_CMS,
  });
  assert.equal(notFoundSeo.robots, 'noindex, nofollow');

  const adminSeo = buildRouteSeo({
    route: 'admin',
    lang: 'en',
    origin: 'https://shop.fuglu.example',
    pathname: '/admin',
    cms: DEFAULT_CMS,
  });
  assert.equal(adminSeo.robots, 'noindex, nofollow');
});

test('buildJsonLdGraphs emits Organization, WebSite, Product, BreadcrumbList, and FAQPage schemas', () => {
  const prod = DEFAULT_PRODUCTS[0];
  const productGraphs = buildJsonLdGraphs({
    origin: 'https://shop.fuglu.example',
    cms: DEFAULT_CMS,
    categories: DEFAULT_CATEGORIES,
    activeProduct: prod,
    route: 'product',
  });
  const types = productGraphs.map((g) => g['@type']);
  assert.ok(types.includes('Organization'));
  assert.ok(types.includes('WebSite'));
  assert.ok(types.includes('Product'));
  assert.ok(types.includes('BreadcrumbList'));

  const org = productGraphs.find((g) => g['@type'] === 'Organization') as Record<string, unknown>;
  assert.equal(org.name, 'FUGLU COLLECTION');
  assert.equal(org.url, 'https://shop.fuglu.example');

  const faqGraphs = buildJsonLdGraphs({
    origin: 'https://shop.fuglu.example',
    cms: DEFAULT_CMS,
    categories: DEFAULT_CATEGORIES,
    route: 'faq',
  });
  assert.ok(faqGraphs.some((g) => g['@type'] === 'FAQPage'));
});

test('buildRobotsTxt and buildXmlSitemap include active catalog and omit admin/private routes', () => {
  const robots = buildRobotsTxt('https://shop.fuglu.example');
  assert.ok(robots.includes('Disallow: /admin'));
  assert.ok(robots.includes('Disallow: /api/'));
  assert.ok(robots.includes('Sitemap: https://shop.fuglu.example/sitemap.xml'));

  const xml = buildXmlSitemap({
    origin: 'https://shop.fuglu.example',
    products: [
      ...DEFAULT_PRODUCTS,
      { slug: 'hidden-draft', isActive: false },
    ],
    promoPages: DEFAULT_PROMO_PAGES,
  });
  assert.ok(xml.includes('https://shop.fuglu.example/shop'));
  assert.ok(xml.includes(`https://shop.fuglu.example/product/${encodeURIComponent(DEFAULT_PRODUCTS[0].slug)}`));
  assert.ok(!xml.includes('hidden-draft'));
  assert.ok(!xml.includes('/admin'));
});

test('auditCatalogSeo flags missing product SEO metadata and computes readiness score', () => {
  const cleanResult = auditCatalogSeo({
    products: [
      {
        ...DEFAULT_PRODUCTS[0],
        seoTitle: 'Emerald Velvet Three Piece',
        seoDescription: 'Luxury emerald velvet festive ensemble from FUGLU COLLECTION Bangladesh.',
        descriptionEn: 'Hand-crafted three-piece festive ensemble with gold embroidery.',
        tags: ['three-piece', 'emerald'],
      },
    ],
    categories: DEFAULT_CATEGORIES,
    cms: DEFAULT_CMS,
    tracking: DEFAULT_TRACKING,
  });
  assert.equal(cleanResult.scorePercent, 100);
  assert.equal(cleanResult.productIssues.length, 0);

  const gapResult = auditCatalogSeo({
    products: [
      {
        ...DEFAULT_PRODUCTS[0],
        seoTitle: '',
        seoDescription: '',
        descriptionEn: 'Too short',
        tags: [],
      },
    ],
    categories: DEFAULT_CATEGORIES,
    cms: DEFAULT_CMS,
    tracking: DEFAULT_TRACKING,
  });
  assert.equal(gapResult.scorePercent, 0);
  assert.equal(gapResult.missingSeoTitleCount, 1);
  assert.equal(gapResult.missingSeoDescriptionCount, 1);
  assert.equal(gapResult.shortDescriptionCount, 1);
  assert.equal(gapResult.missingTagsCount, 1);
});

test('buildRouteSeo, buildJsonLdGraphs, and buildXmlSitemap support /category/:slug and /returns routes', () => {
  const topCat = DEFAULT_CATEGORIES.find((c) => c.slug === 'three-piece-collection')!;
  const catSeo = buildRouteSeo({
    route: 'category',
    lang: 'en',
    origin: 'https://shop.fuglu.example',
    pathname: `/category/${topCat.slug}`,
    cms: DEFAULT_CMS,
    activeCategory: topCat,
  });
  assert.equal(catSeo.robots, 'index, follow');
  assert.ok(catSeo.title.includes('Three Piece Collection'));
  assert.equal(catSeo.canonicalUrl, `https://shop.fuglu.example/category/${topCat.slug}`);

  const catGraphs = buildJsonLdGraphs({
    origin: 'https://shop.fuglu.example',
    cms: DEFAULT_CMS,
    categories: DEFAULT_CATEGORIES,
    activeCategory: topCat,
    route: 'category',
  });
  assert.ok(catGraphs.some((g) => g['@type'] === 'CollectionPage'));
  assert.ok(catGraphs.some((g) => g['@type'] === 'BreadcrumbList'));

  const returnsSeo = buildRouteSeo({
    route: 'returns',
    lang: 'en',
    origin: 'https://shop.fuglu.example',
    pathname: '/returns',
    cms: DEFAULT_CMS,
  });
  assert.equal(returnsSeo.robots, 'index, follow');
  assert.ok(returnsSeo.title.toLowerCase().includes('return'));

  const sitemapWithCategories = buildXmlSitemap({
    origin: 'https://shop.fuglu.example',
    categories: DEFAULT_CATEGORIES,
    products: DEFAULT_PRODUCTS.slice(0, 1),
    promoPages: [],
  });
  assert.ok(
    sitemapWithCategories.includes(`https://shop.fuglu.example/category/${encodeURIComponent(topCat.slug)}`)
  );
});

