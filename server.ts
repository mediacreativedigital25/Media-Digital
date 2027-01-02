import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import type {
  BusinessLineKey,
  CashBankAccountType,
  CostCategory,
  ExpenseStatus,
  IntegrationStatus,
  OrderStatus,
  ProductBillingScheme,
  PublicUser,
  UserAddress,
  UserDiscountRule,
  UserRole,
  VoucherDiscountType,
} from './src/types/domain.ts';
import {
  type AuthenticatedRequest,
  checkLoginRateLimit,
  clearLoginFailures,
  consumeForgotPasswordRateLimit,
  createAuthMiddleware,
  createPasswordResetOtp,
  extractClientIp,
  isSessionSecretConfigured,
  recordLoginFailure,
  requireRole,
  revokeAllUserSessions,
  revokeSessionToken,
  signSessionToken,
  verifyAndConsumePasswordResetOtp,
  verifySessionToken,
} from './server/auth.ts';
import {
  dispatchFonnteWhatsApp,
  getActiveMediaMode,
  getR2ObjectStream,
  getSupabaseStorageBucket,
  isFonnteConfigured,
  isR2Configured,
  isRequireSupabase,
  isSupabaseConfigured,
  isSupabaseStorageConfigured,
  normalizeIndoPhone,
  UPLOADS_DIR,
  uploadMediaFile,
  uploadRawBufferToCloud,
} from './server/integrations.ts';
import { store, type StoreState } from './server/store.ts';
import { getSupabaseSchemaSql } from './server/supabase-sync.ts';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/x-png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'application/pdf',
]);

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.heic',
  '.heif',
  '.pdf',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeAllowed = ALLOWED_MIME_TYPES.has(mime);
    const extFallbackAllowed =
      (!mime || mime === 'application/octet-stream') && ALLOWED_IMAGE_EXTENSIONS.has(ext);
    if (!mimeAllowed && !extFallbackAllowed) {
      cb(
        new Error(
          'Format file harus JPG, PNG, WebP, GIF, AVIF, HEIC/HEIF (iPhone), atau PDF (maksimal 10 MB).',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const requireAuth = createAuthMiddleware((id) => store.getUserById(id));

function formatRupiahServer(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

const DEFAULT_PUBLIC_SITE_URL = 'https://mediacreativedigital.id';
const CS_INFO_PHONE = '085158636606';

function resolvePublicBaseUrl(req?: Request): string {
  const configured =
    process.env.PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim();
  if (configured) {
    let clean = configured.replace(/^['"]+|['"]+$/g, '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(clean)) {
      clean = `https://${clean}`;
    }
    return clean;
  }
  if (req) {
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (/^https?:\/\//i.test(rawOrigin)) {
      try {
        const parsedOrigin = new URL(rawOrigin);
        const hostname = parsedOrigin.hostname.toLowerCase();
        if (
          hostname &&
          hostname !== 'localhost' &&
          hostname !== '127.0.0.1' &&
          hostname !== '0.0.0.0'
        ) {
          return `${parsedOrigin.protocol}//${parsedOrigin.host}`.replace(/\/+$/, '');
        }
      } catch {
        // Ignore malformed Origin header and fall through to host header
      }
    }
    const rawHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0]?.trim()
        : undefined) || req.get('host');
    const rawProto =
      (typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0]?.trim()
        : undefined) || req.protocol;
    const rawHostLower = (rawHost || '').toLowerCase();
    const isLocalHost =
      rawHostLower.startsWith('localhost') ||
      rawHostLower.startsWith('127.0.0.1') ||
      rawHostLower.startsWith('0.0.0.0');
    const isApiOnlyHost =
      rawHostLower.includes('.workers.dev') ||
      rawHostLower.includes('.railway.app');
    if (rawHost && !isLocalHost && !isApiOnlyHost) {
      const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
      return `${proto}://${rawHost}`.replace(/\/+$/, '');
    }
  }
  return DEFAULT_PUBLIC_SITE_URL;
}

function buildPublicPayUrl(invoiceNumber: string, req?: Request): string {
  const baseUrl = resolvePublicBaseUrl(req);
  return `${baseUrl}/pay/${encodeURIComponent(invoiceNumber.trim())}`;
}

function formatIndoDate(dateInput?: string): string {
  if (!dateInput) {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(new Date());
  }
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())
    ? `${dateInput.trim()}T00:00:00+07:00`
    : dateInput.trim();
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateInput;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function formatPaymentMethodsText(
  accounts: Array<{
    name: string;
    accountType: string;
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    isActive: boolean;
    showInCatalog: boolean;
  }>,
  preferred?: { methodName?: string; accountInfo?: string },
): string {
  if (preferred?.accountInfo) {
    return `• *${preferred.methodName || 'Transfer / QRIS'}* — ${preferred.accountInfo}`;
  }
  const activeCatalog = accounts.filter((acc) => acc.isActive && acc.showInCatalog);
  if (activeCatalog.length === 0) {
    return '• Lihat opsi transfer & QRIS lengkap pada tautan tagihan di bawah';
  }
  return activeCatalog
    .map((acc) => {
      if (acc.accountType === 'qris') {
        return `• *${acc.name}* (Scan QRIS melalui tautan tagihan di bawah)`;
      }
      const accNum =
        acc.accountNumber && acc.accountNumber !== '-' ? ` ${acc.accountNumber}` : '';
      return `• *${acc.name}*: ${acc.bankName}${accNum} a.n. ${acc.accountHolder}`;
    })
    .join('\n');
}

function renderWaTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : '',
  );
}

function buildInvoiceWaMessage(params: {
  customerName: string;
  invoiceNumber: string;
  invoiceDate?: string;
  dueDate?: string;
  productName: string;
  totalAmount: number;
  paymentMethodsText: string;
  req?: Request;
  customTemplate?: string;
  businessName?: string;
  businessWhatsapp?: string;
}): string {
  const payUrl = buildPublicPayUrl(params.invoiceNumber, params.req);
  if (params.customTemplate?.trim()) {
    return renderWaTemplate(params.customTemplate, {
      customerName: params.customerName,
      businessName: params.businessName || 'Media Creative Digital',
      invoiceNumber: params.invoiceNumber,
      invoiceDate: formatIndoDate(params.invoiceDate),
      dueDate: params.dueDate ? formatIndoDate(params.dueDate) : '-',
      productName: params.productName,
      totalAmount: formatRupiahServer(params.totalAmount),
      paymentMethods: params.paymentMethodsText,
      payUrl,
      businessWhatsapp: params.businessWhatsapp || CS_INFO_PHONE,
    });
  }
  return [
    `*RINCIAN INVOICE*`,
    ``,
    `Halo, *${params.customerName}*,`,
    `Terima kasih telah menggunakan layanan *Media Creative Digital*. Berikut adalah rincian invoice Anda:`,
    ``,
    `Nomor Invoice : *#${params.invoiceNumber}*`,
    `Tanggal : ${formatIndoDate(params.invoiceDate)}`,
    ...(params.dueDate ? [`Jatuh Tempo : ${formatIndoDate(params.dueDate)}`] : []),
    `Layanan : *${params.productName}*`,
    `Total : *${formatRupiahServer(params.totalAmount)}*`,
    ``,
    `Silakan melakukan pembayaran melalui metode berikut:`,
    params.paymentMethodsText,
    ``,
    `🔗 *Cek Tagihan & Bayar:*`,
    payUrl,
    ``,
    `Jika Anda sudah melakukan pembayaran, mohon abaikan pesan ini. Setelah pembayaran berhasil diproses, kami akan segera mengirimkan konfirmasi kepada Anda.`,
    ``,
    `Info & Layanan:`,
    CS_INFO_PHONE,
  ].join('\n');
}

function buildPaymentProofReceivedWaMessage(params: {
  customerName: string;
  invoiceNumber: string;
  req?: Request;
}): string {
  const payUrl = buildPublicPayUrl(params.invoiceNumber, params.req);
  return [
    `Halo *${params.customerName}*,`,
    `Bukti pembayaran untuk invoice *#${params.invoiceNumber}* telah kami terima dan sedang dalam proses verifikasi oleh tim *Media Creative Digital*.`,
    ``,
    `🔗 *Cek Status Tagihan:*`,
    payUrl,
    ``,
    `Info & Layanan:`,
    CS_INFO_PHONE,
  ].join('\n');
}

function buildPaymentSuccessWaMessage(params: {
  customerName: string;
  invoiceNumber: string;
  paymentDate?: string;
  productName: string;
  amountPaid: number;
  remainingAmount?: number;
  req?: Request;
  customTemplate?: string;
  businessName?: string;
  businessWhatsapp?: string;
}): string {
  const payUrl = buildPublicPayUrl(params.invoiceNumber, params.req);
  const isPaidOff = (params.remainingAmount ?? 0) <= 0;
  const statusTagihan = isPaidOff
    ? `LUNAS ✅`
    : `Sebagian (Sisa tagihan: *${formatRupiahServer(params.remainingAmount ?? 0)}*)`;
  if (params.customTemplate?.trim()) {
    return renderWaTemplate(params.customTemplate, {
      customerName: params.customerName,
      businessName: params.businessName || 'Media Creative Digital',
      invoiceNumber: params.invoiceNumber,
      paymentDate: formatIndoDate(params.paymentDate),
      productName: params.productName,
      amountPaid: formatRupiahServer(params.amountPaid),
      remainingAmount: formatRupiahServer(params.remainingAmount ?? 0),
      paymentStatus: statusTagihan,
      payUrl,
      businessWhatsapp: params.businessWhatsapp || CS_INFO_PHONE,
    });
  }
  return [
    `*PEMBAYARAN BERHASIL*`,
    ``,
    `Halo *${params.customerName}*,`,
    `Pembayaran Anda di *Media Creative Digital* telah berhasil diproses.`,
    ``,
    `Detail Pembayaran:`,
    `Nomor Invoice : *#${params.invoiceNumber}*`,
    `Tanggal : ${formatIndoDate(params.paymentDate)}`,
    `Layanan : *${params.productName}*`,
    `Total : *${formatRupiahServer(params.amountPaid)}*`,
    `Status tagihan: ${statusTagihan}`,
    ``,
    `🔗 *Cek Status Tagihan:*`,
    payUrl,
    ``,
    `Terima kasih telah menggunakan layanan kami.`,
    ``,
    `Info & Layanan:`,
    CS_INFO_PHONE,
  ].join('\n');
}

function buildOrderCancelledWaMessage(params: {
  customerName: string;
  invoiceNumber: string;
  invoiceDate?: string;
  productName: string;
  totalAmount: number;
  cancelReason?: string;
  req?: Request;
}): string {
  const siteUrl = resolvePublicBaseUrl(params.req);
  const cleanReason = params.cancelReason?.trim();
  return [
    `*PEMBATALAN PESANAN*`,
    ``,
    `Halo *${params.customerName}*,`,
    `Kami ingin memberitahukan bahwa pesanan Anda di *Media Creative Digital* dengan detail berikut telah dibatalkan:`,
    ``,
    `Nomor Invoice : *#${params.invoiceNumber}*`,
    `Tanggal : ${formatIndoDate(params.invoiceDate)}`,
    `Layanan : *${params.productName}*`,
    `Total : *${formatRupiahServer(params.totalAmount)}*`,
    ...(cleanReason ? [`Keterangan : ${cleanReason}`] : []),
    ``,
    `Pesanan dibatalkan karena belum terselesaikan. Kami berharap di lain kesempatan Anda dapat menemukan layanan yang sesuai dari ${siteUrl}.`,
    ``,
    `Terima kasih atas perhatian dan kepercayaan Anda.`,
    ``,
    `Info & Layanan:`,
    CS_INFO_PHONE,
  ].join('\n');
}

async function resolveOptionalUser(req: Request): Promise<PublicUser | undefined> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const payload = verifySessionToken(header.slice(7).trim());
  if (!payload) return undefined;
  const user = await store.getUserById(payload.sub);
  return user && user.isActive ? user : undefined;
}

export async function createApp(options: { worker?: boolean } = {}): Promise<express.Express> {
  const isWorker = Boolean(options.worker) || process.env.CLOUDFLARE_WORKER === 'true';
  const isProduction =
    isWorker ||
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RAILWAY_ENVIRONMENT) ||
    Boolean(process.env.RENDER);

  let storeInitError: string | null = null;
  let storeInitDone = false;

  const ensureStoreInitialized = async (): Promise<void> => {
    if (storeInitDone) return;
    try {
      await store.init();
      storeInitDone = true;
      storeInitError = null;
    } catch (err) {
      storeInitError = err instanceof Error ? err.message : String(err);
      console.error('[startup] Inisialisasi database gagal:', storeInitError);
    }
  };

  if (!isWorker) {
    await ensureStoreInitialized();
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use((req: Request, res: Response, next: express.NextFunction) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', async (_req: Request, res: Response) => {
    if (isWorker && !storeInitDone) {
      await ensureStoreInitialized();
    }
    if (storeInitError) {
      res.status(503).json({ ok: false, error: storeInitError });
      return;
    }
    res.json({
      ok: true,
      mode: store.getActiveSyncMode(),
      supabaseConfigured: isSupabaseConfigured(),
      runtime: isWorker ? 'cloudflare_worker' : 'node',
    });
  });

  app.use('/api', async (req: Request, res: Response, next: express.NextFunction) => {
    if (req.path === '/health') {
      next();
      return;
    }
    if (isWorker && !storeInitDone) {
      await ensureStoreInitialized();
    }
    if (storeInitError) {
      res.status(503).json({ error: storeInitError });
      return;
    }
    next();
  });

  // ── Public Catalog & Checkout ──────────────────────────────────────────────
  app.get('/api/public/catalog', async (_req: Request, res: Response) => {
    try {
      const catalog = await store.getCatalog();
      const publicProducts = catalog.products.map(
        ({ baseCost: _baseCost, partnerCommissionPct: _commPct, ...rest }) => rest,
      );
      res.json({ ...catalog, products: publicProducts });
    } catch {
      res.status(500).json({ error: 'Gagal memuat katalog produk.' });
    }
  });

  app.post('/api/public/vouchers/validate', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        code?: string;
        items?: Array<{ productId: string; quantity: number }>;
      };
      if (!body.code?.trim()) {
        res.status(400).json({ error: 'Masukkan kode voucher terlebih dahulu.' });
        return;
      }
      if (!Array.isArray(body.items) || body.items.length === 0) {
        res.status(400).json({ error: 'Pilih minimal satu produk untuk menggunakan voucher.' });
        return;
      }
      const sanitizedItems = body.items.map((it) => ({
        productId: String(it.productId || ''),
        quantity: Number(it.quantity ?? 1),
      }));
      const result = await store.validateVoucherPublic({
        code: body.code,
        items: sanitizedItems,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Kode voucher tidak valid.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/public/orders', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        productId?: string;
        quantity?: number;
        items?: Array<{ productId: string; quantity: number }>;
        clientName?: string;
        clientEmail?: string;
        clientPhone?: string;
        notes?: string;
        partnerCode?: string;
        voucherCode?: string;
        paymentMethodId?: string;
      };

      const hasItems =
        (Array.isArray(body.items) && body.items.length > 0) || Boolean(body.productId);
      if (!hasItems || !body.clientName?.trim() || !body.clientEmail?.trim() || !body.clientPhone?.trim()) {
        res.status(400).json({ error: 'Nama, email, nomor WhatsApp, dan minimal satu produk wajib diisi.' });
        return;
      }

      const actorUser = await resolveOptionalUser(req);
      const order = await store.createOrder({
        productId: body.productId,
        quantity: Number(body.quantity ?? 1),
        items: body.items,
        clientName: body.clientName,
        clientEmail: body.clientEmail,
        clientPhone: normalizeIndoPhone(body.clientPhone),
        notes: body.notes ?? '',
        partnerCode: body.partnerCode,
        voucherCode: body.voucherCode,
        paymentMethodId: body.paymentMethodId,
        actorUser,
      });

      const cashBanks = await store.listCashBankAccounts();
      const paymentMethodsText = formatPaymentMethodsText(cashBanks, {
        methodName: order.paymentMethodName,
        accountInfo: order.paymentAccountInfo,
      });

      const waProductLabel =
        order.items && order.items.length > 1
          ? order.items.map((it) => `${it.productName} (x${it.qty})`).join(', ')
          : order.productName;

      const waMessage = buildInvoiceWaMessage({
        customerName: order.clientName,
        invoiceNumber: order.invoiceNumber,
        invoiceDate: order.createdAt,
        productName: waProductLabel,
        totalAmount: order.totalAmount,
        paymentMethodsText,
        req,
      });

      const waResult = await dispatchFonnteWhatsApp({
        phone: order.clientPhone,
        message: waMessage,
      });

      const notificationLog = await store.addNotificationLog({
        recipientPhone: order.clientPhone,
        recipientName: order.clientName,
        eventType: 'order_created',
        invoiceNumber: order.invoiceNumber,
        message: waMessage,
        deliveryMode: waResult.deliveryMode,
        status: waResult.status,
        providerResponse: waResult.providerResponse,
      });

      const hasAccount = await store.hasRegisteredUserEmail(order.clientEmail);
      const { estimatedCost: _est, commissionAmount: _comm, ...publicOrder } = order;
      res.status(201).json({ order: publicOrder, notificationLog, hasAccount });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membuat pesanan.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/public/invoices/:invoiceNumber', async (req: Request, res: Response) => {
    try {
      const invoiceNumber = String(req.params.invoiceNumber || '').trim();
      const phoneQuery = String(req.query.phone || '').trim();
      let order = await store.findInvoicePublic(invoiceNumber);
      if (!order) {
        const salesInvOnly = await store.findSalesInvoicePublic(invoiceNumber);
        if (salesInvOnly?.linkedOrderId) {
          order = await store.getOrderById(salesInvOnly.linkedOrderId);
        }
      }
      if (!order) {
        res.status(404).json({ error: 'Nomor invoice tidak ditemukan.' });
        return;
      }

      const actorUser = await resolveOptionalUser(req);
      const isStaff = actorUser && (actorUser.role === 'super_admin' || actorUser.role === 'admin');
      const isOwner =
        actorUser &&
        (actorUser.id === order.clientUserId ||
          actorUser.id === order.partnerId ||
          actorUser.email.toLowerCase() === order.clientEmail.toLowerCase() ||
          (Boolean(actorUser.phone) &&
            normalizeIndoPhone(actorUser.phone) === normalizeIndoPhone(order.clientPhone)));
      const phoneMatches =
        phoneQuery.length >= 6 &&
        normalizeIndoPhone(phoneQuery) === normalizeIndoPhone(order.clientPhone);

      if (!isStaff && !isOwner && !phoneMatches) {
        res.status(403).json({
          error: 'Masukkan nomor WhatsApp pemesan yang sesuai untuk melihat rincian invoice.',
        });
        return;
      }

      const salesInv = await store.findSalesInvoicePublic(order.invoiceNumber);
      const paymentHistory = await store.listPublicPaymentsForInvoice(order.invoiceNumber);
      const hasAccount = await store.hasRegisteredUserEmail(order.clientEmail);
      const salesInvoiceSummary = salesInv
        ? {
            invoiceNumber: salesInv.invoiceNumber,
            invoiceDate: salesInv.invoiceDate,
            dueDate: salesInv.dueDate,
            paidAmount: salesInv.paidAmount ?? (salesInv.paymentStatus === 'paid' ? salesInv.totalAmount : 0),
            remainingAmount:
              salesInv.remainingAmount ??
              (salesInv.paymentStatus === 'paid' ? 0 : salesInv.totalAmount),
            paymentStatus: salesInv.paymentStatus,
            cancelReason: salesInv.cancelReason,
            items: salesInv.items.map((it) => ({
              productName: it.productName,
              qty: it.qty,
              unitPrice: it.unitPrice,
              subtotal: it.subtotal,
            })),
          }
        : undefined;

      if (isStaff) {
        res.json({ order, salesInvoiceSummary, paymentHistory, hasAccount });
      } else {
        const { estimatedCost: _est, commissionAmount: _comm, ...publicOrder } = order;
        res.json({ order: publicOrder, salesInvoiceSummary, paymentHistory, hasAccount });
      }
    } catch {
      res.status(500).json({ error: 'Gagal memuat data invoice.' });
    }
  });

  app.post(
    '/api/public/orders/:id/payment-proof',
    upload.single('file'),
    async (req: Request, res: Response) => {
      try {
        const orderId = String(req.params.id || '').trim();
        let order = await store.getOrderById(orderId);
        if (!order) {
          order = await store.findInvoicePublic(orderId);
        }
        if (!order) {
          const salesInvOnly = await store.findSalesInvoicePublic(orderId);
          if (salesInvOnly?.linkedOrderId) {
            order = await store.getOrderById(salesInvOnly.linkedOrderId);
          }
        }
        if (!order) {
          res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
          return;
        }

        const actorUser = await resolveOptionalUser(req);
        const verifyPhone = String(
          req.body?.clientPhone || actorUser?.phone || '',
        ).trim();
        const isStaff = actorUser && (actorUser.role === 'super_admin' || actorUser.role === 'admin');
        const isOwner =
          actorUser &&
          (actorUser.id === order.clientUserId ||
            actorUser.id === order.partnerId ||
            actorUser.email.toLowerCase() === order.clientEmail.toLowerCase() ||
            (Boolean(actorUser.phone) &&
              normalizeIndoPhone(actorUser.phone) === normalizeIndoPhone(order.clientPhone)));
        const phoneMatches =
          verifyPhone.length >= 6 &&
          normalizeIndoPhone(verifyPhone) === normalizeIndoPhone(order.clientPhone);

        if (!isStaff && !isOwner && !phoneMatches) {
          res.status(403).json({ error: 'Verifikasi nomor WhatsApp atau akun diperlukan.' });
          return;
        }

        if (!req.file) {
          res.status(400).json({ error: 'File bukti transfer wajib dipilih.' });
          return;
        }

        const uploaded = await uploadMediaFile({
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          scope: 'payment_proof',
          variant: 'payment_proof',
        });

        await store.addMediaAsset({
          fileName: uploaded.fileName,
          originalName: req.file.originalname,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          url: uploaded.url,
          storageProvider: uploaded.storageProvider,
          scope: 'payment_proof',
          uploadedBy: actorUser?.name || order.clientName,
        });

        const salesInv = await store.findSalesInvoicePublic(order.invoiceNumber);
        let updated = order;
        let pendingPayment:
          | {
              id: string;
              paymentNumber: string;
              amount: number;
              status?: string;
            }
          | undefined;

        if (salesInv) {
          const submittedAmount = Number(req.body?.amount || 0);
          const submittedMethod = String(
            req.body?.paymentMethod || order.paymentMethodName || 'Transfer Bank',
          ).trim();
          const submittedTypeRaw = String(req.body?.paymentType || '').trim();
          const submittedType =
            submittedTypeRaw === 'dp' || submittedTypeRaw === 'cicil' || submittedTypeRaw === 'lunas'
              ? submittedTypeRaw
              : undefined;
          const submittedDate = String(req.body?.paymentDate || '').trim() || undefined;
          const submittedNotes = String(req.body?.notes || '').trim() || undefined;

          const created = await store.submitPendingInvoicePayment({
            invoiceNumber: salesInv.invoiceNumber,
            paymentDate: submittedDate,
            paymentType: submittedType,
            paymentMethod: submittedMethod,
            amount: submittedAmount > 0 ? submittedAmount : undefined,
            proofUrl: uploaded.url,
            notes: submittedNotes,
            submittedBy: actorUser?.name || order.clientName,
          });
          updated = created.order ?? (await store.attachPaymentProof(order.id, uploaded.url));
          pendingPayment = {
            id: created.payment.id,
            paymentNumber: created.payment.paymentNumber,
            amount: created.payment.amount,
            status: created.payment.status,
          };
        } else {
          updated = await store.attachPaymentProof(order.id, uploaded.url);
        }

        const waMessage = buildPaymentProofReceivedWaMessage({
          customerName: updated.clientName,
          invoiceNumber: updated.invoiceNumber,
          req,
        });
        const waRes = await dispatchFonnteWhatsApp({
          phone: updated.clientPhone,
          message: waMessage,
        });
        await store.addNotificationLog({
          recipientPhone: updated.clientPhone,
          recipientName: updated.clientName,
          eventType: 'payment_submitted',
          invoiceNumber: updated.invoiceNumber,
          message: waMessage,
          deliveryMode: waRes.deliveryMode,
          status: waRes.status,
          providerResponse: waRes.providerResponse,
        });

        res.json({ order: updated, payment: pendingPayment });
      } catch (err) {
        let message = err instanceof Error ? err.message : 'Gagal mengunggah bukti pembayaran.';
        if (message.includes('Invalid URL')) {
          message = 'Format URL penyimpanan storage tidak valid. Mohon periksa variabel lingkungan R2/Supabase di dashboard.';
        }
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Auth & First-Run Super Admin Bootstrap ────────────────────────────────
  app.get('/api/auth/bootstrap-status', async (_req: Request, res: Response) => {
    try {
      const status = await store.getBootstrapStatus();
      res.json(status);
    } catch {
      res.status(500).json({ error: 'Gagal memeriksa status aktivasi akun.' });
    }
  });

  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        name?: string;
        email?: string;
        phone?: string;
        password?: string;
      };
      if (!body.name?.trim() || !body.email?.trim() || !body.password || body.password.length < 6) {
        res.status(400).json({ error: 'Nama, email, dan kata sandi (minimal 6 karakter) wajib diisi.' });
        return;
      }

      const user = await store.bootstrapSuperAdmin({
        name: body.name,
        email: body.email,
        phone: normalizeIndoPhone(body.phone || '6281100000000'),
        password: body.password,
      });

      const token = signSessionToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengaktifkan akun Super Admin.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        email?: string;
        password?: string;
        rememberMe?: boolean;
      };
      const cleanEmail = body.email?.trim().toLowerCase() || '';
      if (!cleanEmail || !body.password) {
        res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
        return;
      }

      const clientIp = extractClientIp(req);
      const limit = checkLoginRateLimit(clientIp, cleanEmail);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSeconds));
        res.status(429).json({
          error: 'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa saat lalu coba lagi.',
          retryAfterSeconds: limit.retryAfterSeconds,
        });
        return;
      }

      const user = await store.authenticateUser(cleanEmail, body.password);
      if (!user) {
        const failure = recordLoginFailure(clientIp, cleanEmail);
        if (failure.locked) {
          res.setHeader('Retry-After', String(failure.retryAfterSeconds));
          res.status(429).json({
            error: 'Terlalu banyak percobaan login gagal. Akses login dikunci sementara.',
            retryAfterSeconds: failure.retryAfterSeconds,
          });
          return;
        }
        const hint =
          failure.remainingAttempts <= 2
            ? ` (sisa percobaan sebelum jeda sementara: ${failure.remainingAttempts})`
            : '';
        res.status(401).json({ error: `Email atau kata sandi tidak sesuai.${hint}` });
        return;
      }

      clearLoginFailures(clientIp, cleanEmail);
      const rememberMe = body.rememberMe !== false;
      const token = signSessionToken(user, { rememberMe });
      res.json({ token, user, rememberMe });
    } catch {
      res.status(500).json({ error: 'Terjadi kesalahan saat proses login.' });
    }
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      revokeSessionToken(authHeader.slice(7).trim());
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    const UNIFORM_MESSAGE =
      'Jika email terdaftar dan memiliki nomor WhatsApp aktif, kode verifikasi 6 digit telah dikirim melalui WhatsApp.';
    try {
      const body = req.body as { email?: string };
      const cleanEmail = body.email?.trim().toLowerCase() || '';
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
        return;
      }

      const clientIp = extractClientIp(req);
      const rate = consumeForgotPasswordRateLimit(clientIp, cleanEmail);
      if (!rate.ipAllowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSeconds));
        res.status(429).json({
          error: 'Terlalu banyak permintaan reset kata sandi. Silakan tunggu beberapa saat.',
          retryAfterSeconds: rate.retryAfterSeconds,
        });
        return;
      }

      if (rate.shouldDispatch) {
        const user = await store.findUserForPasswordReset(cleanEmail);
        if (user) {
          const otpCode = createPasswordResetOtp(user.id, user.email);
          const waMessage = [
            `*RESET KATA SANDI*`,
            ``,
            `Halo *${user.name}*,`,
            `Kami menerima permintaan untuk mengatur ulang kata sandi akun Anda.`,
            ``,
            `Kode Verifikasi OTP: *${otpCode}*`,
            `Berlaku selama: *10 menit*`,
            ``,
            `Demi keamanan akun, jangan bagikan kode ini kepada siapa pun. Abaikan pesan ini jika Anda tidak merasa meminta reset kata sandi.`,
          ].join('\n');

          const waRes = await dispatchFonnteWhatsApp({
            phone: user.phone,
            message: waMessage,
          });

          // Store redacted notification log (never persist raw OTP in logs/DB)
          await store.addNotificationLog({
            recipientPhone: user.phone,
            recipientName: user.name,
            eventType: 'manual_test',
            invoiceNumber: 'RESET-OTP',
            message: 'Kode verifikasi reset kata sandi (6 digit) telah diproses untuk pengiriman WhatsApp (berlaku 10 menit).',
            deliveryMode: waRes.deliveryMode,
            status: waRes.status,
            providerResponse: waRes.providerResponse,
          });
        }
      }

      res.json({
        ok: true,
        message: UNIFORM_MESSAGE,
        resendCooldownSeconds: Math.max(15, rate.retryAfterSeconds),
      });
    } catch {
      res.status(500).json({ error: 'Gagal memproses permintaan reset kata sandi.' });
    }
  });

  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        email?: string;
        code?: string;
        newPassword?: string;
      };
      const cleanEmail = body.email?.trim().toLowerCase() || '';
      const cleanCode = (body.code || '').replace(/\D/g, '');
      const newPassword = body.newPassword || '';

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Alamat email tidak valid.' });
        return;
      }
      if (cleanCode.length !== 6) {
        res.status(400).json({ error: 'Kode verifikasi harus terdiri dari 6 digit angka.' });
        return;
      }
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Kata sandi baru minimal terdiri dari 6 karakter.' });
        return;
      }

      const clientIp = extractClientIp(req);
      const otpCheck = verifyAndConsumePasswordResetOtp(cleanEmail, cleanCode);
      if (!otpCheck.ok) {
        res.status(400).json({ error: otpCheck.error });
        return;
      }

      const updated = await store.resetUserPasswordById(otpCheck.userId, newPassword);
      if (!updated) {
        res.status(400).json({ error: 'Akun pengguna tidak ditemukan atau tidak aktif.' });
        return;
      }

      revokeAllUserSessions(otpCheck.userId);
      clearLoginFailures(clientIp, cleanEmail);

      res.json({
        ok: true,
        message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.',
      });
    } catch {
      res.status(500).json({ error: 'Gagal menyimpan kata sandi baru.' });
    }
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        name?: string;
        email?: string;
        phone?: string;
        password?: string;
      };
      if (!body.name?.trim() || !body.email?.trim() || !body.phone?.trim() || !body.password || body.password.length < 6) {
        res.status(400).json({ error: 'Semua kolom wajib diisi dan kata sandi minimal 6 karakter.' });
        return;
      }

      const user = await store.registerClient({
        name: body.name,
        email: body.email,
        phone: normalizeIndoPhone(body.phone),
        password: body.password,
      });
      const token = signSessionToken(user);
      res.status(201).json({ token, user });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mendaftarkan akun.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  app.patch('/api/auth/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        name?: string;
        phone?: string;
        newPassword?: string;
      };
      if (body.newPassword && body.newPassword.trim().length > 0 && body.newPassword.trim().length < 6) {
        res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
        return;
      }
      const updated = await store.updateUser(req.authUser!.id, {
        name: body.name?.trim() ? body.name.trim() : undefined,
        phone: body.phone?.trim() ? normalizeIndoPhone(body.phone) : undefined,
        newPassword: body.newPassword?.trim() ? body.newPassword.trim() : undefined,
      });
      res.json({ user: updated });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memperbarui pengaturan akun.';
      res.status(400).json({ error: message });
    }
  });

  // ── Products Management (Admin / Super Admin) ──────────────────────────────
  app.get(
    '/api/products',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const products = await store.listAllProducts();
        res.json({ products });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar produk.' });
      }
    },
  );

  app.post(
    '/api/products',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          businessLineKey: BusinessLineKey;
          name: string;
          category: string;
          price: number;
          baseCost: number;
          partnerCommissionPct: number;
          billingScheme?: ProductBillingScheme;
          deliveryDays: string;
          summary: string;
          features: string[];
          thumbnailUrl?: string;
          galleryUrls?: string[];
          demoUrl?: string;
          demoUsername?: string;
          demoPassword?: string;
          sku?: string;
          trackStock?: boolean;
          stock?: number;
        };
        if (!body.businessLineKey || !body.name?.trim() || !body.category?.trim()) {
          res.status(400).json({ error: 'Lini bisnis, nama produk, dan kategori wajib diisi.' });
          return;
        }
        if (
          body.billingScheme !== undefined &&
          body.billingScheme !== 'one_time' &&
          body.billingScheme !== 'monthly' &&
          body.billingScheme !== 'yearly'
        ) {
          res.status(400).json({ error: 'Skema langganan tidak valid.' });
          return;
        }
        const product = await store.createProduct(body);
        res.status(201).json({ product });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menambahkan produk.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/products/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const product = await store.updateProduct(String(req.params.id), req.body);
        res.json({ product });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui produk.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/products/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteProduct(String(req.params.id));
        res.json({ ok: true });
      } catch {
        res.status(400).json({ error: 'Gagal menghapus produk.' });
      }
    },
  );

  // ── Orders & Verification (All 4 Roles, Scoped) ────────────────────────────
  app.get('/api/orders', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const orders = await store.listOrdersForUser(req.authUser!);
      res.json({ orders });
    } catch {
      res.status(500).json({ error: 'Gagal memuat daftar pesanan.' });
    }
  });

  // ── Penjualan / Sales Order CRUD (SOYYYYMM0001) ─────────────────────────────
  app.get(
    '/api/sales-orders',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const salesOrders = await store.listSalesOrdersForUser(req.authUser!);
        res.json({ salesOrders });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar Sales Order.' });
      }
    },
  );

  app.get(
    '/api/sales-orders/customers',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const actor = req.authUser!;
        const allUsers = await store.listUsers();
        if (actor.role === 'super_admin' || actor.role === 'admin') {
          res.json({ customers: allUsers });
          return;
        }
        // Partners / Partner Groups see themselves, their sub-resellers (if group), and linked client accounts
        const ownOrders = await store.listOrdersForUser(actor);
        const ownSalesOrders = await store.listSalesOrdersForUser(actor);
        const linkedEmails = new Set<string>();
        for (const o of ownOrders) {
          if (o.clientEmail) linkedEmails.add(o.clientEmail.trim().toLowerCase());
        }
        for (const so of ownSalesOrders) {
          if (so.customerEmail) linkedEmails.add(so.customerEmail.trim().toLowerCase());
        }
        const actorPartnerCode = (actor.partnerCode || '').trim().toUpperCase();
        const isSubResellerOfActor = (u: (typeof allUsers)[number]) =>
          actor.role === 'partner_group' &&
          u.role === 'partner' &&
          (u.parentPartnerId === actor.id ||
            (actorPartnerCode !== '' &&
              (u.parentPartnerCode || '').trim().toUpperCase() === actorPartnerCode));
        const scoped = allUsers
          .filter(
            (u) =>
              u.id === actor.id ||
              isSubResellerOfActor(u) ||
              (u.role === 'client' && linkedEmails.has(u.email.trim().toLowerCase())),
          )
          .map((u) => {
            if (u.id === actor.id || isSubResellerOfActor(u)) return u;
            const {
              discountSetting: _d,
              marketDiscounts: _md,
              commissionRatePct: _cr,
              ...safeClient
            } = u;
            return safeClient;
          });
        res.json({ customers: scoped });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar pelanggan.' });
      }
    },
  );

  app.post(
    '/api/sales-orders',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          soDate?: string;
          customerCode?: string;
          customerName?: string;
          customerEmail?: string;
          customerPhone?: string;
          partnerCode?: string;
          voucherCode?: string;
          items?: Array<{ productId: string; qty: number; unitPrice?: number }>;
          discountAmount?: number;
          notes?: string;
          status?: 'pending' | 'confirmed' | 'invoiced' | 'completed' | 'cancelled';
        };
        if (
          !body.customerName?.trim() ||
          !body.customerEmail?.trim() ||
          !body.customerPhone?.trim() ||
          !Array.isArray(body.items) ||
          body.items.length === 0
        ) {
          res.status(400).json({
            error: 'Nama pelanggan, email, WhatsApp, dan minimal satu produk wajib diisi.',
          });
          return;
        }
        const salesOrder = await store.createSalesOrder({
          soDate: body.soDate || new Date().toISOString().slice(0, 10),
          customerCode: body.customerCode,
          customerName: body.customerName,
          customerEmail: body.customerEmail,
          customerPhone: normalizeIndoPhone(body.customerPhone),
          partnerCode: body.partnerCode,
          voucherCode: body.voucherCode,
          items: body.items,
          discountAmount: body.discountAmount,
          notes: body.notes,
          status: body.status,
          actorUser: req.authUser!,
        });
        res.status(201).json({ salesOrder });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membuat Sales Order.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Voucher Promo Penjualan ─────────────────────────────────────────────────
  app.get(
    '/api/vouchers',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const all = await store.listVouchers();
        const actor = req.authUser!;
        if (actor.role === 'super_admin' || actor.role === 'admin') {
          res.json({ vouchers: all });
          return;
        }
        res.json({ vouchers: all.filter((v) => v.isActive) });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar voucher.' });
      }
    },
  );

  app.post(
    '/api/sales-orders/validate-voucher',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          code?: string;
          items?: Array<{ productId: string; qty?: number; quantity?: number; unitPrice?: number }>;
        };
        if (!body.code?.trim()) {
          res.status(400).json({ error: 'Masukkan kode voucher terlebih dahulu.' });
          return;
        }
        if (!Array.isArray(body.items) || body.items.length === 0) {
          res.status(400).json({ error: 'Tambahkan minimal satu produk sebelum menerapkan voucher.' });
          return;
        }
        const isPartnerActor =
          req.authUser?.role === 'partner' || req.authUser?.role === 'partner_group';
        const result = await store.validateVoucherPublic({
          code: body.code,
          items: body.items.map((it) => ({
            productId: String(it.productId || ''),
            quantity: Number(it.qty ?? it.quantity ?? 1),
            unitPrice: isPartnerActor ? undefined : it.unitPrice,
          })),
        });
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Kode voucher tidak valid.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/vouchers',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          code?: string;
          name?: string;
          description?: string;
          discountType?: VoucherDiscountType;
          discountValue?: number;
          maxDiscountAmount?: number;
          minPurchaseAmount?: number;
          usageLimit?: number;
          businessLineKeys?: BusinessLineKey[];
          startDate?: string;
          endDate?: string;
          isActive?: boolean;
        };
        if (!body.code?.trim() || !body.name?.trim()) {
          res.status(400).json({ error: 'Kode voucher dan nama voucher wajib diisi.' });
          return;
        }
        const voucher = await store.createVoucher({
          code: body.code,
          name: body.name,
          description: body.description,
          discountType: body.discountType === 'nominal' ? 'nominal' : 'percent',
          discountValue: Number(body.discountValue ?? 0),
          maxDiscountAmount: body.maxDiscountAmount,
          minPurchaseAmount: body.minPurchaseAmount,
          usageLimit: body.usageLimit,
          businessLineKeys: body.businessLineKeys,
          startDate: body.startDate,
          endDate: body.endDate,
          isActive: body.isActive,
          actorUser: req.authUser!,
        });
        res.status(201).json({ voucher });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membuat voucher.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/vouchers/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          code?: string;
          name?: string;
          description?: string;
          discountType?: VoucherDiscountType;
          discountValue?: number;
          maxDiscountAmount?: number | null;
          minPurchaseAmount?: number;
          usageLimit?: number | null;
          businessLineKeys?: BusinessLineKey[];
          startDate?: string | null;
          endDate?: string | null;
          isActive?: boolean;
        };
        const voucher = await store.updateVoucher(String(req.params.id), body);
        res.json({ voucher });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui voucher.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/vouchers/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteVoucher(String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus voucher.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/sales-orders/:id',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          soDate?: string;
          customerCode?: string;
          customerName?: string;
          customerEmail?: string;
          customerPhone?: string;
          partnerCode?: string;
          items?: Array<{ productId: string; qty: number; unitPrice?: number }>;
          discountAmount?: number;
          notes?: string;
          status?: 'pending' | 'confirmed' | 'invoiced' | 'completed' | 'cancelled';
        };
        const salesOrder = await store.updateSalesOrder(
          String(req.params.id),
          {
            ...body,
            customerPhone: body.customerPhone
              ? normalizeIndoPhone(body.customerPhone)
              : undefined,
          },
          req.authUser!,
        );
        res.json({ salesOrder });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui Sales Order.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/sales-orders/:id/convert-to-invoice',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await store.convertSalesOrderToInvoice(
          String(req.params.id),
          req.authUser!,
        );
        const cashBanks = await store.listCashBankAccounts();
        const waMessage = buildInvoiceWaMessage({
          customerName: result.salesInvoice.customerName,
          invoiceNumber: result.salesInvoice.invoiceNumber,
          invoiceDate: result.salesInvoice.invoiceDate,
          dueDate: result.salesInvoice.dueDate,
          productName: result.salesInvoice.items.map((i) => i.productName).join(', '),
          totalAmount: result.salesInvoice.totalAmount,
          paymentMethodsText: formatPaymentMethodsText(cashBanks),
          req,
        });

        const waResult = await dispatchFonnteWhatsApp({
          phone: result.order.clientPhone,
          message: waMessage,
        });

        await store.addNotificationLog({
          recipientPhone: result.order.clientPhone,
          recipientName: result.order.clientName,
          eventType: 'order_created',
          invoiceNumber: result.order.invoiceNumber,
          message: waMessage,
          deliveryMode: waResult.deliveryMode,
          status: waResult.status,
          providerResponse: waResult.providerResponse,
        });

        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menerbitkan invoice dari SO.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/sales-orders/:id',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteSalesOrder(String(req.params.id), req.authUser!);
        res.json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus Sales Order.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Faktur & Invoice (INYYYYMM0001 from Confirmed SO) ──────────────────────
  app.get(
    '/api/sales-invoices',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner', 'client']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const salesInvoices = await store.listSalesInvoicesForUser(req.authUser!);
        if (req.authUser?.role === 'client') {
          const sanitized = salesInvoices.map((inv) => ({
            ...inv,
            partnerId: undefined,
            partnerCode: undefined,
            partnerName: undefined,
          }));
          res.json({ salesInvoices: sanitized });
          return;
        }
        res.json({ salesInvoices });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar Faktur & Invoice.' });
      }
    },
  );

  app.post(
    '/api/sales-invoices',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          soId?: string;
          invoiceDate?: string;
          dueDate?: string;
          notes?: string;
          sendWhatsapp?: boolean;
        };
        if (!body.soId?.trim()) {
          res.status(400).json({ error: 'Sales Order (SO) wajib dipilih terlebih dahulu.' });
          return;
        }
        const result = await store.createSalesInvoiceFromSalesOrder({
          soId: body.soId.trim(),
          invoiceDate: body.invoiceDate,
          dueDate: body.dueDate,
          notes: body.notes,
          actorUser: req.authUser!,
        });

        const bizSettingsForInv = await store.getBusinessSettings();
        if (body.sendWhatsapp !== false && bizSettingsForInv.waNotifyOnInvoice) {
          const cashBanks = await store.listCashBankAccounts();
          const waMessage = buildInvoiceWaMessage({
            customerName: result.salesInvoice.customerName,
            invoiceNumber: result.salesInvoice.invoiceNumber,
            invoiceDate: result.salesInvoice.invoiceDate,
            dueDate: result.salesInvoice.dueDate,
            productName: result.salesInvoice.items.map((i) => i.productName).join(', '),
            totalAmount: result.salesInvoice.totalAmount,
            paymentMethodsText: formatPaymentMethodsText(cashBanks),
            req,
            customTemplate: bizSettingsForInv.waInvoiceTemplate,
            businessName: bizSettingsForInv.businessName,
            businessWhatsapp: bizSettingsForInv.whatsapp,
          });

          const waResult = await dispatchFonnteWhatsApp({
            phone: result.salesInvoice.customerPhone,
            message: waMessage,
          });

          await store.addNotificationLog({
            recipientPhone: result.salesInvoice.customerPhone,
            recipientName: result.salesInvoice.customerName,
            eventType: 'order_created',
            invoiceNumber: result.salesInvoice.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
        }

        res.status(201).json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membuat Faktur & Invoice.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/sales-invoices/:id/verify-payment',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await store.verifySalesInvoicePayment(
          String(req.params.id),
          req.authUser!.name,
        );

        const waMessage = buildPaymentSuccessWaMessage({
          customerName: result.salesInvoice.customerName,
          invoiceNumber: result.salesInvoice.invoiceNumber,
          paymentDate: result.salesInvoice.paidAt,
          productName: result.salesInvoice.items.map((i) => i.productName).join(', '),
          amountPaid: result.salesInvoice.totalAmount,
          remainingAmount: 0,
          req,
        });

        const waResult = await dispatchFonnteWhatsApp({
          phone: result.salesInvoice.customerPhone,
          message: waMessage,
        });

        await store.addNotificationLog({
          recipientPhone: result.salesInvoice.customerPhone,
          recipientName: result.salesInvoice.customerName,
          eventType: 'payment_verified',
          invoiceNumber: result.salesInvoice.invoiceNumber,
          message: waMessage,
          deliveryMode: waResult.deliveryMode,
          status: waResult.status,
          providerResponse: waResult.providerResponse,
        });

        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran faktur.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/sales-invoices/:id/void',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as { reason?: string; sendWhatsapp?: boolean };
        const result = await store.voidSalesInvoice({
          invoiceId: String(req.params.id),
          reason: body.reason || '',
          actorUser: req.authUser!,
        });

        if (body.sendWhatsapp !== false && result.salesInvoice.customerPhone?.trim()) {
          const waMessage = buildOrderCancelledWaMessage({
            customerName: result.salesInvoice.customerName,
            invoiceNumber: result.salesInvoice.invoiceNumber,
            invoiceDate: result.salesInvoice.invoiceDate,
            productName: result.salesInvoice.items.map((i) => i.productName).join(', '),
            totalAmount: result.salesInvoice.totalAmount,
            cancelReason: result.salesInvoice.cancelReason,
            req,
          });
          const waResult = await dispatchFonnteWhatsApp({
            phone: result.salesInvoice.customerPhone,
            message: waMessage,
          });
          await store.addNotificationLog({
            recipientPhone: result.salesInvoice.customerPhone,
            recipientName: result.salesInvoice.customerName,
            eventType: 'order_completed',
            invoiceNumber: result.salesInvoice.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
        }

        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membatalkan Faktur & Invoice.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/sales-invoices/:id',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteSalesInvoice(String(req.params.id), req.authUser!);
        res.json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus Faktur & Invoice.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Pembayaran / Terima Pembayaran (DP, Cicilan, Lunas) ────────────────────
  app.get(
    '/api/payments',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const payments = await store.listInvoicePayments();
        res.json({ payments });
      } catch {
        res.status(500).json({ error: 'Gagal memuat riwayat penerimaan pembayaran.' });
      }
    },
  );

  app.post(
    '/api/payments',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          invoiceId?: string;
          paymentDate?: string;
          paymentType?: 'dp' | 'cicil' | 'lunas';
          paymentMethod?: string;
          amount?: number;
          notes?: string;
          sendWhatsapp?: boolean;
        };
        if (!body.invoiceId?.trim()) {
          res.status(400).json({ error: 'Faktur / Invoice wajib dipilih terlebih dahulu.' });
          return;
        }
        const paymentType = body.paymentType || 'lunas';
        const result = await store.recordInvoicePayment({
          invoiceId: body.invoiceId.trim(),
          paymentDate: body.paymentDate || new Date().toISOString().slice(0, 10),
          paymentType,
          paymentMethod: body.paymentMethod || 'Transfer BCA',
          amount: Number(body.amount || 0),
          notes: body.notes,
          actorUser: req.authUser!,
        });

        if (body.sendWhatsapp !== false) {
          const waMessage = buildPaymentSuccessWaMessage({
            customerName: result.payment.customerName,
            invoiceNumber: result.payment.invoiceNumber,
            paymentDate: result.payment.paymentDate,
            productName: result.salesInvoice.items.map((i) => i.productName).join(', '),
            amountPaid: result.payment.amount,
            remainingAmount: result.payment.remainingAfter,
            req,
          });

          const waResult = await dispatchFonnteWhatsApp({
            phone: result.payment.customerPhone,
            message: waMessage,
          });

          await store.addNotificationLog({
            recipientPhone: result.payment.customerPhone,
            recipientName: result.payment.customerName,
            eventType: result.payment.remainingAfter === 0 ? 'payment_verified' : 'payment_submitted',
            invoiceNumber: result.payment.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
        }

        res.status(201).json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menyimpan penerimaan pembayaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.put(
    '/api/payments/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          paymentDate?: string;
          paymentType?: 'dp' | 'cicil' | 'lunas';
          paymentMethod?: string;
          amount?: number;
          notes?: string;
        };
        const result = await store.updatePendingInvoicePayment(String(req.params.id), {
          paymentDate: body.paymentDate,
          paymentType: body.paymentType,
          paymentMethod: body.paymentMethod,
          amount: body.amount !== undefined ? Number(body.amount) : undefined,
          notes: body.notes,
          actorUser: req.authUser!,
        });
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal memperbarui data pembayaran pending.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/payments/:id/approve',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await store.approveInvoicePayment(String(req.params.id), req.authUser!);
        const sendWhatsapp = req.body?.sendWhatsapp !== false;
        const bizSettingsForPay = await store.getBusinessSettings();
        if (
          sendWhatsapp &&
          bizSettingsForPay.waNotifyOnPaymentApproved &&
          result.payment.customerPhone?.trim()
        ) {
          const waMessage = buildPaymentSuccessWaMessage({
            customerName: result.payment.customerName,
            invoiceNumber: result.payment.invoiceNumber,
            paymentDate: result.payment.paymentDate,
            productName: result.salesInvoice.items.map((i) => i.productName).join(', '),
            amountPaid: result.payment.amount,
            remainingAmount: result.payment.remainingAfter,
            req,
            customTemplate: bizSettingsForPay.waPaymentApprovedTemplate,
            businessName: bizSettingsForPay.businessName,
            businessWhatsapp: bizSettingsForPay.whatsapp,
          });
          const waResult = await dispatchFonnteWhatsApp({
            phone: result.payment.customerPhone,
            message: waMessage,
          });
          await store.addNotificationLog({
            recipientPhone: result.payment.customerPhone,
            recipientName: result.payment.customerName,
            eventType: result.payment.remainingAfter === 0 ? 'payment_verified' : 'payment_submitted',
            invoiceNumber: result.payment.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
        }
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menyetujui pembayaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/payments/:id/reject',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const reason = String(req.body?.reason || '').trim();
        const result = await store.rejectInvoicePayment(
          String(req.params.id),
          reason,
          req.authUser!,
        );
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menolak pembayaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/payments/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteInvoicePayment(String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membatalkan penerimaan pembayaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Kas & Bank (Metode Pembayaran Dashboard & Katalog) ─────────────────────
  app.get(
    '/api/cash-banks',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const accounts = await store.listCashBankAccounts();
        res.json({ accounts });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar Kas & Bank.' });
      }
    },
  );

  app.post(
    '/api/cash-banks',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          code?: string;
          name?: string;
          accountType?: CashBankAccountType;
          bankName?: string;
          bankLogoSlug?: string;
          accountNumber?: string;
          accountHolder?: string;
          instructions?: string;
          qrisImageUrl?: string;
          showInDashboard?: boolean;
          showInCatalog?: boolean;
          isActive?: boolean;
        };
        if (!body.name?.trim() || !body.bankName?.trim()) {
          res.status(400).json({ error: 'Nama metode pembayaran dan nama bank/penyedia wajib diisi.' });
          return;
        }
        const account = await store.createCashBankAccount({
          name: body.name,
          accountType: body.accountType || 'bank',
          bankName: body.bankName,
          bankLogoSlug: body.bankLogoSlug,
          accountNumber: body.accountNumber,
          accountHolder: body.accountHolder,
          instructions: body.instructions,
          qrisImageUrl: body.qrisImageUrl,
          showInDashboard: body.showInDashboard,
          showInCatalog: body.showInCatalog,
          isActive: body.isActive,
        });
        res.status(201).json({ account });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menambahkan Kas & Bank.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/cash-banks/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { code: _ignoredCode, ...rest } = (req.body || {}) as Partial<{
          code: string;
          name: string;
          accountType: CashBankAccountType;
          bankName: string;
          bankLogoSlug: string;
          accountNumber: string;
          accountHolder: string;
          instructions: string;
          qrisImageUrl: string;
          showInDashboard: boolean;
          showInCatalog: boolean;
          isActive: boolean;
        }>;
        const account = await store.updateCashBankAccount(String(req.params.id), rest);
        res.json({ account });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui Kas & Bank.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/cash-banks/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteCashBankAccount(String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus data Kas & Bank.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/orders/:id/verify-payment',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const order = await store.verifyOrderPayment(
          String(req.params.id),
          req.authUser!.name,
        );

        const waMessage = buildPaymentSuccessWaMessage({
          customerName: order.clientName,
          invoiceNumber: order.invoiceNumber,
          paymentDate: order.paidAt,
          productName: order.productName,
          amountPaid: order.totalAmount,
          remainingAmount: 0,
          req,
        });

        const waResult = await dispatchFonnteWhatsApp({
          phone: order.clientPhone,
          message: waMessage,
        });

        await store.addNotificationLog({
          recipientPhone: order.clientPhone,
          recipientName: order.clientName,
          eventType: 'payment_verified',
          invoiceNumber: order.invoiceNumber,
          message: waMessage,
          deliveryMode: waResult.deliveryMode,
          status: waResult.status,
          providerResponse: waResult.providerResponse,
        });

        res.json({ order });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memverifikasi pembayaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/orders/:id/status',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const status = req.body?.orderStatus as OrderStatus;
        const allowed: OrderStatus[] = [
          'menunggu_bayar',
          'verifikasi_bayar',
          'diproses',
          'selesai',
          'dibatalkan',
        ];
        if (!allowed.includes(status)) {
          res.status(400).json({ error: 'Status order tidak valid.' });
          return;
        }
        const order = await store.updateOrderStatus(String(req.params.id), status);

        if (status === 'selesai') {
          const waMessage = [
            `Halo *${order.clientName}*,`,
            `Pesanan *${order.productName}* (*#${order.invoiceNumber}*) telah selesai dikerjakan. Terima kasih telah mempercayakan kebutuhan Anda kepada *Media Creative Digital*.`,
            ``,
            `Info & Layanan:`,
            CS_INFO_PHONE,
          ].join('\n');
          const waResult = await dispatchFonnteWhatsApp({
            phone: order.clientPhone,
            message: waMessage,
          });
          await store.addNotificationLog({
            recipientPhone: order.clientPhone,
            recipientName: order.clientName,
            eventType: 'order_completed',
            invoiceNumber: order.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
        } else if (status === 'dibatalkan') {
          const waMessage = buildOrderCancelledWaMessage({
            customerName: order.clientName,
            invoiceNumber: order.invoiceNumber,
            invoiceDate: order.createdAt,
            productName: order.productName,
            totalAmount: order.totalAmount,
            req,
          });
          const waResult = await dispatchFonnteWhatsApp({
            phone: order.clientPhone,
            message: waMessage,
          });
          await store.addNotificationLog({
            recipientPhone: order.clientPhone,
            recipientName: order.clientName,
            eventType: 'order_completed',
            invoiceNumber: order.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
        }

        res.json({ order });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui status pesanan.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Finance, Costs & Per-Line P&L Reports ──────────────────────────────────
  app.get(
    '/api/finance/report',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const month = String(req.query.month || 'all');
        const report = await store.getFinanceReport(month);
        res.json({ report });
      } catch {
        res.status(500).json({ error: 'Gagal menghitung laporan keuangan.' });
      }
    },
  );

  app.get(
    '/api/finance/costs',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const costs = await store.listCosts();
        res.json({ costs });
      } catch {
        res.status(500).json({ error: 'Gagal memuat data biaya.' });
      }
    },
  );

  app.post(
    '/api/finance/costs',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          businessLineKey: BusinessLineKey | 'holding';
          orderId?: string;
          category: CostCategory;
          title: string;
          amount: number;
          expenseDate: string;
          notes?: string;
          cashBankAccountId?: string;
          proofUrl?: string;
        };
        if (!body.businessLineKey || !body.title?.trim() || !body.amount || !body.expenseDate) {
          res.status(400).json({ error: 'Lini bisnis, judul pengeluaran, nominal, dan tanggal wajib diisi.' });
          return;
        }
        const cost = await store.createCost({
          businessLineKey: body.businessLineKey,
          orderId: body.orderId || undefined,
          category: body.category || 'operasional',
          title: body.title,
          amount: Number(body.amount),
          expenseDate: body.expenseDate,
          notes: body.notes || '',
          cashBankAccountId: body.cashBankAccountId || undefined,
          proofUrl: body.proofUrl || undefined,
          recordedBy: req.authUser!.name,
          actorRole: req.authUser!.role,
        });
        res.status(201).json({ cost });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menyimpan catatan pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/finance/costs/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cost = await store.updateCost(String(req.params.id), req.body, req.authUser!);
        res.json({ cost });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui catatan pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/finance/costs/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteCost(String(req.params.id));
        res.json({ ok: true });
      } catch {
        res.status(400).json({ error: 'Gagal menghapus catatan biaya.' });
      }
    },
  );

  // ── Expense Transactions (Repeater & Approval Workflow) ────────────────────
  app.get(
    '/api/finance/expense-transactions',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const expenseTransactions = await store.listExpenseTransactions();
        res.json({ expenseTransactions });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar transaksi pengeluaran.' });
      }
    },
  );

  app.get(
    '/api/finance/expense-transactions/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const tx = await store.getExpenseTransactionById(String(req.params.id));
        if (!tx) {
          res.status(404).json({ error: 'Transaksi pengeluaran tidak ditemukan.' });
          return;
        }
        res.json({ expenseTransaction: tx });
      } catch {
        res.status(500).json({ error: 'Gagal memuat detail transaksi pengeluaran.' });
      }
    },
  );

  app.post(
    '/api/finance/expense-transactions',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          transactionDate?: string;
          notes?: string;
          items: Array<{
            userName: string;
            category: CostCategory;
            activity: string;
            businessLineKey: BusinessLineKey | 'holding';
            cashBankAccountId?: string;
            amount: number;
            notes?: string;
            purchaseDate?: string;
            vehiclePlate?: string;
            fuelLiters?: number;
            proofUrl?: string;
          }>;
        };

        if (!Array.isArray(body.items) || body.items.length === 0) {
          res.status(400).json({ error: 'Minimal harus ada 1 baris pengeluaran.' });
          return;
        }

        const tx = await store.createExpenseTransaction({
          transactionDate: body.transactionDate,
          notes: body.notes,
          items: body.items,
          recordedBy: req.authUser!.name,
          actorRole: req.authUser!.role,
        });

        // Also fetch updated cash accounts if any was affected (though initial status is pending)
        const cashBankAccounts = await store.listCashBankAccounts();

        res.status(201).json({ expenseTransaction: tx, cashBankAccounts });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membuat transaksi pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/finance/expense-transactions/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const tx = await store.updateExpenseTransaction(
          String(req.params.id),
          req.body,
          req.authUser!,
        );
        const cashBankAccounts = await store.listCashBankAccounts();
        res.json({ expenseTransaction: tx, cashBankAccounts });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui transaksi pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/finance/expense-transactions/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteExpenseTransaction(String(req.params.id));
        const cashBankAccounts = await store.listCashBankAccounts();
        res.json({ ok: true, cashBankAccounts });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus transaksi pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Expense Categories (Jenis Pengeluaran — Super Admin Master) ───────────
  app.get(
    '/api/finance/expense-categories',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const expenseCategories = await store.listExpenseCategories();
        res.json({ expenseCategories });
      } catch {
        res.status(500).json({ error: 'Gagal memuat master jenis pengeluaran.' });
      }
    },
  );

  app.post(
    '/api/finance/expense-categories',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          name?: string;
          key?: string;
          description?: string;
          requiresVehicleDetails?: boolean;
          isActive?: boolean;
        };
        const expenseCategory = await store.createExpenseCategory({
          name: body.name || '',
          key: body.key,
          description: body.description,
          requiresVehicleDetails: body.requiresVehicleDetails,
          isActive: body.isActive,
        });
        res.status(201).json({ expenseCategory });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menambahkan jenis pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/finance/expense-categories/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const expenseCategory = await store.updateExpenseCategory(
          String(req.params.id),
          req.body,
        );
        res.json({ expenseCategory });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal memperbarui jenis pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/finance/expense-categories/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteExpenseCategory(String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menghapus jenis pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Expense Activities (Aktivitas Pengeluaran — Super Admin Master) ────────
  app.get(
    '/api/finance/expense-activities',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const expenseActivities = await store.listExpenseActivities();
        res.json({ expenseActivities });
      } catch {
        res.status(500).json({ error: 'Gagal memuat master aktivitas pengeluaran.' });
      }
    },
  );

  app.post(
    '/api/finance/expense-activities',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          title?: string;
          categoryKey?: string;
          hint?: string;
          isActive?: boolean;
        };
        const expenseActivity = await store.createExpenseActivity({
          title: body.title || '',
          categoryKey: body.categoryKey || '',
          hint: body.hint,
          isActive: body.isActive,
        });
        res.status(201).json({ expenseActivity });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menambahkan aktivitas pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/finance/expense-activities/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const expenseActivity = await store.updateExpenseActivity(
          String(req.params.id),
          req.body,
        );
        res.json({ expenseActivity });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal memperbarui aktivitas pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/finance/expense-activities/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteExpenseActivity(String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menghapus aktivitas pengeluaran.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Sales Targets (Per Business Line & Month) ────────────────────────────
  app.get(
    '/api/sales-targets',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const targets = await store.listSalesTargets();
        res.json({ targets });
      } catch {
        res.status(500).json({ error: 'Gagal memuat data target penjualan.' });
      }
    },
  );

  app.put(
    '/api/sales-targets',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          periodMonth?: string;
          items?: Array<{
            businessLineKey: BusinessLineKey;
            targetRevenue: number;
            targetOrders?: number;
            notes?: string;
          }>;
        };
        if (!body.periodMonth?.trim() || !Array.isArray(body.items)) {
          res.status(400).json({ error: 'Periode bulan dan daftar target lini bisnis wajib diisi.' });
          return;
        }
        const targets = await store.upsertSalesTargetsForPeriod({
          periodMonth: body.periodMonth.trim(),
          items: body.items,
          actorUser: req.authUser!,
        });
        res.json({ targets });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menyimpan target penjualan.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Partner Commissions ────────────────────────────────────────────────────
  app.get(
    '/api/commissions',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const commissions = await store.listCommissionsForUser(req.authUser!);
        res.json({ commissions });
      } catch {
        res.status(500).json({ error: 'Gagal memuat data komisi.' });
      }
    },
  );

  app.patch(
    '/api/commissions/:id/pay',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const commission = await store.markCommissionPaid(String(req.params.id));
        res.json({ commission });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui pencairan komisi.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/commissions/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body ?? {};
        const commission = await store.updateCommission(
          String(req.params.id),
          {
            orderTotal: body.orderTotal !== undefined ? Number(body.orderTotal) : undefined,
            commissionPct:
              body.commissionPct !== undefined ? Number(body.commissionPct) : undefined,
            commissionAmount:
              body.commissionAmount !== undefined ? Number(body.commissionAmount) : undefined,
            resellerName:
              typeof body.resellerName === 'string' ? body.resellerName : undefined,
            resellerCode:
              typeof body.resellerCode === 'string' ? body.resellerCode : undefined,
            status:
              body.status === 'approved' || body.status === 'paid' ? body.status : undefined,
          },
          req.authUser!,
        );
        res.json({ commission });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui data komisi.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/commissions/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteCommission(String(req.params.id), req.authUser!);
        res.json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menghapus data komisi.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.get(
    '/api/commission-payouts',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const payouts = await store.listCommissionPayoutsForUser(req.authUser!);
        res.json({ payouts });
      } catch {
        res.status(500).json({ error: 'Gagal memuat data pengajuan pencairan komisi.' });
      }
    },
  );

  app.patch(
    '/api/commissions/:id/saving-mode',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const mode = req.body?.savingMode === 'saved' ? 'saved' : 'saved';
        const commission = await store.setCommissionSavingMode(
          String(req.params.id),
          mode,
          req.authUser!,
        );
        res.json({ commission });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui mode tabungan komisi.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/commission-payouts',
    requireAuth,
    requireRole(['super_admin', 'admin', 'partner_group', 'partner']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const commissionIds = Array.isArray(req.body?.commissionIds)
          ? (req.body.commissionIds as unknown[]).map((id) => String(id || '').trim()).filter(Boolean)
          : [];
        const bankAccountInfo =
          typeof req.body?.bankAccountInfo === 'string' ? req.body.bankAccountInfo : undefined;
        const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;

        const payout = await store.createCommissionPayoutRequest({
          commissionIds,
          bankAccountInfo,
          notes,
          actorUser: req.authUser!,
        });
        res.status(201).json({ payout });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal mengajukan pencairan komisi Partner Grup.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/commission-payouts/:id/approve',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const cashBankAccountId = String(req.body?.cashBankAccountId || '').trim();
        const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;
        const transferProofUrl =
          typeof req.body?.transferProofUrl === 'string'
            ? req.body.transferProofUrl
            : typeof req.body?.proofUrl === 'string'
              ? req.body.proofUrl
              : undefined;
        const result = await store.approveCommissionPayoutRequest(String(req.params.id), {
          cashBankAccountId,
          notes,
          transferProofUrl,
          actorUser: req.authUser!,
        });
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menyetujui pencairan komisi Partner Grup.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/commission-payouts/:id/reject',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
        const result = await store.rejectCommissionPayoutRequest(String(req.params.id), {
          reason,
          actorUser: req.authUser!,
        });
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menolak pengajuan pencairan komisi.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── Media Manager (Cloudflare R2 + Local Fallback) ─────────────────────────
  app.get(
    '/api/media',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const assets = await store.listMediaAssets();
        res.json({ assets });
      } catch {
        res.status(500).json({ error: 'Gagal memuat pustaka media.' });
      }
    },
  );

  app.post(
    '/api/media/upload',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'File wajib dipilih.' });
          return;
        }
        const scopeRaw = String(req.body?.scope || 'product');
        const scope =
          scopeRaw === 'payment_proof' || scopeRaw === 'brand' ? scopeRaw : 'product';
        const variantRaw = String(req.body?.variant || 'default');
        const variant =
          variantRaw === 'qris' || variantRaw === 'payment_proof' ? variantRaw : 'default';

        const uploaded = await uploadMediaFile({
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          scope,
          variant,
        });

        if (!uploaded?.url) {
          res.status(500).json({ error: 'Server gagal menghasilkan URL file yang diunggah.' });
          return;
        }

        const asset = await store.addMediaAsset({
          fileName: uploaded.fileName,
          originalName: req.file.originalname,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          url: uploaded.url,
          storageProvider: uploaded.storageProvider,
          scope,
          uploadedBy: req.authUser!.name,
        });

        res.status(201).json({
          asset,
          url: asset.url,
          convertedToWebp: uploaded.convertedToWebp,
          fallbackUsed: uploaded.fallbackUsed,
        });
      } catch (err) {
        let message = err instanceof Error ? err.message : 'Gagal mengunggah media.';
        if (message.includes('Invalid URL')) {
          message = 'Format URL penyimpanan storage tidak valid. Mohon periksa variabel lingkungan R2/Supabase di dashboard.';
        }
        res.status(400).json({ error: message });
      }
    },
  );

  app.get('/api/media/file/:filename', (req: Request, res: Response) => {
    const cleanName = path.basename(String(req.params.filename || ''));
    const resolved = path.resolve(UPLOADS_DIR, cleanName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File tidak ditemukan.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const ext = path.extname(cleanName).toLowerCase();
    if (ext === '.webp') res.type('image/webp');
    else if (ext === '.heic') res.type('image/heic');
    else if (ext === '.heif') res.type('image/heif');
    else if (ext === '.avif') res.type('image/avif');
    else if (ext === '.pdf') {
      res.type('application/pdf');
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    res.sendFile(resolved);
  });

  app.get('/api/media/r2/*', async (req: Request, res: Response) => {
    try {
      const rawKey = String(req.params[0] || '').replace(/^\/+/, '');
      if (!rawKey || rawKey.includes('..') || rawKey.includes('\\')) {
        res.status(400).json({ error: 'Key media tidak valid.' });
        return;
      }

      const result = await getR2ObjectStream(rawKey);
      if (!result || !result.stream) {
        res.status(404).json({ error: 'File media tidak ditemukan.' });
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

      const ext = path.extname(rawKey).toLowerCase();
      let contentType = result.contentType || '';
      if (!contentType) {
        if (ext === '.webp') contentType = 'image/webp';
        else if (ext === '.png') contentType = 'image/png';
        else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
        else if (ext === '.gif') contentType = 'image/gif';
        else if (ext === '.avif') contentType = 'image/avif';
        else if (ext === '.heic') contentType = 'image/heic';
        else if (ext === '.heif') contentType = 'image/heif';
        else if (ext === '.pdf') contentType = 'application/pdf';
        else contentType = 'application/octet-stream';
      }
      res.type(contentType);
      if (contentType === 'application/pdf' || ext === '.pdf') {
        res.setHeader('Content-Security-Policy', 'sandbox');
      }
      if (typeof result.contentLength === 'number') {
        res.setHeader('Content-Length', String(result.contentLength));
      }
      if (result.etag) {
        res.setHeader('ETag', result.etag);
      }

      const body = result.stream as {
        pipe?: (dest: Response) => void;
        on?: (event: string, listener: (err: unknown) => void) => void;
        transformToByteArray?: () => Promise<Uint8Array>;
      };

      if (Buffer.isBuffer(result.stream)) {
        res.send(result.stream);
        return;
      }

      if (typeof body.pipe === 'function') {
        body.on?.('error', () => {
          if (!res.headersSent) {
            res.status(502).json({ error: 'Gagal membaca stream file media.' });
          } else {
            res.end();
          }
        });
        body.pipe(res);
        return;
      }

      if (typeof body.transformToByteArray === 'function') {
        const bytes = await body.transformToByteArray();
        res.send(Buffer.from(bytes));
        return;
      }

      res.status(500).json({ error: 'Format stream media tidak didukung.' });
    } catch {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Gagal memuat file media.' });
      }
    }
  });

  // ── Fonnte WhatsApp Notification Logs ──────────────────────────────────────
  app.get(
    '/api/notifications',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const logs = await store.listNotificationLogs();
        res.json({ logs });
      } catch {
        res.status(500).json({ error: 'Gagal memuat log notifikasi WhatsApp.' });
      }
    },
  );

  app.post(
    '/api/notifications/send',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          phone?: string;
          recipientName?: string;
          message?: string;
          invoiceNumber?: string;
        };
        if (!body.phone?.trim() || !body.message?.trim()) {
          res.status(400).json({ error: 'Nomor WhatsApp tujuan dan isi pesan wajib diisi.' });
          return;
        }

        const targetPhone = normalizeIndoPhone(body.phone);
        const result = await dispatchFonnteWhatsApp({
          phone: targetPhone,
          message: body.message.trim(),
        });

        const log = await store.addNotificationLog({
          recipientPhone: targetPhone,
          recipientName: body.recipientName?.trim() || 'Penerima',
          eventType: 'manual_test',
          invoiceNumber: body.invoiceNumber?.trim() || undefined,
          message: body.message.trim(),
          deliveryMode: result.deliveryMode,
          status: result.status,
          providerResponse: result.providerResponse,
        });

        res.status(201).json({ log });
      } catch {
        res.status(500).json({ error: 'Gagal mengirim notifikasi WhatsApp.' });
      }
    },
  );

  // ── Wilayah Indonesia v2 Proxy + Cache ─────────────────────────────────────
  const WILAYAH_BASE = 'https://www.emsifa.com/api-wilayah-indonesia/v2';
  const wilayahCache = new Map<string, unknown>();

  async function fetchWilayahJson(subPath: string): Promise<unknown> {
    const cached = wilayahCache.get(subPath);
    if (cached) return cached;
    const response = await fetch(`${WILAYAH_BASE}${subPath}`);
    if (!response.ok) {
      throw new Error(`Gagal memuat data wilayah (${response.status}).`);
    }
    const json = (await response.json()) as { data?: unknown };
    const payload = json?.data ?? [];
    wilayahCache.set(subPath, payload);
    return payload;
  }

  const isValidWilayahCode = (val: string) => /^[0-9]+(\.[0-9]+)*$/.test(val) && val.length <= 20;

  app.get('/api/wilayah/provinces', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const data = await fetchWilayahJson('/provinces.json');
      res.json({ data });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengambil daftar provinsi.',
      });
    }
  });

  app.get(
    '/api/wilayah/regencies/:provinceId',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const provinceId = String(req.params.provinceId || '').trim();
      if (!isValidWilayahCode(provinceId)) {
        res.status(400).json({ error: 'Kode provinsi tidak valid.' });
        return;
      }
      try {
        const data = await fetchWilayahJson(`/regencies/${provinceId}.json`);
        res.json({ data });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Gagal mengambil daftar kabupaten/kota.',
        });
      }
    },
  );

  app.get(
    '/api/wilayah/districts/:regencyId',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const regencyId = String(req.params.regencyId || '').trim();
      if (!isValidWilayahCode(regencyId)) {
        res.status(400).json({ error: 'Kode kabupaten/kota tidak valid.' });
        return;
      }
      try {
        const data = await fetchWilayahJson(`/districts/${regencyId}.json`);
        res.json({ data });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Gagal mengambil daftar kecamatan.',
        });
      }
    },
  );

  app.get(
    '/api/wilayah/villages/:districtId',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const districtId = String(req.params.districtId || '').trim();
      if (!isValidWilayahCode(districtId)) {
        res.status(400).json({ error: 'Kode kecamatan tidak valid.' });
        return;
      }
      try {
        const data = await fetchWilayahJson(`/villages/${districtId}.json`);
        res.json({ data });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Gagal mengambil daftar kelurahan/desa.',
        });
      }
    },
  );

  // ── Business Lines (Lini Bisnis) Management ───────────────────────────────
  app.get('/api/business-lines', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const businessLines = await store.listBusinessLines();
      res.json({ businessLines });
    } catch {
      res.status(500).json({ error: 'Gagal memuat daftar Lini Bisnis.' });
    }
  });

  const isSafeHomepageImageUrl = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed) return true;
    if (trimmed.length > 1000) return false;
    if (trimmed.startsWith('/')) {
      if (trimmed.startsWith('//') || trimmed.includes('..') || trimmed.includes('\\')) return false;
      return (
        trimmed.startsWith('/src/assets/') ||
        trimmed.startsWith('/api/media/file/') ||
        trimmed.startsWith('/api/media/r2/')
      );
    }
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  };

  app.post(
    '/api/business-lines',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          name?: string;
          key?: string;
          tagline?: string;
          invoicePrefix?: string;
          targetMarginPct?: number;
          description?: string;
          logoUrl?: unknown;
        };
        if (!body.name?.trim()) {
          res.status(400).json({ error: 'Nama Lini Bisnis wajib diisi.' });
          return;
        }
        let cleanLogoUrl: string | undefined;
        if (body.logoUrl !== undefined) {
          if (typeof body.logoUrl !== 'string' || !isSafeHomepageImageUrl(body.logoUrl)) {
            res.status(400).json({
              error:
                'URL logo harus berupa hasil unggahan media, path aset lokal (/src/assets/...), atau tautan https:// / http:// yang valid.',
            });
            return;
          }
          cleanLogoUrl = body.logoUrl.trim();
        }
        const businessLine = await store.createBusinessLine({
          name: body.name,
          key: body.key,
          tagline: body.tagline,
          invoicePrefix: body.invoicePrefix,
          targetMarginPct: body.targetMarginPct,
          description: body.description,
          logoUrl: cleanLogoUrl,
        });
        res.status(201).json({ businessLine });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal membuat Lini Bisnis.',
        });
      }
    },
  );

  app.patch(
    '/api/business-lines/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as {
          name?: string;
          tagline?: string;
          invoicePrefix?: string;
          targetMarginPct?: number;
          description?: string;
          logoUrl?: unknown;
        };
        const patchPayload: {
          name?: string;
          tagline?: string;
          invoicePrefix?: string;
          targetMarginPct?: number;
          description?: string;
          logoUrl?: string;
        } = {
          name: body.name,
          tagline: body.tagline,
          invoicePrefix: body.invoicePrefix,
          targetMarginPct: body.targetMarginPct,
          description: body.description,
        };
        if (body.logoUrl !== undefined) {
          if (typeof body.logoUrl !== 'string' || !isSafeHomepageImageUrl(body.logoUrl)) {
            res.status(400).json({
              error:
                'URL logo harus berupa hasil unggahan media, path aset lokal (/src/assets/...), atau tautan https:// / http:// yang valid.',
            });
            return;
          }
          patchPayload.logoUrl = body.logoUrl.trim();
        }
        const businessLine = await store.updateBusinessLine(String(req.params.id), patchPayload);
        res.json({ businessLine });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memperbarui Lini Bisnis.',
        });
      }
    },
  );

  app.delete(
    '/api/business-lines/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteBusinessLine(String(req.params.id));
        res.json({ success: true });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menghapus Lini Bisnis.',
        });
      }
    },
  );

  // ── Product Categories (Kategori Produk) Management ──────────────────────
  app.get('/api/product-categories', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const categories = await store.listProductCategories();
      res.json({ categories });
    } catch {
      res.status(500).json({ error: 'Gagal memuat daftar Kategori Produk.' });
    }
  });

  app.post(
    '/api/product-categories',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          name?: string;
          businessLineKey?: string;
          description?: string;
          isActive?: boolean;
        };
        if (!body.name?.trim()) {
          res.status(400).json({ error: 'Nama Kategori wajib diisi.' });
          return;
        }
        const category = await store.createProductCategory({
          name: body.name,
          businessLineKey: body.businessLineKey,
          description: body.description,
          isActive: body.isActive,
        });
        res.status(201).json({ category });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal membuat Kategori Produk.',
        });
      }
    },
  );

  app.patch(
    '/api/product-categories/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const category = await store.updateProductCategory(String(req.params.id), req.body);
        res.json({ category });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal memperbarui Kategori Produk.',
        });
      }
    },
  );

  app.delete(
    '/api/product-categories/:id',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        await store.deleteProductCategory(String(req.params.id));
        res.json({ success: true });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal menghapus Kategori Produk.',
        });
      }
    },
  );

  // ── User & Role Management (Super Admin) ───────────────────────────────────
  app.get(
    '/api/users',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const users = await store.listUsers();
        res.json({ users });
      } catch {
        res.status(500).json({ error: 'Gagal memuat daftar pengguna.' });
      }
    },
  );

  app.post(
    '/api/users',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body as {
          name?: string;
          email?: string;
          phone?: string;
          role?: UserRole;
          password?: string;
          birthPlace?: string;
          birthDate?: string;
          address?: Partial<UserAddress>;
          marketBusinessLineKeys?: BusinessLineKey[];
          discountSetting?: Partial<UserDiscountRule>;
          marketDiscounts?: Record<string, Partial<UserDiscountRule>>;
          partnerCode?: string;
          commissionRatePct?: number;
          isGroupLeader?: boolean;
          parentPartnerCode?: string;
          parentPartnerId?: string;
          resellerCashbackPct?: number;
          subResellerIds?: string[];
        };
        const allowedRoles: UserRole[] = ['super_admin', 'admin', 'partner_group', 'partner', 'client'];
        if (
          !body.name?.trim() ||
          !body.email?.trim() ||
          !body.role ||
          !allowedRoles.includes(body.role) ||
          !body.password ||
          body.password.length < 6
        ) {
          res.status(400).json({
            error: 'Nama, email, role, dan kata sandi minimal 6 karakter wajib diisi.',
          });
          return;
        }
        const user = await store.createUser({
          name: body.name,
          email: body.email,
          phone: normalizeIndoPhone(body.phone || '6281100000000'),
          role: body.role,
          password: body.password,
          birthPlace: body.birthPlace,
          birthDate: body.birthDate,
          address: body.address,
          marketBusinessLineKeys: body.marketBusinessLineKeys,
          discountSetting: body.discountSetting,
          marketDiscounts: body.marketDiscounts,
          partnerCode: body.partnerCode,
          commissionRatePct: body.commissionRatePct,
          isGroupLeader: body.isGroupLeader,
          parentPartnerCode: body.parentPartnerCode,
          parentPartnerId: body.parentPartnerId,
          resellerCashbackPct: body.resellerCashbackPct,
          subResellerIds: Array.isArray(body.subResellerIds) ? body.subResellerIds : undefined,
        });
        res.status(201).json({ user });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal membuat akun pengguna.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/users/:id',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const rawBody = (req.body || {}) as {
          name?: string;
          email?: string;
          phone?: string;
          role?: UserRole;
          isActive?: boolean;
          birthPlace?: string;
          birthDate?: string;
          address?: Partial<UserAddress>;
          marketBusinessLineKeys?: BusinessLineKey[];
          discountSetting?: Partial<UserDiscountRule>;
          marketDiscounts?: Record<string, Partial<UserDiscountRule>>;
          commissionRatePct?: number;
          partnerCode?: string;
          isGroupLeader?: boolean;
          parentPartnerCode?: string;
          parentPartnerId?: string;
          resellerCashbackPct?: number;
          subResellerIds?: string[];
          newPassword?: string;
        };
        const allowedRoles: UserRole[] = ['super_admin', 'admin', 'partner_group', 'partner', 'client'];
        if (rawBody.role !== undefined && !allowedRoles.includes(rawBody.role)) {
          res.status(400).json({ error: 'Role pengguna tidak valid.' });
          return;
        }
        const normalizedPatch = {
          name: typeof rawBody.name === 'string' ? rawBody.name : undefined,
          email: typeof rawBody.email === 'string' ? rawBody.email : undefined,
          phone:
            typeof rawBody.phone === 'string' && rawBody.phone.trim()
              ? normalizeIndoPhone(rawBody.phone)
              : undefined,
          role: rawBody.role,
          isActive: typeof rawBody.isActive === 'boolean' ? rawBody.isActive : undefined,
          birthPlace: typeof rawBody.birthPlace === 'string' ? rawBody.birthPlace : undefined,
          birthDate: typeof rawBody.birthDate === 'string' ? rawBody.birthDate : undefined,
          address: rawBody.address,
          marketBusinessLineKeys: Array.isArray(rawBody.marketBusinessLineKeys)
            ? rawBody.marketBusinessLineKeys
            : undefined,
          discountSetting: rawBody.discountSetting,
          marketDiscounts: rawBody.marketDiscounts,
          commissionRatePct:
            typeof rawBody.commissionRatePct === 'number'
              ? rawBody.commissionRatePct
              : undefined,
          partnerCode: typeof rawBody.partnerCode === 'string' ? rawBody.partnerCode : undefined,
          isGroupLeader:
            typeof rawBody.isGroupLeader === 'boolean' ? rawBody.isGroupLeader : undefined,
          parentPartnerCode:
            typeof rawBody.parentPartnerCode === 'string' ? rawBody.parentPartnerCode : undefined,
          parentPartnerId:
            typeof rawBody.parentPartnerId === 'string' ? rawBody.parentPartnerId : undefined,
          resellerCashbackPct:
            typeof rawBody.resellerCashbackPct === 'number'
              ? rawBody.resellerCashbackPct
              : undefined,
          subResellerIds: Array.isArray(rawBody.subResellerIds)
            ? rawBody.subResellerIds
            : undefined,
          newPassword:
            typeof rawBody.newPassword === 'string' && rawBody.newPassword.trim().length >= 6
              ? rawBody.newPassword
              : undefined,
        };
        const user = await store.updateUser(String(req.params.id), normalizedPatch);
        res.json({ user });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memperbarui pengguna.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/users/import',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as {
          rows?: Array<{
            name?: string;
            email?: string;
            phone?: string;
            role?: string;
            isActive?: boolean;
            password?: string;
            birthPlace?: string;
            birthDate?: string;
            address?: Partial<UserAddress>;
            marketBusinessLineKeys?: string[];
            discountSetting?: Partial<UserDiscountRule>;
            marketDiscounts?: Record<string, Partial<UserDiscountRule>>;
            partnerCode?: string;
            commissionRatePct?: number;
          }>;
          mode?: 'upsert' | 'create_only';
          defaultPassword?: string;
        };

        if (!Array.isArray(body.rows) || body.rows.length === 0) {
          res.status(400).json({ error: 'Data pengguna untuk diimpor kosong.' });
          return;
        }
        if (body.rows.length > 1000) {
          res.status(400).json({ error: 'Maksimal 1.000 baris pengguna per proses import.' });
          return;
        }

        const sanitizedRows = body.rows.map((r) => ({
          ...r,
          phone: typeof r.phone === 'string' && r.phone.trim() ? normalizeIndoPhone(r.phone) : undefined,
        }));

        const summary = await store.importUsersBatch({
          rows: sanitizedRows,
          mode: body.mode === 'create_only' ? 'create_only' : 'upsert',
          defaultPassword: body.defaultPassword,
          actorUserId: req.authUser!.id,
        });

        res.json({ ok: true, ...summary });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal memproses import pengguna & role.';
        res.status(400).json({ error: message });
      }
    },
  );

  // ── WordPress Queinvite Partner Realtime Webhooks ──────────────────────────
  interface WpWebhookLogEntry {
    id: string;
    at: string;
    statusCode: number;
    outcome: 'created' | 'duplicate' | 'skipped' | 'error';
    postId?: string;
    postType?: string;
    postTitle?: string;
    authorEmail?: string;
    soNumber?: string;
    invoiceNumber?: string;
    message: string;
  }
  const wpWebhookLogs: WpWebhookLogEntry[] = [];
  const pushWpWebhookLog = (entry: Omit<WpWebhookLogEntry, 'id' | 'at'>) => {
    wpWebhookLogs.unshift({
      id: `wpl-${crypto.randomUUID().slice(0, 8)}`,
      at: new Date().toISOString(),
      ...entry,
    });
    if (wpWebhookLogs.length > 30) {
      wpWebhookLogs.length = 30;
    }
    const summary = `[WP Webhook] ${entry.statusCode} ${entry.outcome} post=#${entry.postId || '-'} type=${entry.postType || '-'} author=${entry.authorEmail || '-'} — ${entry.message}`;
    if (entry.outcome === 'error') {
      console.warn(summary);
    } else {
      console.info(summary);
    }
  };

  app.get(
    '/api/integrations/wordpress/logs',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({ logs: wpWebhookLogs });
    },
  );

  const verifyWpWebhookSecret = (req: Request, res: Response): boolean => {
    const expectedSecret = process.env.WP_WEBHOOK_SECRET?.trim() || '';
    if (!expectedSecret) {
      const msg = 'WP_WEBHOOK_SECRET belum dikonfigurasi di server.';
      if (req.path.includes('/queinvite')) {
        pushWpWebhookLog({ statusCode: 503, outcome: 'error', message: msg });
      }
      res.status(503).json({
        error: msg,
      });
      return false;
    }

    const headerSecret = req.header('x-webhook-secret')?.trim() || '';
    const authHeader = req.header('authorization')?.trim() || '';
    const bearerSecret = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const providedSecret = headerSecret || bearerSecret;

    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    const providedBuf = Buffer.from(providedSecret, 'utf8');
    if (
      !providedSecret ||
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      const msg = providedSecret
        ? 'Header X-Webhook-Secret tidak cocok dengan WP_WEBHOOK_SECRET server.'
        : 'Header X-Webhook-Secret tidak terkirim.';
      if (req.path.includes('/queinvite')) {
        pushWpWebhookLog({ statusCode: 401, outcome: 'error', message: msg });
      }
      res.status(401).json({ error: 'Webhook secret tidak valid.' });
      return false;
    }
    return true;
  };

  app.post('/api/webhooks/wordpress/queinvite', async (req: Request, res: Response) => {
    if (!verifyWpWebhookSecret(req, res)) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const asStr = (val: unknown, maxLen = 300): string => {
      if (typeof val === 'number' && Number.isFinite(val)) return String(val).slice(0, maxLen);
      if (typeof val === 'string') return val.trim().slice(0, maxLen);
      return '';
    };
    const postType = asStr(body.post_type ?? body.postType, 80);
    const wpPostId = asStr(body.post_id ?? body.wpPostId ?? body.id, 80);
    const postTitle = asStr(body.post_title ?? body.title ?? body.clientName, 200);
    const authorEmail = asStr(body.author_email ?? body.authorEmail, 200);

    try {
      const postStatus = asStr(body.post_status ?? body.status, 40).toLowerCase();
      if (postStatus && postStatus !== 'publish') {
        const msg = `post_status "${postStatus}" diabaikan (hanya "publish" yang diproses).`;
        pushWpWebhookLog({
          statusCode: 200,
          outcome: 'skipped',
          postId: wpPostId || undefined,
          postType: postType || undefined,
          postTitle: postTitle || undefined,
          authorEmail: authorEmail || undefined,
          message: msg,
        });
        res.status(200).json({
          skipped: true,
          reason: msg,
        });
        return;
      }

      const postUrl = asStr(body.post_url ?? body.permalink ?? body.wpPostUrl, 500);
      const postDate = asStr(body.post_date ?? body.soDate, 40);
      const authorUsername = asStr(body.author_username ?? body.authorUsername, 120);
      const partnerCode = asStr(body.partner_code ?? body.partnerCode, 60);

      const toStrArray = (val: unknown): string[] => {
        if (Array.isArray(val)) {
          return val
            .map((v) => asStr(v, 100))
            .filter(Boolean)
            .slice(0, 20);
        }
        if (typeof val === 'string') {
          return val
            .split(',')
            .map((v) => v.trim().slice(0, 100))
            .filter(Boolean)
            .slice(0, 20);
        }
        return [];
      };
      const rawCategoryNames = toStrArray(body.post_categories ?? body.categories ?? body.category);
      const rawCategorySlugs = toStrArray(body.post_category_slugs ?? body.category_slugs);
      const postCategories = [...rawCategoryNames, ...rawCategorySlugs].filter(
        (v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx,
      );

      const normalizeCat = (v: string) =>
        v
          .toLowerCase()
          .replace(/[-_]+/g, ' ')
          .replace(/[^a-z0-9\s]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      const IGNORED_WP_CATEGORIES = new Set(['salespage', 'sales page', 'tema undangan', 'demo']);
      const matchedIgnored = postCategories.find((c) => IGNORED_WP_CATEGORIES.has(normalizeCat(c)));
      if (matchedIgnored) {
        const msg = `Kategori "${matchedIgnored}" diabaikan (tidak dibuatkan tagihan/SO).`;
        pushWpWebhookLog({
          statusCode: 200,
          outcome: 'skipped',
          postId: wpPostId || undefined,
          postType: postType || undefined,
          postTitle: postTitle || undefined,
          authorEmail: authorEmail || undefined,
          message: msg,
        });
        res.status(200).json({
          skipped: true,
          reason: msg,
        });
        return;
      }

      if (!wpPostId || !postTitle) {
        const msg = 'Field post_id (wpPostId) dan post_title (Nama Mempelai) wajib diisi.';
        pushWpWebhookLog({
          statusCode: 400,
          outcome: 'error',
          postId: wpPostId || undefined,
          postType: postType || undefined,
          postTitle: postTitle || undefined,
          authorEmail: authorEmail || undefined,
          message: msg,
        });
        res.status(400).json({
          error: msg,
        });
        return;
      }

      const result = await store.createOrFindWordpressSalesOrder({
        wpPostId,
        postTitle,
        postUrl: postUrl || undefined,
        postDate: postDate || undefined,
        authorEmail: authorEmail || undefined,
        authorUsername: authorUsername || undefined,
        partnerCode: partnerCode || undefined,
        postCategories: postCategories.length > 0 ? postCategories : undefined,
        displayCategories: rawCategoryNames.length > 0 ? rawCategoryNames : undefined,
      });

      let notificationStatus: string = 'skipped';
      let waNote = '';
      if (!result.duplicate && result.salesInvoice) {
        const bizSettingsForWp = await store.getBusinessSettings();
        const inv = result.salesInvoice;
        const recipientPhone = inv.customerPhone?.trim();
        if (!bizSettingsForWp.waNotifyOnWpPublish) {
          notificationStatus = 'skipped';
          waNote = ' · WA dinonaktifkan di Settingan Bisnis';
        } else if (recipientPhone) {
          const cashBanks = await store.listCashBankAccounts();
          const itemsLabel = inv.items.map((i) => i.productName).join(', ');
          const serviceLabel = inv.clientName
            ? `${itemsLabel} (Undangan: ${inv.clientName})`
            : itemsLabel;
          const waMessage = buildInvoiceWaMessage({
            customerName: inv.customerName,
            invoiceNumber: inv.invoiceNumber,
            invoiceDate: inv.invoiceDate,
            dueDate: inv.dueDate,
            productName: serviceLabel,
            totalAmount: inv.totalAmount,
            paymentMethodsText: formatPaymentMethodsText(cashBanks),
            req,
            customTemplate: bizSettingsForWp.waInvoiceTemplate,
            businessName: bizSettingsForWp.businessName,
            businessWhatsapp: bizSettingsForWp.whatsapp,
          });
          const waResult = await dispatchFonnteWhatsApp({
            phone: recipientPhone,
            message: waMessage,
          });
          await store.addNotificationLog({
            recipientPhone,
            recipientName: inv.customerName,
            eventType: 'order_created',
            invoiceNumber: inv.invoiceNumber,
            message: waMessage,
            deliveryMode: waResult.deliveryMode,
            status: waResult.status,
            providerResponse: waResult.providerResponse,
          });
          notificationStatus = waResult.status;
          if (waResult.status === 'sent') {
            waNote = ` · WA terkirim ke ${recipientPhone}`;
          } else if (waResult.status === 'simulated') {
            waNote = ' · WA simulasi (FONNTE_TOKEN belum dipasang di server)';
          } else {
            waNote = ` · WA gagal: ${waResult.providerResponse.slice(0, 120)}`;
          }
        } else {
          notificationStatus = 'skipped_no_phone';
          waNote = ` · WA dilewati (nomor WhatsApp akun ${inv.customerEmail || inv.customerName} belum diisi)`;
          await store.addNotificationLog({
            recipientPhone: '-',
            recipientName: inv.customerName,
            eventType: 'order_created',
            invoiceNumber: inv.invoiceNumber,
            message: `Notifikasi otomatis dilewati karena nomor WhatsApp akun ${inv.customerEmail || inv.customerName} kosong.`,
            deliveryMode: isFonnteConfigured() ? 'fonnte_live' : 'simulasi',
            status: 'failed',
            providerResponse: 'Nomor WhatsApp pengguna belum diisi di menu Pengguna & Role.',
          });
        }
      } else if (result.duplicate) {
        waNote = ' · WA tidak dikirim ulang (duplikat)';
      }

      const responseMsg = result.duplicate
        ? `Order & Invoice untuk Post #${wpPostId} sudah pernah dibuat (${result.salesOrder.soNumber}${result.salesInvoice ? ` / ${result.salesInvoice.invoiceNumber}` : ''})${waNote}.`
        : `Sales Order ${result.salesOrder.soNumber} langsung terkonfirmasi dan Invoice ${result.salesInvoice?.invoiceNumber || ''} berhasil diterbitkan${waNote}.`;

      pushWpWebhookLog({
        statusCode: result.duplicate ? 200 : 201,
        outcome: result.duplicate ? 'duplicate' : 'created',
        postId: wpPostId,
        postType: postType || undefined,
        postTitle,
        authorEmail: authorEmail || undefined,
        soNumber: result.salesOrder.soNumber,
        invoiceNumber: result.salesInvoice?.invoiceNumber,
        message: responseMsg,
      });

      res.status(result.duplicate ? 200 : 201).json({
        ok: true,
        duplicate: result.duplicate,
        notificationStatus,
        message: responseMsg,
        salesOrder: {
          id: result.salesOrder.id,
          soNumber: result.salesOrder.soNumber,
          soDate: result.salesOrder.soDate,
          status: result.salesOrder.status,
          linkedInvoiceNumber: result.salesOrder.linkedInvoiceNumber,
          partnerCode: result.salesOrder.partnerCode,
          partnerName: result.salesOrder.partnerName,
          clientName: result.salesOrder.clientName,
          wpPostId: result.salesOrder.wpPostId,
          subtotalAmount: result.salesOrder.subtotalAmount,
          discountAmount: result.salesOrder.discountAmount,
          totalAmount: result.salesOrder.totalAmount,
        },
        salesInvoice: result.salesInvoice
          ? {
              id: result.salesInvoice.id,
              invoiceNumber: result.salesInvoice.invoiceNumber,
              invoiceDate: result.salesInvoice.invoiceDate,
              dueDate: result.salesInvoice.dueDate,
              totalAmount: result.salesInvoice.totalAmount,
              payUrl: buildPublicPayUrl(result.salesInvoice.invoiceNumber, req),
            }
          : undefined,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal memproses webhook WordPress.';
      const statusCode = message.includes('tidak ditemukan') ? 422 : 400;
      pushWpWebhookLog({
        statusCode,
        outcome: 'error',
        postId: wpPostId || undefined,
        postType: postType || undefined,
        postTitle: postTitle || undefined,
        authorEmail: authorEmail || undefined,
        message,
      });
      res.status(statusCode).json({ error: message });
    }
  });

  app.post('/api/webhooks/wordpress/users', async (req: Request, res: Response) => {
    if (!verifyWpWebhookSecret(req, res)) return;

    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const rawList = Array.isArray(body.users) ? body.users : [body];
      if (rawList.length === 0) {
        res.status(400).json({ error: 'Data pengguna kosong.' });
        return;
      }
      if (rawList.length > 500) {
        res.status(400).json({ error: 'Maksimal 500 pengguna per permintaan sinkronisasi batch.' });
        return;
      }

      const asStr = (val: unknown, maxLen = 200): string => {
        if (typeof val === 'number' && Number.isFinite(val)) return String(val).slice(0, maxLen);
        if (typeof val === 'string') return val.trim().slice(0, maxLen);
        return '';
      };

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
            wpUserId: asStr(item.wp_user_id ?? item.wpUserId ?? item.id, 80) || undefined,
            email: asStr(item.email ?? item.user_email, 200),
            name: asStr(item.name ?? item.display_name, 120) || undefined,
            username: asStr(item.username ?? item.user_login, 120) || undefined,
            roles,
            phone: asStr(item.phone, 30) || undefined,
            partnerCode: asStr(item.partner_code ?? item.partnerCode, 40) || undefined,
          };
        });

      const result = await store.syncWordpressUsers(parsedEntries);

      res.status(result.created.length > 0 ? 201 : 200).json({
        ok: true,
        createdCount: result.created.length,
        skippedExistingCount: result.skippedExisting.length,
        skippedNonAuthorCount: result.skippedNonAuthor.length,
        skippedInvalidCount: result.skippedInvalid,
        message: `${result.created.length} Partner baru disinkronkan dari WordPress (${result.skippedExisting.length} sudah terdaftar, ${result.skippedNonAuthor.length} bukan role author, ${result.skippedInvalid} tidak valid).`,
        created: result.created.map((u) => ({
          id: u.id,
          userCode: u.userCode,
          name: u.name,
          email: u.email,
          role: u.role,
          partnerCode: u.partnerCode,
        })),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menyinkronkan pengguna WordPress.';
      res.status(400).json({ error: message });
    }
  });

  // ── Infrastructure Status & Migration Tools (Super Admin / Admin) ──────────
  const backupUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
  });

  app.get(
    '/api/integrations/status',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      const supabaseConfigured = isSupabaseConfigured();
      const supabaseStorageConfigured = isSupabaseStorageConfigured();
      const r2Configured = isR2Configured();
      const fonnteConfigured = isFonnteConfigured();
      const wordpressWebhookConfigured = Boolean(process.env.WP_WEBHOOK_SECRET?.trim());
      const localMediaCount = await store.countLocalMediaAssets().catch(() => 0);

      const status: IntegrationStatus = {
        supabaseConfigured,
        supabaseStorageConfigured,
        supabaseStorageBucket: getSupabaseStorageBucket(),
        supabaseSyncMode: store.getActiveSyncMode(),
        requireSupabase: isRequireSupabase(),
        sessionSecretConfigured: isSessionSecretConfigured(),
        localMediaCount,
        r2Configured,
        fonnteConfigured,
        wordpressWebhookConfigured,
        activeDatabaseMode: supabaseConfigured ? 'supabase' : 'local_store',
        activeMediaMode: getActiveMediaMode(),
        activeNotificationMode: fonnteConfigured ? 'fonnte_live' : 'simulasi',
      };

      res.json({
        status,
        supabaseSchemaSql:
          req.authUser?.role === 'super_admin' ? getSupabaseSchemaSql() : undefined,
      });
    },
  );

  app.get(
    '/api/integrations/supabase/schema.sql',
    requireAuth,
    requireRole(['super_admin']),
    (_req: AuthenticatedRequest, res: Response) => {
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="mcd-supabase-schema.sql"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(getSupabaseSchemaSql());
    },
  );

  app.get(
    '/api/integrations/backup/export',
    requireAuth,
    requireRole(['super_admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const backup = await store.exportFullStateBackup();
        const dateTag = new Date().toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="mcd-backup-${dateTag}.json"`,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.send(JSON.stringify(backup, null, 2));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal mengekspor backup data.';
        res.status(500).json({ error: message });
      }
    },
  );

  app.post(
    '/api/integrations/backup/import',
    requireAuth,
    requireRole(['super_admin']),
    backupUpload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        let rawPayload: unknown;
        if (req.file) {
          rawPayload = JSON.parse(req.file.buffer.toString('utf8'));
        } else {
          res.status(400).json({ error: 'Pilih file backup JSON terlebih dahulu.' });
          return;
        }
        const parsed = rawPayload as { state?: StoreState } & Partial<StoreState>;
        const stateObj = (
          parsed && typeof parsed === 'object' && parsed.state && typeof parsed.state === 'object'
            ? parsed.state
            : parsed
        ) as StoreState;
        if (!stateObj || !Array.isArray(stateObj.users)) {
          res.status(400).json({
            error: 'Format backup tidak valid. Pastikan file berasal dari fitur Export Backup JSON.',
          });
          return;
        }
        const result = await store.importFullStateBackup(stateObj);
        res.json({ ok: true, result });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal mengimpor backup data.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/integrations/supabase/sync',
    requireAuth,
    requireRole(['super_admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await store.syncCurrentStateToSupabase();
        res.json({ ok: true, result });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal menyinkronkan data ke Supabase.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/integrations/media/migrate',
    requireAuth,
    requireRole(['super_admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        if (!isR2Configured() && !isSupabaseStorageConfigured()) {
          res.status(400).json({
            error:
              'Konfigurasi Cloudflare R2 atau Supabase Storage terlebih dahulu sebelum memindahkan media lokal.',
          });
          return;
        }
        const result = await store.migrateLocalMediaFiles(uploadRawBufferToCloud);
        res.json({ ok: true, result });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Gagal memindahkan media lokal ke penyimpanan cloud.';
        res.status(500).json({ error: message });
      }
    },
  );

  // ── Homepage Media Settings (Super Admin Only) ─────────────────────────────

  app.get(
    '/api/settings/homepage-media',
    requireAuth,
    requireRole(['super_admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const homepageMedia = await store.getHomepageMedia();
        res.json({ homepageMedia });
      } catch {
        res.status(500).json({ error: 'Gagal memuat pengaturan foto beranda.' });
      }
    },
  );

  app.patch(
    '/api/settings/homepage-media',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as {
          heroImageUrl?: unknown;
          queinviteImageUrl?: unknown;
          guestlyImageUrl?: unknown;
          webappImageUrl?: unknown;
        };
        const fields = [
          ['heroImageUrl', body.heroImageUrl],
          ['queinviteImageUrl', body.queinviteImageUrl],
          ['guestlyImageUrl', body.guestlyImageUrl],
          ['webappImageUrl', body.webappImageUrl],
        ] as const;

        const cleanInput: Record<string, string> = {};
        for (const [key, value] of fields) {
          if (value === undefined) continue;
          if (typeof value !== 'string') {
            res.status(400).json({ error: `Format URL foto (${key}) tidak valid.` });
            return;
          }
          if (!isSafeHomepageImageUrl(value)) {
            res.status(400).json({
              error:
                'URL foto harus berupa hasil unggahan media, path aset lokal (/src/assets/...), atau tautan https:// / http:// yang valid.',
            });
            return;
          }
          cleanInput[key] = value.trim();
        }

        const homepageMedia = await store.updateHomepageMedia(
          cleanInput,
          req.authUser!.name,
        );
        res.json({ homepageMedia });
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan pengaturan foto beranda.' });
      }
    },
  );

  // ── Business & Fonnte WhatsApp Settings ────────────────────────────────────

  app.get(
    '/api/settings/business',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (_req: AuthenticatedRequest, res: Response) => {
      try {
        const businessSettings = await store.getBusinessSettings();
        res.json({
          businessSettings,
          fonnteConfigured: isFonnteConfigured(),
        });
      } catch {
        res.status(500).json({ error: 'Gagal memuat pengaturan bisnis.' });
      }
    },
  );

  app.put(
    '/api/settings/business',
    requireAuth,
    requireRole(['super_admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        if (body.logoUrl !== undefined && body.logoUrl !== '') {
          if (typeof body.logoUrl !== 'string' || !isSafeHomepageImageUrl(body.logoUrl)) {
            res.status(400).json({
              error: 'URL logo harus berupa hasil unggahan media atau tautan https:// / http:// yang valid.',
            });
            return;
          }
        }
        const pickStr = (k: string) =>
          typeof body[k] === 'string' ? (body[k] as string) : undefined;
        const pickBool = (k: string) =>
          typeof body[k] === 'boolean' ? (body[k] as boolean) : undefined;

        const businessSettings = await store.updateBusinessSettings(
          {
            businessName: pickStr('businessName'),
            tagline: pickStr('tagline'),
            logoUrl: body.logoUrl === '' ? '' : pickStr('logoUrl'),
            address: pickStr('address'),
            whatsapp: pickStr('whatsapp'),
            email: pickStr('email'),
            website: pickStr('website'),
            operatingHours: pickStr('operatingHours'),
            taxId: pickStr('taxId'),
            invoiceFooterNote: pickStr('invoiceFooterNote'),
            paymentNote: pickStr('paymentNote'),
            waNotifyOnInvoice: pickBool('waNotifyOnInvoice'),
            waNotifyOnPaymentApproved: pickBool('waNotifyOnPaymentApproved'),
            waNotifyOnWpPublish: pickBool('waNotifyOnWpPublish'),
            waInvoiceTemplate: pickStr('waInvoiceTemplate'),
            waPaymentApprovedTemplate: pickStr('waPaymentApprovedTemplate'),
          },
          req.authUser!.name,
        );
        res.json({
          businessSettings,
          fonnteConfigured: isFonnteConfigured(),
        });
      } catch {
        res.status(500).json({ error: 'Gagal menyimpan pengaturan bisnis.' });
      }
    },
  );

  app.post(
    '/api/settings/business/test-whatsapp',
    requireAuth,
    requireRole(['super_admin', 'admin']),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = (req.body || {}) as { phone?: string; message?: string };
        const cleanPhone = String(body.phone || '').trim();
        if (!cleanPhone) {
          res.status(400).json({ error: 'Masukkan nomor WhatsApp tujuan pengujian.' });
          return;
        }
        const biz = await store.getBusinessSettings();
        const message =
          String(body.message || '').trim() ||
          `Halo! Ini adalah pesan uji coba integrasi WhatsApp Fonnte dari *${biz.businessName}*.`;
        const waResult = await dispatchFonnteWhatsApp({
          phone: cleanPhone,
          message,
        });
        await store.addNotificationLog({
          recipientPhone: normalizeIndoPhone(cleanPhone),
          recipientName: req.authUser!.name,
          eventType: 'manual_test',
          invoiceNumber: 'TEST-FONNTE',
          message,
          deliveryMode: waResult.deliveryMode,
          status: waResult.status,
          providerResponse: waResult.providerResponse,
        });
        res.json({
          ok: waResult.status !== 'failed',
          deliveryMode: waResult.deliveryMode,
          status: waResult.status,
          providerResponse: waResult.providerResponse,
        });
      } catch {
        res.status(500).json({ error: 'Gagal mengirim pesan uji coba WhatsApp.' });
      }
    },
  );

  // Multer error handler
  app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: 'Ukuran file maksimal 10 MB.' });
          return;
        }
        res.status(400).json({ error: `Gagal memproses file upload (${err.code}).` });
        return;
      }
      res.status(400).json({ error: err.message || 'Permintaan tidak valid.' });
    }
  });

  if (isWorker) {
    app.get('/', (_req: Request, res: Response) => {
      res.json({
        ok: true,
        service: 'media-creative-digital-api',
        runtime: 'cloudflare_worker',
      });
    });
    return app;
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

export async function startServer(): Promise<void> {
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.RAILWAY_ENVIRONMENT) ||
    Boolean(process.env.RENDER);
  const app = await createApp({ worker: false });
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `Media Creative Digital server aktif di port ${port} (env=${isProduction ? 'production' : 'development'}, db=${store.getActiveSyncMode()})`,
    );
  });
}

const isNodeDirectEntry =
  process.env.CLOUDFLARE_WORKER !== 'true' &&
  typeof process.argv?.[1] === 'string' &&
  /server\.(ts|js|mjs|cjs)$/i.test(process.argv[1]);

if (isNodeDirectEntry) {
  startServer().catch((err) => {
    console.error('Gagal menjalankan server:', err);
    process.exit(1);
  });
}
