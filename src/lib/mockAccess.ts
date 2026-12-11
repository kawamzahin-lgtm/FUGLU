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

  // Cloudflare Pages Preview subdomains (e.g. <branch>.<project>.pages.dev)
  if (host.endsWith('.pages.dev') && host.length > '.pages.dev'.length) {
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

/**
 * Determines whether the frontend may enable Demo/Mock mode.
 * - Production builds (`VITE_ENVIRONMENT=production`) and production hostnames
 *   are unconditionally rejected regardless of all other flags.
 * - Vite production builds (`isProdBuild === true`, e.g. Cloudflare Pages Preview)
 *   require BOTH explicit non-production `environment` (`preview` | `staging` | `development`),
 *   `enableMockFallback === 'true'`, AND an approved Preview hostname.
 * - Local Vite dev server (`isDev && !isProdBuild`) allows local/AI Studio dev hosts
 *   unless explicitly disabled via `enableMockFallback === 'false'` or `environment === 'production'`.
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

  // Built Vite bundle (e.g., Cloudflare Pages Preview OR Production `vite build`):
  // Never rely on `import.meta.env.PROD` alone. Require explicit Preview config + approved host.
  const isExplicitNonProdEnv =
    envName === 'preview' || envName === 'staging' || envName === 'development';
  if (!isExplicitNonProdEnv) {
    return false;
  }
  if (mockFlag !== 'true') {
    return false;
  }

  return isApprovedPreviewHostname(input.hostname, input.approvedPreviewHosts);
}
