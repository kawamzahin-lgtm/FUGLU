import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateFrontendMockAccess,
  isApprovedPreviewHostname,
  isProductionHostname,
} from './mockAccess';

test('1. Local development allows mock mode on localhost/127.0.0.1/AI Studio dev hosts unless explicitly disabled', () => {
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: true,
      isProdBuild: false,
      hostname: 'localhost',
    }),
    true
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: true,
      isProdBuild: false,
      hostname: '127.0.0.1',
    }),
    true
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: true,
      isProdBuild: false,
      hostname: 'ais-dev-demo123.us-west1.run.app',
    }),
    true
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: true,
      isProdBuild: false,
      enableMockFallback: 'false',
      hostname: 'localhost',
    }),
    false
  );
});

test('2. AI Studio shared links work cleanly, while built Cloudflare domains fail closed without explicit preview flags', () => {
  // AI Studio Shared App URL (built bundle without explicit VITE_* env vars)
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      hostname: 'ais-pre-ynd54omlvmw6kitkb4mpks-1006258986193.asia-east1.run.app',
    }),
    true
  );

  // Built Cloudflare Workers domain (*.workers.dev) WITHOUT explicit preview env vars MUST fail closed
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      hostname: 'fuglu.demo-account.workers.dev',
    }),
    false
  );

  // Explicit Preview opt-in on *.workers.dev IS allowed when configured for staging/preview
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'fuglu-preview.demo-account.workers.dev',
    }),
    true
  );

  // Cloudflare Pages Preview domain (*.pages.dev) without explicit flags MUST fail closed
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      hostname: 'feat-checkout.fuglu-collection.pages.dev',
    }),
    false
  );

  // Cloudflare Pages Preview domain (*.pages.dev) with explicit preview flags
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'feat-checkout.fuglu-collection.pages.dev',
    }),
    true
  );

  // AI Studio Preview domain (ais-pre-*.run.app)
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'ais-pre-93bc82a0.us-central1.run.app',
    }),
    true
  );

  // Explicit custom preview hostname listed in VITE_APPROVED_PREVIEW_HOSTS
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'preview.fuglucollection.com',
      approvedPreviewHosts: 'preview.fuglucollection.com',
    }),
    true
  );
});

test('3. Preview with mock explicitly disabled rejects mock mode even on approved preview hosts', () => {
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'false',
      hostname: 'feat-checkout.fuglu-collection.pages.dev',
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      enableMockFallback: 'false',
      hostname: 'ais-pre-93bc82a0.us-central1.run.app',
    }),
    false
  );
});

test('4. Production environment rejects mock mode under EVERY possible mock flag variation', () => {
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'production',
      enableMockFallback: 'true',
      hostname: 'fuglucollection.com',
      approvedPreviewHosts: 'fuglucollection.com,localhost,*.pages.dev',
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: true,
      isProdBuild: false,
      environment: 'PRODUCTION',
      enableMockFallback: 'true',
      hostname: 'localhost',
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'production',
      enableMockFallback: 'true',
      hostname: 'abc.pages.dev',
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'production',
      enableMockFallback: 'true',
      hostname: 'fuglu-collection-worker.demo-account.workers.dev',
    }),
    false
  );
});

test('5. Production hostnames are ALWAYS rejected regardless of Preview configuration or allowlists', () => {
  for (const prodHost of [
    'fuglucollection.com',
    'www.fuglucollection.com',
    'api.fuglucollection.com',
    'admin.fuglucollection.com',
  ]) {
    assert.equal(isProductionHostname(prodHost), true);
    assert.equal(
      isApprovedPreviewHostname(prodHost, 'fuglucollection.com,www.fuglucollection.com,*'),
      false
    );
    assert.equal(
      evaluateFrontendMockAccess({
        isDev: false,
        isProdBuild: true,
        environment: 'preview',
        enableMockFallback: 'true',
        hostname: prodHost,
        approvedPreviewHosts: prodHost,
      }),
      false
    );
    assert.equal(
      evaluateFrontendMockAccess({
        isDev: true,
        isProdBuild: false,
        environment: 'development',
        enableMockFallback: 'true',
        hostname: prodHost,
        approvedPreviewHosts: prodHost,
      }),
      false
    );
  }
});

test('6. Unauthorized hostnames and wildcards are rejected even with Preview mock config enabled', () => {
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'untrusted-clone.example.com',
      approvedPreviewHosts: 'preview.fuglucollection.com,*',
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'pages.dev', // bare root pages.dev must not match *.pages.dev
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: 'workers.dev', // bare root workers.dev must not match *.workers.dev
    }),
    false
  );
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      enableMockFallback: 'true',
      hostname: '',
    }),
    false
  );
});
