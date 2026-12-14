import type { WorkerEnv } from '../supabaseAuth';
import type { GatewayHealthStatus, GatewayInitResponse } from './types';

export function getRocketConfigStatus(_env: WorkerEnv): GatewayHealthStatus {
  return {
    configured: false,
    sandbox: true,
    supported: false,
    reason:
      'DBBL Rocket does not publish open REST checkout credentials without direct bank merchant onboarding. Manual TrxID verification remains active.',
  };
}

export async function initiateRocketSession(): Promise<GatewayInitResponse> {
  return {
    ok: false,
    gateway: 'rocket',
    status: 503,
    configured: false,
    error:
      'Direct DBBL Rocket Merchant API requires direct bank merchant onboarding and credentials. Switch Rocket to Manual TrxID mode in Payment Settings.',
  };
}

export async function handleRocketCallback(): Promise<Response> {
  return Response.json(
    {
      ok: false,
      error:
        'Direct DBBL Rocket Merchant API callback is disabled until official DBBL merchant onboarding credentials are provisioned.',
    },
    { status: 503 }
  );
}
