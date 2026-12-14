import {
  supabaseRestUpsert,
  uploadBinaryToSupabaseStorage,
  type VerifiedSupabaseUser,
  type WorkerEnv,
} from './supabaseAuth';

export const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
export type AllowedImageFolder = 'products' | 'hero' | 'logo' | 'categories' | 'promos';

const ALLOWED_FOLDERS = new Set<AllowedImageFolder>([
  'products',
  'hero',
  'logo',
  'categories',
  'promos',
]);

export interface VerifiedImageFile {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/avif';
  ext: 'png' | 'jpg' | 'webp' | 'avif';
  width?: number;
  height?: number;
}

export interface VerifiedVideoFile {
  mimeType: 'video/mp4' | 'video/webm';
  ext: 'mp4' | 'webm';
}

export function detectImageSignatureAndDimensions(bytes: Uint8Array): VerifiedImageFile | null {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > MAX_MEDIA_BYTES) {
    return null;
  }

  // Reject executable/markup signatures (SVG, HTML, PHP, scripts)
  const headText = new TextDecoder().decode(bytes.subarray(0, Math.min(256, bytes.byteLength))).toLowerCase();
  if (
    headText.includes('<svg') ||
    headText.includes('<script') ||
    headText.includes('<!doctype') ||
    headText.includes('<html') ||
    headText.includes('<?php')
  ) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    return {
      mimeType: 'image/png',
      ext: 'png',
      width: width > 0 ? width : undefined,
      height: height > 0 ? height : undefined,
    };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    let width: number | undefined;
    let height: number | undefined;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 4 >= bytes.length) break;
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2 || offset + 2 + segLen > bytes.length) break;
      if (
        (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
        offset + 9 <= bytes.length
      ) {
        height = (bytes[offset + 5] << 8) | bytes[offset + 6];
        width = (bytes[offset + 7] << 8) | bytes[offset + 8];
        break;
      }
      offset += 2 + segLen;
    }
    return { mimeType: 'image/jpeg', ext: 'jpg', width, height };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    let width: number | undefined;
    let height: number | undefined;
    if (bytes.length >= 30 && bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38) {
      if (bytes[15] === 0x58) {
        // VP8X extended header
        width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      } else if (bytes[15] === 0x20 && bytes.length >= 30) {
        // VP8 lossy
        width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
        height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      } else if (bytes[15] === 0x4c && bytes.length >= 25) {
        // VP8L lossless
        const b1 = bytes[21];
        const b2 = bytes[22];
        const b3 = bytes[23];
        const b4 = bytes[24];
        width = 1 + (((b2 & 0x3f) << 8) | b1);
        height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      }
    }
    return { mimeType: 'image/webp', ext: 'webp', width, height };
  }

  // AVIF: ....ftypavis or ....ftypmif1
  if (
    bytes.length >= 16 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = new TextDecoder().decode(bytes.subarray(8, 12)).toLowerCase();
    if (brand === 'avis' || brand === 'avif' || brand === 'mif1') {
      return { mimeType: 'image/avif', ext: 'avif' };
    }
  }

  return null;
}

export function detectVideoSignature(bytes: Uint8Array): VerifiedVideoFile | null {
  if (!bytes || bytes.byteLength < 12 || bytes.byteLength > MAX_VIDEO_BYTES) {
    return null;
  }

  const headText = new TextDecoder()
    .decode(bytes.subarray(0, Math.min(256, bytes.byteLength)))
    .toLowerCase();
  if (
    headText.includes('<svg') ||
    headText.includes('<script') ||
    headText.includes('<!doctype') ||
    headText.includes('<html') ||
    headText.includes('<?php')
  ) {
    return null;
  }

  // MP4: ISO Base Media File Format ....ftyp(isom|iso2|mp41|mp42|avc1|m4v )
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = new TextDecoder().decode(bytes.subarray(8, 12)).toLowerCase();
    if (
      brand === 'isom' ||
      brand === 'iso2' ||
      brand === 'mp41' ||
      brand === 'mp42' ||
      brand === 'avc1' ||
      brand === 'm4v ' ||
      brand === 'qt  '
    ) {
      return { mimeType: 'video/mp4', ext: 'mp4' };
    }
  }

  // WebM: EBML header 1A 45 DF A3 + "webm" DocType within first 128 bytes
  if (
    bytes.length >= 16 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    const ebmlProbe = new TextDecoder()
      .decode(bytes.subarray(0, Math.min(128, bytes.byteLength)))
      .toLowerCase();
    if (ebmlProbe.includes('webm')) {
      return { mimeType: 'video/webm', ext: 'webm' };
    }
  }

  return null;
}

export async function handleAdminMediaUpload(
  request: Request,
  user: VerifiedSupabaseUser,
  env: WorkerEnv
): Promise<Response> {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  let folder: AllowedImageFolder = 'products';
  let altText = '';
  let mediaKind: 'image' | 'video' = 'image';
  let bytes: Uint8Array | null = null;

  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    if (!form) {
      return Response.json({ error: 'Invalid multipart form payload.' }, { status: 400 });
    }
    const rawFolder = String(form.get('folder') || 'products').trim() as AllowedImageFolder;
    folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : 'products';
    altText = String(form.get('altText') || '').trim().slice(0, 200);
    const fileField = form.get('file');
    if (!(fileField instanceof File)) {
      return Response.json({ error: 'Uploaded media file is missing.' }, { status: 400 });
    }
    const rawKind = String(form.get('kind') || '').trim().toLowerCase();
    mediaKind =
      rawKind === 'video' || fileField.type.toLowerCase().startsWith('video/')
        ? 'video'
        : 'image';
    const maxBytes = mediaKind === 'video' ? MAX_VIDEO_BYTES : MAX_MEDIA_BYTES;
    if (fileField.size > maxBytes) {
      return Response.json(
        {
          error:
            mediaKind === 'video'
              ? 'Video must be 15 MB or smaller.'
              : 'Image must be 5 MB or smaller.',
        },
        { status: 400 }
      );
    }
    bytes = new Uint8Array(await fileField.arrayBuffer());
  } else {
    const body = (await request.json().catch(() => ({}))) as {
      folder?: string;
      altText?: string;
      kind?: string;
      dataUrl?: string;
      base64?: string;
    };
    const rawFolder = String(body.folder || 'products').trim() as AllowedImageFolder;
    folder = ALLOWED_FOLDERS.has(rawFolder) ? rawFolder : 'products';
    altText = String(body.altText || '').trim().slice(0, 200);
    const raw = (body.dataUrl || body.base64 || '').trim();
    mediaKind =
      body.kind === 'video' || raw.toLowerCase().startsWith('data:video/')
        ? 'video'
        : 'image';
    const maxBytes = mediaKind === 'video' ? MAX_VIDEO_BYTES : MAX_MEDIA_BYTES;
    const b64Match = /^(?:data:[^;]+;base64,)?([A-Za-z0-9+/=\s]+)$/.exec(raw);
    if (!b64Match) {
      return Response.json({ error: 'Invalid media payload.' }, { status: 400 });
    }
    const cleanB64 = b64Match[1].replace(/\s+/g, '');
    const binaryStr = atob(cleanB64);
    if (binaryStr.length > maxBytes) {
      return Response.json(
        {
          error:
            mediaKind === 'video'
              ? 'Video must be 15 MB or smaller.'
              : 'Image must be 5 MB or smaller.',
        },
        { status: 400 }
      );
    }
    const arr = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i += 1) {
      arr[i] = binaryStr.charCodeAt(i);
    }
    bytes = arr;
  }

  const maxBytes = mediaKind === 'video' ? MAX_VIDEO_BYTES : MAX_MEDIA_BYTES;
  if (!bytes || bytes.byteLength === 0) {
    return Response.json({ error: 'Empty media payload.' }, { status: 400 });
  }
  if (bytes.byteLength > maxBytes) {
    return Response.json(
      {
        error:
          mediaKind === 'video'
            ? 'Video must be 15 MB or smaller.'
            : 'Image must be 5 MB or smaller.',
      },
      { status: 400 }
    );
  }

  const verified: (VerifiedImageFile & { width?: number; height?: number }) | VerifiedVideoFile | null =
    mediaKind === 'video' ? detectVideoSignature(bytes) : detectImageSignatureAndDimensions(bytes);

  if (!verified) {
    return Response.json(
      {
        error:
          mediaKind === 'video'
            ? 'Rejected file signature. Only verified MP4 or WebM videos under 15 MB are permitted.'
            : 'Rejected file signature. Only verified PNG, JPEG, WebP, or AVIF images under 5 MB are permitted (SVG/HTML blocked).',
      },
      { status: 400 }
    );
  }

  const assetId = `ast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const safePath = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${verified.ext}`;

  const uploadRes = await uploadBinaryToSupabaseStorage({
    bucket: 'fuglu-media',
    objectPath: safePath,
    bytes,
    contentType: verified.mimeType,
    env,
  });

  if (!uploadRes.ok) {
    return Response.json({ error: uploadRes.error }, { status: 502 });
  }

  const verifiedWidth = 'width' in verified ? verified.width : undefined;
  const verifiedHeight = 'height' in verified ? verified.height : undefined;

  const assetRecord = {
    id: assetId,
    folder,
    object_path: safePath,
    public_url: uploadRes.publicUrl,
    mime_type: verified.mimeType,
    byte_size: bytes.byteLength,
    width: verifiedWidth ?? null,
    height: verifiedHeight ?? null,
    alt_text: altText,
    uploaded_by: user.uid,
    created_at: new Date().toISOString(),
  };

  await supabaseRestUpsert({
    table: 'media_assets',
    row: assetRecord,
    env,
  }).catch(() => undefined);

  return Response.json(
    {
      ok: true,
      url: uploadRes.publicUrl,
      asset: {
        id: assetId,
        folder,
        objectPath: safePath,
        publicUrl: uploadRes.publicUrl,
        mimeType: verified.mimeType,
        byteSize: bytes.byteLength,
        width: verifiedWidth,
        height: verifiedHeight,
        altText,
        createdAt: assetRecord.created_at,
      },
    },
    { status: 201 }
  );
}
