import { SUPABASE_MEDIA_BUCKET, isSupabaseConfigured, supabase } from './supabaseClient';
import { isLocalMockModeEnabled } from './supabaseService';
// TODO: REMOVE BEFORE PRODUCTION
import { getMockSessionRole } from './mockStore';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

const MAX_BYTES = 5 * 1024 * 1024;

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
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error('Only PNG, JPEG, WebP, or SVG images are supported.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('Image file must be smaller than 5 MB.');
  }

  const useMock =
    isLocalMockModeEnabled() &&
    (getMockSessionRole() !== 'none' || !isSupabaseConfigured() || !supabase);

  if (useMock) {
    return readFileAsDataUrl(file);
  }

  if (!supabase) {
    throw new Error('Supabase Storage is not configured.');
  }

  const safeBase = file.name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .slice(0, 60);
  const objectPath = `${folder}/${Date.now()}-${safeBase || 'media'}`;

  const { error: uploadError } = await supabase.storage
    .from(SUPABASE_MEDIA_BUCKET)
    .upload(objectPath, file, {
      contentType: file.type,
      cacheControl: '31536000',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message || 'Media upload to Supabase Storage failed.');
  }

  const { data } = supabase.storage.from(SUPABASE_MEDIA_BUCKET).getPublicUrl(objectPath);
  if (!data?.publicUrl) {
    throw new Error('Supabase Storage did not return a public URL.');
  }
  return data.publicUrl;
}
