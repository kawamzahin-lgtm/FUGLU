// Shared Preview vs Production mock access policy helpers.
// Used by both the React SPA (import.meta.env + window.location.hostname)
// and Cloudflare Workers (env + request URL hostname).

const ALWAYS_REJECTED_PRODUCTION_HOSTNAMES = new Set([
  'fuglucollection.com',
  'www.fuglucollection.com',
  'api.fuglucollection.com',
  'admin.fuglucollection.com',
  'prod.fuglucollection.com',
  'live.fuglucollection.com',
]);

export function normalizeHostname(rawHost?: string | null): string {
  if (!rawHost) return '';
  let host = rawHost.trim().toLowerCase();
  // Strip scheme if accidentally passed
  if (host.includes('://')) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return '';
    }
  }
  // Handle IPv6 brackets cleanly, strip :port otherwise
  if (host.startsWith('[')) {
    const endBracket = host.indexOf(']');
    if (endBracket !== -1) {
      return host.slice(0, endBracket + 1);
    }
  }
  const colonIdx = host.indexOf(':');
  if (colonIdx !== -1) {
    host = host.slice(0, colonIdx);
  }
  return host.replace(/\.+$/, '');
}

export function isProductionHostname(rawHost?: string | null): boolean {
  const host = normalizeHostname(rawHost);
  if (!host) return false;
  return ALWAYS_REJECTED_PRODUCTION_HOSTNAMES.has(host);
}

export function parseApprovedPreviewHosts(rawList?: string | null): string[] {
  if (!rawList) return [];
  return rawList
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry !== '*' && !entry.includes('*'))
    .map((entry) => normalizeHostname(entry))
    .filter((host) => host.length > 0 && !isProductionHostname(host));
}

export function isApprovedPreviewHostname(
  rawHost?: string | null,
  extraApprovedHosts?: string | null
): boolean {
  const host = normalizeHostname(rawHost);
  if (!host) return false;

  // Production hostnames are ALWAYS rejected regardless of any configuration flag
  if (isProductionHostname(host)) {
    return false;
  }

  // Standard local development hosts
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
    return true;
  }

  // Cloudflare Pages & Workers preview subdomains (*.pages.dev / *.workers.dev)
  if (
    (host.endsWith('.pages.dev') && host.length > '.pages.dev'.length) ||
    (host.endsWith('.workers.dev') && host.length > '.workers.dev'.length)
  ) {
    return true;
  }

  // AI Studio dev/preview runtime hosts (strictly *.run.app with ais-dev- or ais-pre- prefix)
  if (
    host.endsWith('.run.app') &&
    (host.startsWith('ais-dev-') || host.startsWith('ais-pre-'))
  ) {
    return true;
  }

  // Explicitly configured non-production preview hosts (e.g. staging.fuglucollection.com)
  const customApproved = parseApprovedPreviewHosts(extraApprovedHosts);
  return customApproved.includes(host);
}

export interface FrontendMockAccessInput {
  isDev: boolean;
  isProdBuild: boolean;
  environment?: string;
  enableMockFallback?: string;
  hostname?: string;
  approvedPreviewHosts?: string;
}

export function isAiStudioPreviewHostname(rawHost?: string | null): boolean {
  const host = normalizeHostname(rawHost);
  if (!host || isProductionHostname(host)) return false;
  return (
    host.endsWith('.run.app') &&
    (host.startsWith('ais-dev-') || host.startsWith('ais-pre-'))
  );
}

/**
 * Determines whether the frontend may enable Demo/Guest Mode.
 * - Production builds (`VITE_ENVIRONMENT=production`) and production hostnames
 *   are unconditionally rejected regardless of all other flags.
 * - Explicit opt-out (`VITE_ENABLE_MOCK_FALLBACK=false`) is always respected.
 * - AI Studio shared/preview links (`ais-pre-*.run.app`, `ais-dev-*.run.app`)
 *   retain Demo/Guest Mode unless disabled by production or explicit opt-out.
 * - Cloudflare Workers (`*.workers.dev`), Pages (`*.pages.dev`), and custom
 *   preview hosts require explicit `VITE_ENVIRONMENT=preview|staging|development`
 *   and `VITE_ENABLE_MOCK_FALLBACK=true` in built bundles (fail closed by default).
 */
export function evaluateFrontendMockAccess(input: FrontendMockAccessInput): boolean {
  const envName = (input.environment || '').trim().toLowerCase();
  const mockFlag = (input.enableMockFallback || '').trim().toLowerCase();

  // Hard stop: production environment can NEVER use mock mode
  if (envName === 'production') {
    return false;
  }

  // Hard stop: production hostnames can NEVER use mock mode
  if (isProductionHostname(input.hostname)) {
    return false;
  }

  // Explicit opt-out always respected
  if (mockFlag === 'false') {
    return false;
  }

  // Local Vite dev server mode (not a built bundle)
  if (input.isDev && !input.isProdBuild) {
    if (!input.hostname) return true;
    return isApprovedPreviewHostname(input.hostname, input.approvedPreviewHosts);
  }

  // Built Vite bundle on AI Studio preview/shared link
  if (isAiStudioPreviewHostname(input.hostname)) {
    const isAllowedAiEnv =
      envName === '' || envName === 'preview' || envName === 'staging' || envName === 'development';
    if (!isAllowedAiEnv) return false;
    return mockFlag === '' || mockFlag === 'true';
  }

  // Built Vite bundle on Cloudflare (*.workers.dev / *.pages.dev) or custom preview host
  // MUST have explicit non-production environment AND explicit VITE_ENABLE_MOCK_FALLBACK=true
  const isExplicitPreviewEnv =
    envName === 'preview' || envName === 'staging' || envName === 'development';
  if (!isExplicitPreviewEnv || mockFlag !== 'true') {
    return false;
  }

  return isApprovedPreviewHostname(input.hostname, input.approvedPreviewHosts);
}
