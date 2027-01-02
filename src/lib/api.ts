import type { ProductBillingScheme } from '../types/domain.ts';

export function getBillingSchemeLabel(scheme?: ProductBillingScheme): string {
  if (scheme === 'monthly') return 'Bulanan';
  if (scheme === 'yearly') return 'Tahunan';
  return 'Sekali Beli';
}

export function getBillingSchemeSuffix(scheme?: ProductBillingScheme): string {
  if (scheme === 'monthly') return '/bln';
  if (scheme === 'yearly') return '/thn';
  return '';
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateShort(iso: string): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function toSortTimestamp(value?: string | null): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function compareNewestFirst(
  aPrimaryDate?: string | null,
  bPrimaryDate?: string | null,
  aSecondaryDate?: string | null,
  bSecondaryDate?: string | null,
  aCode?: string | null,
  bCode?: string | null,
): number {
  const primaryDiff = toSortTimestamp(bPrimaryDate) - toSortTimestamp(aPrimaryDate);
  if (primaryDiff !== 0) return primaryDiff;
  const secondaryDiff = toSortTimestamp(bSecondaryDate) - toSortTimestamp(aSecondaryDate);
  if (secondaryDiff !== 0) return secondaryDiff;
  return String(bCode || '').localeCompare(String(aCode || ''), undefined, { numeric: true });
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  const pathStyleMatch = trimmed.match(
    /^https?:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/[^/]+\/(.+)$/i,
  );
  if (pathStyleMatch) {
    return buildApiUrl(`/api/media/r2/${pathStyleMatch[1]}`);
  }
  const virtualStyleMatch = trimmed.match(
    /^https?:\/\/[^/]+\.[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/(.+)$/i,
  );
  if (virtualStyleMatch) {
    return buildApiUrl(`/api/media/r2/${virtualStyleMatch[1]}`);
  }
  if (trimmed.startsWith('/api/')) {
    return buildApiUrl(trimmed);
  }
  return trimmed;
}

export function isSafeMediaUrl(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function getApiBaseUrl(): string {
  const configured =
    import.meta.env.VITE_API_BASE_URL && import.meta.env.VITE_API_BASE_URL.trim()
      ? import.meta.env.VITE_API_BASE_URL.trim().replace(/\/+$/, '')
      : '';
  return configured;
}

export function buildApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, body, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }
  if (body && !(body instanceof FormData) && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }

  const fullUrl = buildApiUrl(path);

  let res: Response;
  try {
    res = await fetch(fullUrl, {
      ...rest,
      headers: mergedHeaders,
      body,
    });
  } catch {
    throw new ApiError(
      'Tidak dapat terhubung ke server. Periksa koneksi internet atau pastikan layanan backend sedang aktif.',
      0,
    );
  }

  const rawText = await res.text();
  let data: (T & { error?: string; retryAfterSeconds?: number }) | null = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText) as T & { error?: string; retryAfterSeconds?: number };
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const headerRetry = Number(res.headers.get('Retry-After'));
    const bodyRetry =
      typeof data?.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined;
    const retryAfterSeconds =
      bodyRetry && bodyRetry > 0
        ? Math.ceil(bodyRetry)
        : Number.isFinite(headerRetry) && headerRetry > 0
        ? Math.ceil(headerRetry)
        : undefined;
    throw new ApiError(
      data?.error || `Permintaan gagal (${res.status}).`,
      res.status,
      retryAfterSeconds,
    );
  }

  if (res.status !== 204 && !data) {
    const contentType = res.headers.get('content-type') || 'tidak diketahui';
    throw new Error(
      `Respons server tidak valid (${res.status}, ${contentType}). Pastikan layanan upload API aktif.`,
    );
  }

  return (data ?? {}) as T;
}
