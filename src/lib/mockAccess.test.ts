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

test('2. Approved Preview (Vite production build) enables mock mode ONLY with explicit preview config and approved host', () => {
  // Cloudflare Pages Preview domain (*.pages.dev)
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

test('3. Preview with mock disabled rejects mock mode even on approved preview hosts', () => {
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
  // Omitted VITE_ENABLE_MOCK_FALLBACK in built Preview fails closed
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      environment: 'preview',
      hostname: 'feat-checkout.fuglu-collection.pages.dev',
    }),
    false
  );
  // Omitted VITE_ENVIRONMENT in built bundle fails closed even if mock flag is true
  assert.equal(
    evaluateFrontendMockAccess({
      isDev: false,
      isProdBuild: true,
      enableMockFallback: 'true',
      hostname: 'feat-checkout.fuglu-collection.pages.dev',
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
      hostname: '',
    }),
    false
  );
});
