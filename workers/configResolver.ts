import { supabaseRestGetOne, type WorkerEnv } from './supabaseAuth';

export async function resolveWorkerEnvWithSupabase(env: WorkerEnv): Promise<WorkerEnv> {
  const resolved = { ...env };

  if (resolved.SUPABASE_URL && (resolved.SUPABASE_ANON_KEY || resolved.SUPABASE_SERVICE_ROLE_KEY)) {
    try {
      const [intRow, payRow] = await Promise.all([
        supabaseRestGetOne('site_settings', 'key=eq.admin_integrations', resolved).catch(() => null),
        supabaseRestGetOne('site_settings', 'key=eq.payment_config', resolved).catch(() => null),
      ]);

      const intVal = (intRow?.value as Record<string, unknown> | undefined) || {};
      const tracking = (intVal.tracking as Record<string, unknown> | undefined) || {};

      if (!resolved.META_PIXEL_ID && tracking.metaPixelId) {
        resolved.META_PIXEL_ID = String(tracking.metaPixelId);
      }
      if (!resolved.META_CAPI_ACCESS_TOKEN && tracking.metaCapiAccessToken) {
        resolved.META_CAPI_ACCESS_TOKEN = String(tracking.metaCapiAccessToken);
      }
      if (!resolved.META_TEST_EVENT_CODE && tracking.metaTestEventCode) {
        resolved.META_TEST_EVENT_CODE = String(tracking.metaTestEventCode);
      }

      const payVal = (payRow?.value as Record<string, unknown> | undefined) || {};
      if (!resolved.SSLCZ_STORE_ID && payVal.sslcStoreId) {
        resolved.SSLCZ_STORE_ID = String(payVal.sslcStoreId);
      }
      if (!resolved.SSLCZ_STORE_PASSWD && payVal.sslcStorePasswd) {
        resolved.SSLCZ_STORE_PASSWD = String(payVal.sslcStorePasswd);
      }
      if (!resolved.SSLCZ_SANDBOX && payVal.sslcSandbox !== undefined) {
        resolved.SSLCZ_SANDBOX = String(payVal.sslcSandbox);
      }

      if (!resolved.BKASH_APP_KEY && payVal.bkashAppKey) {
        resolved.BKASH_APP_KEY = String(payVal.bkashAppKey);
      }
      if (!resolved.BKASH_APP_SECRET && payVal.bkashAPPSecret || payVal.bkashAppSecret) {
        resolved.BKASH_APP_SECRET = String(payVal.bkashAppSecret || payVal.bkashAPPSecret);
      }
      if (!resolved.BKASH_USERNAME && payVal.bkashUsername) {
        resolved.BKASH_USERNAME = String(payVal.bkashUsername);
      }
      if (!resolved.BKASH_PASSWORD && payVal.bkashPassword) {
        resolved.BKASH_PASSWORD = String(payVal.bkashPassword);
      }
      if (!resolved.BKASH_SANDBOX && payVal.bkashSandbox !== undefined) {
        resolved.BKASH_SANDBOX = String(payVal.bkashSandbox);
      }

      if (!resolved.NAGAD_MERCHANT_ID && payVal.nagadMerchantId) {
        resolved.NAGAD_MERCHANT_ID = String(payVal.nagadMerchantId);
      }
      if (!resolved.NAGAD_MERCHANT_NUMBER && payVal.nagadMerchantNumber) {
        resolved.NAGAD_MERCHANT_NUMBER = String(payVal.nagadMerchantNumber);
      }
      if (!resolved.NAGAD_MERCHANT_PRIVATE_KEY && payVal.nagadPrivateKey) {
        resolved.NAGAD_MERCHANT_PRIVATE_KEY = String(payVal.nagadPrivateKey);
      }
      if (!resolved.NAGAD_PG_PUBLIC_KEY && payVal.nagadPgPublicKey) {
        resolved.NAGAD_PG_PUBLIC_KEY = String(payVal.nagadPgPublicKey);
      }
    } catch {
      // Fallback gracefully if database table site_settings is unseeded
    }
  }

  return resolved;
}
