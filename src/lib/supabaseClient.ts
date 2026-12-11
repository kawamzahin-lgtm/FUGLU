import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
// TODO: REMOVE BEFORE PRODUCTION
import type { MockAuthUser } from './mockStore';

export const SUPABASE_MEDIA_BUCKET = 'fuglu-media';

const rawUrl = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) ||
  ''
).trim();
const rawAnonKey = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) ||
  ''
).trim();

export function isSupabaseConfigured(): boolean {
  return Boolean(
    rawUrl &&
      rawAnonKey &&
      /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(rawUrl) &&
      !rawUrl.includes('your-project')
  );
}

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface NormalizedAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isMock?: false;
  getIdToken: () => Promise<string>;
}

export type AppAuthUser = NormalizedAuthUser | MockAuthUser;

export function toAppAuthUser(user: User, accessToken?: string): NormalizedAuthUser {
  const metadata = (user.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const displayName =
    (typeof metadata.full_name === 'string' && metadata.full_name) ||
    (typeof metadata.name === 'string' && metadata.name) ||
    user.email?.split('@')[0] ||
    null;
  const photoURL =
    (typeof metadata.avatar_url === 'string' && metadata.avatar_url) ||
    (typeof metadata.picture === 'string' && metadata.picture) ||
    null;

  const isGoogleOAuth = appMeta.provider === 'google';
  const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at || isGoogleOAuth);

  return {
    uid: user.id,
    email: user.email ?? null,
    displayName,
    photoURL,
    emailVerified,
    isMock: false,
    getIdToken: async () => {
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) return data.session.access_token;
      }
      return accessToken || '';
    },
  };
}

export async function signInWithSupabaseGoogle(redirectPath: string): Promise<void> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see setup-instructions/01-supabase-configuration.txt) or use Test Mode below.'
    );
  }
  const cleanPath = redirectPath.startsWith('/') ? redirectPath : `/${redirectPath}`;
  const redirectTo = `${window.location.origin}${cleanPath}`;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw new Error(error.message || 'Google sign-in via Supabase failed.');
  }
}

export async function signInWithSupabaseEmailPassword(
  email: string,
  password: string
): Promise<NormalizedAuthUser> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Use Test Mode sign-in or add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.user) {
    throw new Error(error?.message || 'Email sign-in failed.');
  }
  return toAppAuthUser(data.user, data.session?.access_token);
}

export async function signUpWithSupabaseEmailPassword(
  email: string,
  password: string,
  fullName: string
): Promise<{ user: NormalizedAuthUser | null; needsEmailConfirmation: boolean }> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Use Test Mode sign-in or add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    );
  }
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: {
        full_name: fullName.trim().slice(0, 120),
      },
    },
  });
  if (error) {
    throw new Error(error.message || 'Account registration failed.');
  }
  if (!data.user) {
    return { user: null, needsEmailConfirmation: true };
  }
  return {
    user: toAppAuthUser(data.user, data.session?.access_token),
    needsEmailConfirmation: !data.session,
  };
}

export async function sendSupabasePasswordReset(
  email: string,
  redirectPath = '/account'
): Promise<void> {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Password recovery requires live Supabase Auth.'
    );
  }
  const cleanEmail = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  const cleanPath = redirectPath.startsWith('/') ? redirectPath : `/${redirectPath}`;
  const redirectTo = `${window.location.origin}${cleanPath}`;
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo,
  });
  if (error) {
    throw new Error(error.message || 'Unable to send password recovery email.');
  }
}

export async function updateSupabasePassword(newPassword: string): Promise<void> {
  if (!supabase) {
    throw new Error('Supabase Auth is not configured.');
  }
  if (newPassword.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(error.message || 'Could not update password.');
  }
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut().catch(() => {});
}
