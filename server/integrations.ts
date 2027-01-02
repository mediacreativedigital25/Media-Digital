import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

function isCloudflareWorkerRuntime(): boolean {
  return process.env.CLOUDFLARE_WORKER === 'true';
}

function isSharpDisabled(): boolean {
  return isCloudflareWorkerRuntime() || process.env.DISABLE_SHARP === 'true';
}

type SharpFactory = (
  input: Buffer,
  options?: Record<string, unknown>,
) => {
  metadata: () => Promise<{ width?: number; height?: number; format?: string; orientation?: number }>;
  rotate: () => ReturnType<SharpFactory>;
  resize: (opts: Record<string, unknown>) => ReturnType<SharpFactory>;
  webp: (opts: Record<string, unknown>) => ReturnType<SharpFactory>;
  toBuffer: () => Promise<Buffer>;
};

let sharpPromise: Promise<SharpFactory | null> | null = null;
async function getSharp(): Promise<SharpFactory | null> {
  if (isSharpDisabled()) return null;
  if (!sharpPromise) {
    sharpPromise = (async () => {
      try {
        const mod = await import('sharp');
        const fn = (mod as unknown as { default?: unknown }).default ?? mod;
        return typeof fn === 'function' ? (fn as SharpFactory) : null;
      } catch {
        return null;
      }
    })();
  }
  return sharpPromise;
}

function detectImageFormat(
  buffer: Buffer,
  mimeType: string,
  originalName: string,
): { ext: string; mimeType: string } | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mimeType: 'image/jpeg' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ext: '.png', mimeType: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return { ext: '.webp', mimeType: 'image/webp' };
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('latin1') === 'GIF87a' ||
      buffer.subarray(0, 6).toString('latin1') === 'GIF89a')
  ) {
    return { ext: '.gif', mimeType: 'image/gif' };
  }
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('latin1').toLowerCase();
    if (brand.startsWith('avi') || brand === 'mif1' || brand === 'msf1') {
      if (brand.startsWith('avi')) {
        return { ext: '.avif', mimeType: 'image/avif' };
      }
      if (isHeicLikeUpload(mimeType, originalName)) {
        const rawExt = path.extname(originalName || '').toLowerCase();
        return rawExt === '.heif'
          ? { ext: '.heif', mimeType: 'image/heif' }
          : { ext: '.heic', mimeType: 'image/heic' };
      }
      return { ext: '.heic', mimeType: 'image/heic' };
    }
    if (brand.startsWith('hei') || brand.startsWith('heix') || brand.startsWith('hevc')) {
      const rawExt = path.extname(originalName || '').toLowerCase();
      return rawExt === '.heif'
        ? { ext: '.heif', mimeType: 'image/heif' }
        : { ext: '.heic', mimeType: 'image/heic' };
    }
  }
  if (isHeicLikeUpload(mimeType, originalName)) {
    const rawExt = path.extname(originalName || '').toLowerCase();
    return rawExt === '.heif'
      ? { ext: '.heif', mimeType: 'image/heif' }
      : { ext: '.heic', mimeType: 'image/heic' };
  }
  return null;
}

function ensureUploadsDir(): void {
  if (isCloudflareWorkerRuntime()) return;
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

export function sanitizeEndpointUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^['"]+|['"]+$/g, '');
  if (!cleaned) return null;

  // Cloudflare R2 Account ID is always a 32-character hexadecimal string
  const hexMatch = cleaned.match(/([a-f0-9]{32})/i);
  if (hexMatch) {
    const accountId = hexMatch[1].toLowerCase();
    return `https://${accountId}.r2.cloudflarestorage.com`;
  }

  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  try {
    const u = new URL(cleaned);
    let hostname = u.hostname.toLowerCase();
    if (!hostname.includes('r2.cloudflarestorage.com') && /^[a-f0-9]{32}$/i.test(hostname)) {
      hostname = `${hostname}.r2.cloudflarestorage.com`;
    }
    return `${u.protocol}//${hostname}`;
  } catch {
    return null;
  }
}

export function sanitizePublicBaseUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^['"]+|['"]+$/g, '');
  if (!cleaned) return null;
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  try {
    const u = new URL(cleaned);
    const pathPart = u.pathname.replace(/\/+$/, '');
    return pathPart && pathPart !== '/' ? `${u.origin}${pathPart}` : u.origin;
  } catch {
    return null;
  }
}

export function sanitizeSupabaseUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^['"]+|['"]+$/g, '');
  if (!cleaned) return null;
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  try {
    const u = new URL(cleaned);
    return u.origin;
  } catch {
    return null;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = sanitizeSupabaseUrl(process.env.SUPABASE_URL);
  return Boolean(
    url && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

export function getSupabaseStorageBucket(): string {
  const configured = process.env.SUPABASE_STORAGE_BUCKET?.trim().replace(/^['"]+|['"]+$/g, '');
  return configured || 'mcd-media';
}

export function isSupabaseStorageConfigured(): boolean {
  return isSupabaseConfigured();
}

export function isRequireSupabase(): boolean {
  const raw = process.env.REQUIRE_SUPABASE?.trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'yes') return true;
  if (raw === 'false' || raw === '0' || raw === 'no') return false;
  return false;
}

export function isR2Configured(): boolean {
  const endpoint = sanitizeEndpointUrl(process.env.R2_ENDPOINT);
  return Boolean(
    endpoint &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET?.trim(),
  );
}

export function getActiveMediaMode(): 'cloudflare_r2' | 'supabase_storage' | 'local_uploads' {
  if (isR2Configured()) return 'cloudflare_r2';
  if (isSupabaseStorageConfigured()) return 'supabase_storage';
  return 'local_uploads';
}

export function isFonnteConfigured(): boolean {
  return Boolean(process.env.FONNTE_TOKEN?.trim());
}

export function normalizeIndoPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export type MediaUploadScope = 'product' | 'payment_proof' | 'brand';
export type MediaUploadVariant = 'default' | 'qris' | 'payment_proof';

const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

function isPdfUpload(mimeType: string, originalName: string): boolean {
  const mime = (mimeType || '').toLowerCase();
  const ext = path.extname(originalName || '').toLowerCase();
  return mime === 'application/pdf' || ext === '.pdf';
}

function isHeicLikeUpload(mimeType: string, originalName: string): boolean {
  const mime = (mimeType || '').toLowerCase();
  const ext = path.extname(originalName || '').toLowerCase();
  return HEIC_MIME_TYPES.has(mime) || ext === '.heic' || ext === '.heif';
}

async function processMediaForUpload(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  scope: MediaUploadScope;
  variant?: MediaUploadVariant;
}): Promise<{
  buffer: Buffer;
  ext: string;
  mimeType: string;
  sizeBytes: number;
  convertedToWebp: boolean;
  fallbackUsed: boolean;
}> {
  if (isPdfUpload(params.mimeType, params.originalName)) {
    const header = params.buffer.subarray(0, 5).toString('latin1');
    if (header !== '%PDF-') {
      throw new Error('File PDF tidak valid. Pastikan file merupakan dokumen PDF asli.');
    }
    return {
      buffer: params.buffer,
      ext: '.pdf',
      mimeType: 'application/pdf',
      sizeBytes: params.buffer.length,
      convertedToWebp: false,
      fallbackUsed: false,
    };
  }

  const isCompactDocument =
    params.scope === 'payment_proof' ||
    params.variant === 'payment_proof' ||
    params.variant === 'qris';

  const maxDimension = isCompactDocument ? 1280 : 1600;
  const quality = isCompactDocument ? 82 : 80;
  const heicLike = isHeicLikeUpload(params.mimeType, params.originalName);

  const sharp = await getSharp();
  if (!sharp) {
    const detected = detectImageFormat(params.buffer, params.mimeType, params.originalName);
    if (!detected) {
      throw new Error(
        'File gambar tidak valid. Gunakan JPG, PNG, WebP, GIF, AVIF, HEIC/HEIF, atau PDF.',
      );
    }
    return {
      buffer: params.buffer,
      ext: detected.ext,
      mimeType: detected.mimeType,
      sizeBytes: params.buffer.length,
      convertedToWebp: false,
      fallbackUsed: true,
    };
  }

  try {
    const meta = await sharp(params.buffer, {
      failOn: 'none',
      limitInputPixels: 100_000_000,
    }).metadata();

    const convertedBuffer = await sharp(params.buffer, {
      failOn: 'none',
      limitInputPixels: 100_000_000,
      pages: 1,
    })
      .rotate()
      .resize({
        width: maxDimension,
        height: maxDimension,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality, effort: 4 })
      .toBuffer();

    const withinBounds =
      (meta.width ?? 0) <= maxDimension && (meta.height ?? 0) <= maxDimension;
    const noOrientationRotate = !meta.orientation || meta.orientation === 1;
    const useOriginalWebp =
      meta.format === 'webp' &&
      withinBounds &&
      noOrientationRotate &&
      params.buffer.length > 0 &&
      params.buffer.length < convertedBuffer.length;

    const finalBuffer = useOriginalWebp ? params.buffer : convertedBuffer;

    return {
      buffer: finalBuffer,
      ext: '.webp',
      mimeType: 'image/webp',
      sizeBytes: finalBuffer.length,
      convertedToWebp: !useOriginalWebp,
      fallbackUsed: false,
    };
  } catch {
    if (heicLike) {
      const rawExt = path.extname(params.originalName || '').toLowerCase();
      const safeExt = rawExt === '.heif' ? '.heif' : '.heic';
      const safeMime = safeExt === '.heif' ? 'image/heif' : 'image/heic';
      return {
        buffer: params.buffer,
        ext: safeExt,
        mimeType: safeMime,
        sizeBytes: params.buffer.length,
        convertedToWebp: false,
        fallbackUsed: true,
      };
    }

    throw new Error(
      'File gambar tidak valid atau gagal diproses ke WebP. Gunakan JPG, PNG, WebP, GIF, AVIF, atau HEIC/HEIF.',
    );
  }
}

export async function uploadRawBufferToCloud(params: {
  buffer: Buffer;
  objectKey: string;
  fileName: string;
  mimeType: string;
}): Promise<{
  fileName: string;
  url: string;
  storageProvider: 'r2' | 'supabase_storage';
} | null> {
  if (isR2Configured()) {
    const endpoint = sanitizeEndpointUrl(process.env.R2_ENDPOINT)!;
    const bucket = process.env.R2_BUCKET!.trim().replace(/^['"]+|['"]+$/g, '');
    const accessKeyId = process.env.R2_ACCESS_KEY_ID!.trim().replace(/^['"]+|['"]+$/g, '');
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY!.trim().replace(/^['"]+|['"]+$/g, '');
    const publicBase = sanitizePublicBaseUrl(process.env.R2_PUBLIC_URL);

    const s3 = new S3Client({
      region: 'auto',
      endpoint,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: params.objectKey,
        Body: params.buffer,
        ContentType: params.mimeType,
      }),
    );

    const hasCdn = Boolean(publicBase && !publicBase.includes('r2.cloudflarestorage.com'));
    const url = hasCdn
      ? `${publicBase}/${params.objectKey}`
      : `/api/media/r2/${params.objectKey}`;

    return {
      fileName: params.fileName,
      url,
      storageProvider: 'r2',
    };
  }

  if (isSupabaseStorageConfigured()) {
    const supabaseUrl = sanitizeSupabaseUrl(process.env.SUPABASE_URL)!;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim().replace(/^['"]+|['"]+$/g, '');
    const supabase = createClient(
      supabaseUrl,
      serviceRoleKey,
      { auth: { persistSession: false } },
    );
    const bucket = getSupabaseStorageBucket();

    const { error } = await supabase.storage
      .from(bucket)
      .upload(params.objectKey, params.buffer, {
        contentType: params.mimeType,
        upsert: true,
        cacheControl: '31536000',
      });

    if (error) {
      throw new Error(
        `Gagal mengunggah media ke Supabase Storage bucket "${bucket}": ${error.message}`,
      );
    }

    const { data: publicData } = supabase.storage
      .from(bucket)
      .getPublicUrl(params.objectKey);

    if (!publicData?.publicUrl) {
      throw new Error(
        `Supabase Storage berhasil menyimpan file tetapi URL publik kosong pada bucket "${bucket}".`,
      );
    }

    return {
      fileName: params.fileName,
      url: publicData.publicUrl,
      storageProvider: 'supabase_storage',
    };
  }

  return null;
}

export async function uploadMediaFile(params: {
  buffer: Buffer;
  originalName: string;
  mimeType: string;
  scope: MediaUploadScope;
  variant?: MediaUploadVariant;
}): Promise<{
  fileName: string;
  url: string;
  storageProvider: 'r2' | 'supabase_storage' | 'local';
  mimeType: string;
  sizeBytes: number;
  convertedToWebp: boolean;
  fallbackUsed: boolean;
}> {
  const processed = await processMediaForUpload({
    buffer: params.buffer,
    originalName: params.originalName,
    mimeType: params.mimeType,
    scope: params.scope,
    variant: params.variant,
  });

  const safeBase = `${params.scope}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${processed.ext}`;
  const objectKey = `${params.scope}/${safeBase}`;

  let cloudUploaded: {
    fileName: string;
    url: string;
    storageProvider: 'r2' | 'supabase_storage';
  } | null = null;

  try {
    cloudUploaded = await uploadRawBufferToCloud({
      buffer: processed.buffer,
      objectKey,
      fileName: safeBase,
      mimeType: processed.mimeType,
    });
  } catch (cloudErr) {
    console.error(
      '[Cloud Storage] Upload failed:',
      cloudErr instanceof Error ? cloudErr.message : cloudErr,
    );
    if (isRequireSupabase() && params.scope !== 'payment_proof') {
      const detail =
        cloudErr instanceof Error ? cloudErr.message : 'Kesalahan koneksi storage cloud';
      throw new Error(
        `Mode REQUIRE_SUPABASE aktif: gagal mengunggah media ke cloud (${detail}).`,
      );
    }
    console.warn('[Cloud Storage] Falling back to local disk storage for uploaded media.');
  }

  if (cloudUploaded) {
    return {
      fileName: cloudUploaded.fileName,
      url: cloudUploaded.url,
      storageProvider: cloudUploaded.storageProvider,
      mimeType: processed.mimeType,
      sizeBytes: processed.sizeBytes,
      convertedToWebp: processed.convertedToWebp,
      fallbackUsed: processed.fallbackUsed,
    };
  }

  if (isRequireSupabase() && params.scope !== 'payment_proof') {
    throw new Error(
      'Mode REQUIRE_SUPABASE aktif: upload media ke disk lokal dinonaktifkan. Konfigurasi Cloudflare R2 atau Supabase Storage terlebih dahulu.',
    );
  }
  if (isCloudflareWorkerRuntime()) {
    throw new Error(
      'Penyimpanan file lokal tidak tersedia di Cloudflare Workers. Konfigurasi Cloudflare R2 atau Supabase Storage.',
    );
  }

  ensureUploadsDir();
  const targetPath = path.resolve(UPLOADS_DIR, safeBase);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Lokasi penyimpanan file tidak valid.');
  }
  fs.writeFileSync(targetPath, processed.buffer);

  return {
    fileName: safeBase,
    url: `/api/media/file/${encodeURIComponent(safeBase)}`,
    storageProvider: 'local',
    mimeType: processed.mimeType,
    sizeBytes: processed.sizeBytes,
    convertedToWebp: processed.convertedToWebp,
    fallbackUsed: processed.fallbackUsed,
  };
}

export async function dispatchFonnteWhatsApp(params: {
  phone: string;
  message: string;
}): Promise<{
  deliveryMode: 'fonnte_live' | 'simulasi';
  status: 'sent' | 'failed' | 'simulated';
  providerResponse: string;
}> {
  const target = normalizeIndoPhone(params.phone);
  const token = process.env.FONNTE_TOKEN?.trim();

  if (!token) {
    return {
      deliveryMode: 'simulasi',
      status: 'simulated',
      providerResponse: 'Token FONNTE_TOKEN belum diisi; pesan dicatat pada log simulasi internal.',
    };
  }

  try {
    const formData = new FormData();
    formData.append('target', target);
    formData.append('message', params.message);

    const response = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: token,
      },
      body: formData,
    });

    const bodyText = await response.text();
    let parsedOk = response.ok;
    try {
      const json = JSON.parse(bodyText) as { status?: boolean; reason?: string };
      if (typeof json.status === 'boolean') {
        parsedOk = json.status;
      }
    } catch {
      // keep HTTP status judgment
    }

    return {
      deliveryMode: 'fonnte_live',
      status: parsedOk ? 'sent' : 'failed',
      providerResponse: bodyText.slice(0, 400),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menghubungi server Fonnte.';
    return {
      deliveryMode: 'fonnte_live',
      status: 'failed',
      providerResponse: message.slice(0, 400),
    };
  }
}

export function normalizeStorageUrl(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  const pathStyleMatch = trimmed.match(
    /^https?:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/[^/]+\/(.+)$/i,
  );
  const virtualStyleMatch = trimmed.match(
    /^https?:\/\/[^/]+\.[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/(.+)$/i,
  );
  const objectKey = pathStyleMatch?.[1] || virtualStyleMatch?.[1];
  if (objectKey) {
    const publicBase = sanitizePublicBaseUrl(process.env.R2_PUBLIC_URL);
    if (publicBase && !publicBase.includes('r2.cloudflarestorage.com')) {
      return `${publicBase}/${objectKey}`;
    }
    return `/api/media/r2/${objectKey}`;
  }
  return trimmed;
}

export async function getR2ObjectStream(objectKey: string): Promise<{
  stream: NodeJS.ReadableStream | ReadableStream<Uint8Array> | Buffer;
  contentType?: string;
  contentLength?: number;
  etag?: string;
} | null> {
  if (!isR2Configured()) return null;

  const endpoint = sanitizeEndpointUrl(process.env.R2_ENDPOINT)!;
  const bucket = process.env.R2_BUCKET!.trim().replace(/^['"]+|['"]+$/g, '');
  const accessKeyId = process.env.R2_ACCESS_KEY_ID!.trim().replace(/^['"]+|['"]+$/g, '');
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY!.trim().replace(/^['"]+|['"]+$/g, '');

  const s3 = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
  });

  try {
    const response = await s3.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: objectKey,
      }),
    );

    return {
      stream: response.Body as any,
      contentType: response.ContentType,
      contentLength: response.ContentLength,
      etag: response.ETag,
    };
  } catch (err) {
    console.error('[R2 GetObject Error]:', err instanceof Error ? err.message : err);
    return null;
  }
}

