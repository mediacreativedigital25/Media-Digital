/**
 * Cloudflare Worker: Queinvite WordPress Webhook Backend
 *
 * Zero-dependency worker using Web Standard APIs only.
 * Syncs directly with the Supabase `mcd_state_snapshot` table (id = 'primary')
 * used by the main dashboard app.
 *
 * Required Worker Secrets (set via Dashboard or `wrangler secret put`):
 * - WP_WEBHOOK_SECRET
 * - SUPABASE_URL
 * - SUPABASE_SERVICE_ROLE_KEY
 */

export interface Env {
  WP_WEBHOOK_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

interface DiscountRule {
  type?: 'none' | 'percentage' | 'fixed';
  value?: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
}

interface WorkerUser {
  id: string;
  userCode?: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  isActive: boolean;
  marketBusinessLineKeys?: string[];
  discountSetting?: DiscountRule;
  marketDiscounts?: Record<string, DiscountRule>;
  partnerCode?: string;
  commissionRatePct?: number;
  passwordHash?: string;
  createdAt: string;
}

interface WorkerProduct {
  id: string;
  name: string;
  businessLineKey: string;
  businessLineName: string;
  price: number;
  isActive: boolean;
}

interface WorkerSalesOrderItem {
  productId: string;
  productName: string;
  businessLineKey: string;
  businessLineName: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
}

interface WorkerSalesOrder {
  id: string;
  soNumber: string;
  soDate: string;
  businessLineKey: string;
  businessLineName: string;
  customerCode?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  partnerCode?: string;
  partnerId?: string;
  partnerName?: string;
  source?: 'manual' | 'wordpress';
  clientName?: string;
  wpPostId?: string;
  wpPostUrl?: string;
  wpAuthorUsername?: string;
  items: WorkerSalesOrderItem[];
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  notes: string;
  status: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface StoreSnapshot {
  businessLines?: Array<{ key: string; name: string }>;
  products: WorkerProduct[];
  users: WorkerUser[];
  salesOrders: WorkerSalesOrder[];
  soCounter?: number;
  [key: string]: unknown;
}

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_BATCH_USERS = 500;
const SNAPSHOT_ID = 'primary';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function asStr(val: unknown, maxLen = 300): string {
  if (typeof val === 'number' && Number.isFinite(val)) return String(val).slice(0, maxLen);
  if (typeof val === 'string') return val.trim().slice(0, maxLen);
  return '';
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function normalizeSupabaseBaseUrl(raw?: string): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * Constant-time secret verification using SHA-256 digests so comparison
 * does not leak secret length or byte positions.
 */
async function timingSafeSecretMatch(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const a = new Uint8Array(hashA);
  const b = new Uint8Array(hashB);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function verifyWebhookSecret(request: Request, env: Env): Promise<Response | null> {
  const expectedSecret = (env.WP_WEBHOOK_SECRET || '').trim();
  if (!expectedSecret) {
    return jsonResponse({ error: 'WP_WEBHOOK_SECRET belum dikonfigurasi di Worker.' }, 503);
  }
  const headerSecret = (request.headers.get('x-webhook-secret') || '').trim();
  const authHeader = (request.headers.get('authorization') || '').trim();
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const providedSecret = headerSecret || bearerSecret;

  const matched = await timingSafeSecretMatch(providedSecret, expectedSecret);
  if (!matched) {
    return jsonResponse({ error: 'Webhook secret tidak valid.' }, 401);
  }
  return null;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | Response> {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Ukuran payload melebihi batas 2 MB.' }, 413);
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'Ukuran payload melebihi batas 2 MB.' }, 413);
  }
  try {
    const parsed: unknown = JSON.parse(text || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse({ error: 'Body JSON harus berupa objek.' }, 400);
    }
    return parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Format JSON tidak valid.' }, 400);
  }
}

function getSupabaseConfig(env: Env): { baseUrl: string; serviceKey: string } | Response {
  const baseUrl = normalizeSupabaseBaseUrl(env.SUPABASE_URL);
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!baseUrl || !serviceKey) {
    return jsonResponse(
      { error: 'SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi di Worker.' },
      503,
    );
  }
  return { baseUrl, serviceKey };
}

async function fetchSnapshot(
  baseUrl: string,
  serviceKey: string,
): Promise<{ payload: StoreSnapshot; updatedAt: string }> {
  const url = `${baseUrl}/rest/v1/mcd_state_snapshot?id=eq.${encodeURIComponent(SNAPSHOT_ID)}&select=payload,updated_at&limit=1`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Gagal membaca Supabase (${res.status}).`);
  }
  const rows = (await res.json()) as Array<{ payload?: StoreSnapshot; updated_at?: string }>;
  const row = rows[0];
  if (!row || !row.payload || !row.updated_at) {
    throw new Error(
      'Data snapshot "primary" belum ada di tabel mcd_state_snapshot Supabase. Jalankan aplikasi utama dengan koneksi Supabase terlebih dahulu untuk inisialisasi awal.',
    );
  }
  const payload = row.payload;
  if (!Array.isArray(payload.salesOrders)) payload.salesOrders = [];
  if (!Array.isArray(payload.users)) payload.users = [];
  if (!Array.isArray(payload.products)) payload.products = [];
  return { payload, updatedAt: row.updated_at };
}

/**
 * Updates snapshot with optimistic concurrency check on `updated_at`.
 * Returns false if another request updated the row in the meantime.
 */
async function saveSnapshotOptimistic(
  baseUrl: string,
  serviceKey: string,
  previousUpdatedAt: string,
  payload: StoreSnapshot,
): Promise<boolean> {
  const newUpdatedAt = new Date().toISOString();
  const url =
    `${baseUrl}/rest/v1/mcd_state_snapshot` +
    `?id=eq.${encodeURIComponent(SNAPSHOT_ID)}` +
    `&updated_at=eq.${encodeURIComponent(previousUpdatedAt)}`;

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      payload,
      updated_at: newUpdatedAt,
    }),
  });
  if (!res.ok) {
    throw new Error(`Gagal menyimpan ke Supabase (${res.status}).`);
  }
  const updatedRows = (await res.json()) as unknown[];
  return Array.isArray(updatedRows) && updatedRows.length > 0;
}

function evaluateDiscountRule(rule: DiscountRule | undefined, subtotal: number): number {
  if (!rule || rule.type === 'none' || !rule.value || rule.value <= 0 || subtotal <= 0) {
    return 0;
  }
  if (rule.minOrderAmount && rule.minOrderAmount > 0 && subtotal < rule.minOrderAmount) {
    return 0;
  }
  if (rule.type === 'fixed') {
    return Math.min(subtotal, Math.max(0, Math.round(rule.value)));
  }
  const pct = Math.min(100, Math.max(0, rule.value));
  let amount = Math.round((subtotal * pct) / 100);
  if (rule.maxDiscountAmount && rule.maxDiscountAmount > 0) {
    amount = Math.min(amount, Math.round(rule.maxDiscountAmount));
  }
  return Math.min(subtotal, Math.max(0, amount));
}

function calculateUserDiscount(user: WorkerUser, businessLineKey: string, subtotal: number): number {
  const cleanSubtotal = Math.max(0, Math.round(subtotal));
  const perLine = user.marketDiscounts?.[businessLineKey];
  if (perLine) {
    return evaluateDiscountRule(perLine, cleanSubtotal);
  }
  const activeMarkets = user.marketBusinessLineKeys || [];
  if (activeMarkets.length === 0 || activeMarkets.includes(businessLineKey)) {
    return evaluateDiscountRule(user.discountSetting, cleanSubtotal);
  }
  return 0;
}

function generateNextUserCode(users: WorkerUser[]): string {
  let maxSeq = 0;
  for (const u of users) {
    const match = /^1A(\d+)$/i.exec((u.userCode || '').trim());
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `1A${String(maxSeq + 1).padStart(3, '0')}`;
}

async function handlePostWebhook(request: Request, env: Env): Promise<Response> {
  const authErr = await verifyWebhookSecret(request, env);
  if (authErr) return authErr;

  const supa = getSupabaseConfig(env);
  if (supa instanceof Response) return supa;

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  const postStatus = asStr(body.post_status ?? body.status, 40).toLowerCase();
  if (postStatus && postStatus !== 'publish') {
    return jsonResponse({
      skipped: true,
      reason: `post_status "${postStatus}" diabaikan (hanya "publish" yang diproses).`,
    });
  }

  const wpPostId = asStr(body.post_id ?? body.wpPostId ?? body.id, 80);
  const postTitle = asStr(body.post_title ?? body.title ?? body.clientName, 200);
  const safePostUrl = sanitizeHttpUrl(asStr(body.post_url ?? body.permalink ?? body.wpPostUrl, 500));
  const postDateRaw = asStr(body.post_date ?? body.soDate, 40);
  const authorEmail = asStr(body.author_email ?? body.authorEmail, 200).toLowerCase();
  const authorUsername = asStr(body.author_username ?? body.authorUsername, 120);
  const partnerCode = asStr(body.partner_code ?? body.partnerCode, 60).toUpperCase();

  if (!wpPostId || !postTitle) {
    return jsonResponse(
      { error: 'Field post_id (wpPostId) dan post_title (Nama Mempelai) wajib diisi.' },
      400,
    );
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { payload: state, updatedAt } = await fetchSnapshot(supa.baseUrl, supa.serviceKey);

    const existing = state.salesOrders.find(
      (s) => s.status !== 'cancelled' && s.wpPostId && s.wpPostId === wpPostId,
    );
    if (existing) {
      return jsonResponse({
        ok: true,
        duplicate: true,
        message: `Sales Order untuk Post #${wpPostId} sudah pernah dibuat (${existing.soNumber}).`,
        salesOrder: {
          id: existing.id,
          soNumber: existing.soNumber,
          soDate: existing.soDate,
          status: existing.status,
          partnerCode: existing.partnerCode,
          partnerName: existing.partnerName,
          clientName: existing.clientName,
          wpPostId: existing.wpPostId,
          subtotalAmount: existing.subtotalAmount,
          discountAmount: existing.discountAmount,
          totalAmount: existing.totalAmount,
        },
      });
    }

    const activePartners = state.users.filter((u) => u.role === 'partner' && u.isActive);
    const normUsername = authorUsername.toLowerCase().replace(/[^a-z0-9]/g, '');

    let partner: WorkerUser | undefined;
    if (partnerCode) {
      partner = activePartners.find((u) => u.partnerCode?.trim().toUpperCase() === partnerCode);
    }
    if (!partner && authorEmail) {
      partner = activePartners.find((u) => u.email.trim().toLowerCase() === authorEmail);
    }
    if (!partner && authorUsername) {
      const upperUser = authorUsername.toUpperCase();
      partner = activePartners.find((u) => {
        if (u.partnerCode?.trim().toUpperCase() === upperUser) return true;
        const emailLocal = u.email.split('@')[0]?.toLowerCase() || '';
        if (emailLocal && emailLocal === authorUsername.toLowerCase()) return true;
        const normName = u.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        return Boolean(normUsername && normName && normName === normUsername);
      });
    }

    if (!partner) {
      return jsonResponse(
        {
          error: `Partner aktif tidak ditemukan untuk data pengirim WordPress (kode: "${partnerCode || '-'}", email: "${authorEmail || '-'}", username: "${authorUsername || '-'}").`,
        },
        422,
      );
    }

    let product = state.products.find(
      (p) => p.isActive && p.name.trim().toLowerCase() === 'queinvite partner service',
    );
    if (!product) {
      product = state.products.find(
        (p) => p.name.trim().toLowerCase() === 'queinvite partner service',
      );
    }
    if (!product) {
      product = state.products.find(
        (p) =>
          p.isActive &&
          p.businessLineKey === 'queinvite' &&
          p.name.toLowerCase().includes('partner'),
      );
    }
    if (!product) {
      return jsonResponse(
        { error: 'Produk "Queinvite Partner Service" tidak ditemukan di katalog.' },
        422,
      );
    }

    const subtotalAmount = Math.max(0, Math.round(product.price));
    const discountAmount = calculateUserDiscount(partner, product.businessLineKey, subtotalAmount);
    const totalAmount = Math.max(0, subtotalAmount - discountAmount);

    const nowIso = new Date().toISOString();
    let effectiveSoDate = nowIso.slice(0, 10);
    if (postDateRaw) {
      const candidate = postDateRaw.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
        const parsed = new Date(`${candidate}T00:00:00Z`);
        if (!Number.isNaN(parsed.getTime())) {
          effectiveSoDate = candidate;
        }
      }
    }

    const dateRef = new Date(`${effectiveSoDate}T00:00:00Z`);
    const safeDate = Number.isNaN(dateRef.getTime()) ? new Date() : dateRef;
    const ym = `${safeDate.getUTCFullYear()}${String(safeDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const counter = typeof state.soCounter === 'number' && state.soCounter >= 1 ? state.soCounter : 1;
    state.soCounter = counter + 1;
    const soNumber = `SO${ym}${String(counter).padStart(4, '0')}`;

    const so: WorkerSalesOrder = {
      id: `so-${crypto.randomUUID().slice(0, 8)}`,
      soNumber,
      soDate: effectiveSoDate,
      businessLineKey: product.businessLineKey,
      businessLineName: product.businessLineName,
      customerCode: partner.userCode,
      customerName: partner.name,
      customerEmail: partner.email.trim().toLowerCase(),
      customerPhone: (partner.phone || '').trim(),
      partnerCode: partner.partnerCode,
      partnerId: partner.id,
      partnerName: partner.name,
      source: 'wordpress',
      clientName: postTitle,
      wpPostId,
      wpPostUrl: safePostUrl,
      wpAuthorUsername: authorUsername || undefined,
      items: [
        {
          productId: product.id,
          productName: product.name,
          businessLineKey: product.businessLineKey,
          businessLineName: product.businessLineName,
          qty: 1,
          unitPrice: subtotalAmount,
          subtotal: subtotalAmount,
        },
      ],
      subtotalAmount,
      discountAmount,
      totalAmount,
      notes: `Order otomatis dari WordPress · Mempelai: ${postTitle} · Post #${wpPostId}`,
      status: 'pending',
      createdBy: 'WordPress Webhook',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.salesOrders.unshift(so);

    const saved = await saveSnapshotOptimistic(supa.baseUrl, supa.serviceKey, updatedAt, state);
    if (saved) {
      return jsonResponse(
        {
          ok: true,
          duplicate: false,
          message: `Sales Order ${so.soNumber} berhasil dibuat otomatis dengan status Pending.`,
          salesOrder: {
            id: so.id,
            soNumber: so.soNumber,
            soDate: so.soDate,
            status: so.status,
            partnerCode: so.partnerCode,
            partnerName: so.partnerName,
            clientName: so.clientName,
            wpPostId: so.wpPostId,
            subtotalAmount: so.subtotalAmount,
            discountAmount: so.discountAmount,
            totalAmount: so.totalAmount,
          },
        },
        201,
      );
    }
  }

  return jsonResponse(
    { error: 'Terjadi pembaruan bersamaan di database. Silakan kirim ulang webhook.' },
    409,
  );
}

async function handleUsersWebhook(request: Request, env: Env): Promise<Response> {
  const authErr = await verifyWebhookSecret(request, env);
  if (authErr) return authErr;

  const supa = getSupabaseConfig(env);
  if (supa instanceof Response) return supa;

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;

  const rawList = Array.isArray(body.users) ? body.users : [body];
  if (rawList.length === 0) {
    return jsonResponse({ error: 'Data pengguna kosong.' }, 400);
  }
  if (rawList.length > MAX_BATCH_USERS) {
    return jsonResponse(
      { error: `Maksimal ${MAX_BATCH_USERS} pengguna per permintaan sinkronisasi batch.` },
      400,
    );
  }

  const parsedEntries = rawList
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const rawRoles = item.roles ?? item.role;
      const roles = Array.isArray(rawRoles)
        ? rawRoles.map((r) => asStr(r, 40)).filter(Boolean)
        : asStr(rawRoles, 40)
          ? [asStr(rawRoles, 40)]
          : [];
      return {
        email: asStr(item.email ?? item.user_email, 200).toLowerCase(),
        name: asStr(item.name ?? item.display_name, 120),
        username: asStr(item.username ?? item.user_login, 120),
        roles,
        phone: asStr(item.phone, 30),
        partnerCode: asStr(item.partner_code ?? item.partnerCode, 40),
      };
    });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { payload: state, updatedAt } = await fetchSnapshot(supa.baseUrl, supa.serviceKey);

    const existingEmails = new Set(state.users.map((u) => u.email.trim().toLowerCase()));
    const existingPartnerCodes = new Set(
      state.users
        .map((u) => u.partnerCode?.trim().toUpperCase())
        .filter((c): c is string => Boolean(c)),
    );

    const hasQueinvite = (state.businessLines || []).some((b) => b.key === 'queinvite');
    const defaultMarkets = hasQueinvite ? ['queinvite'] : [];

    const created: WorkerUser[] = [];
    let skippedExistingCount = 0;
    let skippedNonAuthorCount = 0;
    let skippedInvalidCount = 0;
    const nowIso = new Date().toISOString();

    for (const raw of parsedEntries) {
      if (!raw.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.email)) {
        skippedInvalidCount += 1;
        continue;
      }
      const isAuthor = raw.roles.some((r) => r.toLowerCase() === 'author');
      if (!isAuthor) {
        skippedNonAuthorCount += 1;
        continue;
      }
      if (existingEmails.has(raw.email)) {
        skippedExistingCount += 1;
        continue;
      }

      const cleanName = (raw.name || raw.username || raw.email.split('@')[0] || 'Partner WordPress')
        .trim()
        .slice(0, 120);
      const cleanPhone = raw.phone.replace(/[^\d+]/g, '').slice(0, 24);

      let finalPartnerCode = raw.partnerCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32);
      if (!finalPartnerCode || existingPartnerCodes.has(finalPartnerCode)) {
        do {
          finalPartnerCode = `PARTNER-${randomHex(2).toUpperCase()}`;
        } while (existingPartnerCodes.has(finalPartnerCode));
      }

      const newUser: WorkerUser = {
        id: `usr-${crypto.randomUUID().slice(0, 8)}`,
        userCode: generateNextUserCode(state.users),
        name: cleanName,
        email: raw.email,
        phone: cleanPhone,
        role: 'partner',
        marketBusinessLineKeys: [...defaultMarkets],
        discountSetting: { type: 'none', value: 0 },
        marketDiscounts: {},
        partnerCode: finalPartnerCode,
        commissionRatePct: 0,
        // WordPress password is never copied; admin can set a portal password later if needed.
        passwordHash: `wp_synced_locked:${randomHex(32)}`,
        isActive: true,
        createdAt: nowIso,
      };

      state.users.unshift(newUser);
      existingEmails.add(raw.email);
      existingPartnerCodes.add(finalPartnerCode);
      created.push(newUser);
    }

    if (created.length === 0) {
      return jsonResponse({
        ok: true,
        createdCount: 0,
        skippedExistingCount,
        skippedNonAuthorCount,
        skippedInvalidCount,
        message: `0 Partner baru disinkronkan dari WordPress (${skippedExistingCount} sudah terdaftar, ${skippedNonAuthorCount} bukan role author, ${skippedInvalidCount} tidak valid).`,
        created: [],
      });
    }

    const saved = await saveSnapshotOptimistic(supa.baseUrl, supa.serviceKey, updatedAt, state);
    if (saved) {
      return jsonResponse(
        {
          ok: true,
          createdCount: created.length,
          skippedExistingCount,
          skippedNonAuthorCount,
          skippedInvalidCount,
          message: `${created.length} Partner baru disinkronkan dari WordPress (${skippedExistingCount} sudah terdaftar, ${skippedNonAuthorCount} bukan role author, ${skippedInvalidCount} tidak valid).`,
          created: created.map((u) => ({
            id: u.id,
            userCode: u.userCode,
            name: u.name,
            email: u.email,
            role: u.role,
            partnerCode: u.partnerCode,
          })),
        },
        201,
      );
    }
  }

  return jsonResponse(
    { error: 'Terjadi pembaruan bersamaan di database. Silakan coba sinkronisasi ulang.' },
    409,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (request.method === 'GET' && (pathname === '/' || pathname === '/health')) {
        return jsonResponse({
          ok: true,
          service: 'queinvite-wp-webhook-worker',
          configured: {
            wpWebhookSecret: Boolean((env.WP_WEBHOOK_SECRET || '').trim()),
            supabaseUrl: Boolean(normalizeSupabaseBaseUrl(env.SUPABASE_URL)),
            supabaseServiceRoleKey: Boolean((env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
          },
        });
      }

      if (request.method === 'POST' && pathname === '/api/webhooks/wordpress/queinvite') {
        return await handlePostWebhook(request, env);
      }

      if (request.method === 'POST' && pathname === '/api/webhooks/wordpress/users') {
        return await handleUsersWebhook(request, env);
      }

      return jsonResponse({ error: 'Endpoint tidak ditemukan.' }, 404);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan pada Worker.';
      return jsonResponse({ error: message }, 500);
    }
  },
};
