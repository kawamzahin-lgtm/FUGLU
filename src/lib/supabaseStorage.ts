import { isSupabaseConfigured, supabase } from './supabaseClient';
import { isLocalMockModeEnabled } from './supabaseService';
// TODO: REMOVE BEFORE PRODUCTION
import { getMockSessionRole } from './mockStore';

export const ALLOWED_RASTER_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

export const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm']);
export const MAX_VIDEO_UPLOAD_BYTES = 15 * 1024 * 1024;

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

export function validateVideoUploadFile(file: {
  type: string;
  size: number;
  name?: string;
}): { ok: boolean; error?: string; extension?: string } {
  const mime = (file.type || '').trim().toLowerCase();
  const extFromName = (file.name || '').toLowerCase().endsWith('.webm')
    ? 'webm'
    : (file.name || '').toLowerCase().endsWith('.mp4')
      ? 'mp4'
      : '';
  if (!ALLOWED_VIDEO_TYPES.has(mime) && !extFromName) {
    return {
      ok: false,
      error: 'Only MP4 or WebM product videos are supported.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Selected video file is empty.' };
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    return { ok: false, error: 'Video file must be 15 MB or smaller.' };
  }
  return { ok: true, extension: EXT_BY_MIME[mime] || extFromName || 'mp4' };
}

export function validateMediaUploadFile(file: {
  type: string;
  size: number;
  name?: string;
}): { ok: boolean; error?: string; extension?: string } {
  const mime = (file.type || '').trim().toLowerCase();
  if (mime === 'image/svg+xml' || (file.name || '').toLowerCase().endsWith('.svg')) {
    return {
      ok: false,
      error: 'SVG uploads are disabled for security. Please upload PNG, JPEG, or WebP.',
    };
  }
  if (!ALLOWED_RASTER_IMAGE_TYPES.has(mime)) {
    return {
      ok: false,
      error: 'Only PNG, JPEG, or WebP images are supported.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return { ok: false, error: 'Image file must be smaller than 5 MB.' };
  }
  return { ok: true, extension: EXT_BY_MIME[mime] || 'webp' };
}

export function sanitizeStorageFilename(name: string, extension = 'webp'): string {
  const stripped = (name || 'media')
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${Date.now()}-${rand}-${stripped || 'media'}.${extension}`;
}

// TODO: REMOVE BEFORE PRODUCTION
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read local image file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadMediaToStorage(
  file: File,
  folder: 'products' | 'categories' | 'site' | 'promos' = 'products'
): Promise<string> {
  const validation = validateMediaUploadFile(file);
  if (!validation.ok) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const useMock =
    isLocalMockModeEnabled() &&
    (getMockSessionRole() !== 'none' || !isSupabaseConfigured() || !supabase);

  if (useMock) {
    return readFileAsDataUrl(file);
  }

  if (!supabase) {
    throw new Error('Authentication session is unavailable.');
  }

  const { data: sessionData } = await supabase.auth.getSession().catch(() => ({
    data: { session: null },
  }));
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Admin authentication token is required to upload media.');
  }

  const formData = new FormData();
  formData.append('file', file, sanitizeStorageFilename(file.name, validation.extension));
  formData.append('folder', folder);

  const res = await fetch('/api/admin/media/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    error?: string;
  };
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || 'Server media upload verification failed.');
  }
  return payload.url;
}

export async function uploadVideoToStorage(
  file: File,
  folder: 'products' | 'promos' = 'products'
): Promise<string> {
  const validation = validateVideoUploadFile(file);
  if (!validation.ok) {
    throw new Error(validation.error || 'Invalid video file.');
  }

  const useMock =
    isLocalMockModeEnabled() &&
    (getMockSessionRole() !== 'none' || !isSupabaseConfigured() || !supabase);

  if (useMock) {
    return readFileAsDataUrl(file);
  }

  if (!supabase) {
    throw new Error('Authentication session is unavailable.');
  }

  const { data: sessionData } = await supabase.auth.getSession().catch(() => ({
    data: { session: null },
  }));
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error('Admin authentication token is required to upload video.');
  }

  const formData = new FormData();
  formData.append('file', file, sanitizeStorageFilename(file.name, validation.extension));
  formData.append('folder', folder);
  formData.append('kind', 'video');

  const res = await fetch('/api/admin/media/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    error?: string;
  };
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || 'Server video upload verification failed.');
  }
  return payload.url;
}
