import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  BusinessLine,
  BusinessLineFinanceSummary,
  BusinessLineKey,
  CashBankAccount,
  CashBankAccountType,
  CommissionRecord,
  CostCategory,
  CostEntry,
  ExpenseItem,
  ExpenseStatus,
  ExpenseTransaction,
  FinanceReport,
  HomepageMediaSettings,
  InvoicePaymentRecord,
  MediaAsset,
  NotificationLog,
  OrderRecord,
  OrderStatus,
  PaymentSchemeType,
  Product,
  ProductBillingScheme,
  ProductCategory,
  PublicUser,
  SalesInvoice,
  SalesOrder,
  SalesOrderItem,
  SalesOrderStatus,
  SalesTarget,
  UserAddress,
  UserDiscountRule,
  UserMarketDiscountMap,
  UserRole,
} from '../src/types/domain.ts';
import { calculateUserDiscountForLines } from '../src/lib/discount.ts';
import { hashPassword, verifyPassword } from './auth.ts';
import {
  isRequireSupabase,
  isSupabaseConfigured,
  UPLOADS_DIR,
} from './integrations.ts';
import {
  createSyncCache,
  getSupabaseSchemaSql,
  loadSnapshotFallback,
  loadStateFromSupabaseTables,
  primeSyncCacheFromState,
  syncStateToSupabaseTables,
  type StoredUser,
  type StoreState,
  type SyncCache,
} from './supabase-sync.ts';

export type { StoreState };

export const DEFAULT_HOMEPAGE_MEDIA: HomepageMediaSettings = {
  heroImageUrl: '/src/assets/images/hero_digital_studio_1798303124426.jpg',
  queinviteImageUrl: '/src/assets/images/product_queinvite_mockup_1798303126318.jpg',
  guestlyImageUrl: '/src/assets/images/product_guestly_checkin_1798303125189.jpg',
  webappImageUrl: '/src/assets/images/product_webapp_system_1798303126154.jpg',
};

function slugifyCategoryName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function deriveCategoriesFromProducts(products: Product[]): {
  categories: ProductCategory[];
  nextCounter: number;
} {
  const seen = new Set<string>();
  const categories: ProductCategory[] = [];
  let seq = 1;
  const now = '2026-10-01T08:00:00.000Z';

  for (const p of products) {
    const cleanName = (p.category || '').trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const slug = slugifyCategoryName(cleanName) || `kategori-${seq}`;
    categories.push({
      id: `cat-${slug}`,
      code: `KAT${String(seq).padStart(3, '0')}`,
      name: cleanName,
      slug,
      businessLineKey: p.businessLineKey || undefined,
      description: `Kategori produk ${cleanName}`,
      isActive: true,
      createdAt: p.createdAt || now,
      updatedAt: p.createdAt || now,
    });
    seq += 1;
  }

  return { categories, nextCounter: seq };
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'mcd-store.json');

export const SUPABASE_SCHEMA_SQL = getSupabaseSchemaSql();

function buildInitialState(): StoreState {
  const businessLines: BusinessLine[] = [
    {
      id: 'bl-queinvite',
      key: 'queinvite',
      name: 'Queinvite',
      tagline: 'Platform Undangan Digital & RSVP Modern',
      invoicePrefix: 'INV-QI',
      targetMarginPct: 72,
      description: 'Solusi undangan pernikahan, khitanan, dan acara korporat berbasis web dengan manajemen ucapan dan konfirmasi kehadiran.',
    },
    {
      id: 'bl-guestly',
      key: 'guestly',
      name: 'Guestly',
      tagline: 'Sistem Registrasi Tamu & QR Check-In Acara',
      invoicePrefix: 'INV-GS',
      targetMarginPct: 68,
      description: 'Perangkat lunak buku tamu digital, pemindaian QR Code di meja registrasi, dan rekap kehadiran real-time.',
    },
    {
      id: 'bl-webapp',
      key: 'webapp',
      name: 'Web & App Development',
      tagline: 'Pembuatan Website Bisnis & Aplikasi Kustom',
      invoicePrefix: 'INV-WA',
      targetMarginPct: 58,
      description: 'Layanan perancangan company profile, portal transaksi, dan sistem operasional kustom sesuai kebutuhan perusahaan.',
    },
  ];

  const products: Product[] = [
    {
      id: 'prod-qi-signature',
      businessLineId: 'bl-queinvite',
      businessLineKey: 'queinvite',
      businessLineName: 'Queinvite',
      name: 'Queinvite Signature Editorial',
      slug: 'queinvite-signature-editorial',
      category: 'Undangan Digital',
      price: 249000,
      baseCost: 45000,
      partnerCommissionPct: 15,
      deliveryDays: '1-2 Hari Kerja',
      summary: 'Tema undangan digital bergaya editorial bersih dengan form RSVP, peta lokasi, dan amplop digital.',
      features: [
        'Desain responsif mobile dan desktop',
        'Integrasi RSVP dan buku ucapan tamu',
        'Subdomain aktif 12 bulan',
        'Galeri hingga 15 foto resolusi tinggi',
      ],
      thumbnailUrl: '/src/assets/images/product_queinvite_mockup_1798303126318.jpg',
      isActive: true,
      createdAt: '2026-10-02T09:00:00.000Z',
    },
    {
      id: 'prod-qi-custom',
      businessLineId: 'bl-queinvite',
      businessLineKey: 'queinvite',
      businessLineName: 'Queinvite',
      name: 'Queinvite Custom Domain Suite',
      slug: 'queinvite-custom-domain-suite',
      category: 'Undangan Eksklusif',
      price: 499000,
      baseCost: 135000,
      partnerCommissionPct: 15,
      deliveryDays: '2-3 Hari Kerja',
      summary: 'Paket undangan eksklusif memakai nama domain pribadi (.com/.id) serta dukungan kirim undangan personal.',
      features: [
        'Termasuk registrasi domain pribadi 1 tahun',
        'Tautan nama tamu tidak terbatas',
        'Audio latar belakang & hitung mundur',
        'Pendampingan revisi prioritas',
      ],
      thumbnailUrl: '/src/assets/images/product_queinvite_mockup_1798303126318.jpg',
      isActive: true,
      createdAt: '2026-10-05T09:00:00.000Z',
    },
    {
      id: 'prod-gs-pro',
      businessLineId: 'bl-guestly',
      businessLineKey: 'guestly',
      businessLineName: 'Guestly',
      name: 'Guestly QR Check-In Pro',
      slug: 'guestly-qr-checkin-pro',
      category: 'Manajemen Tamu',
      price: 750000,
      baseCost: 160000,
      partnerCommissionPct: 12,
      deliveryDays: '1 Hari Kerja',
      summary: 'Aplikasi registrasi tamu acara hingga 1.000 undangan dengan pemindaian QR cepat dan layar sambutan.',
      features: [
        'Impor daftar tamu dari Excel/CSV',
        'Scanner QR berbasis browser multi-perangkat',
        'Layar sapaan VIP otomatis',
        'Ekspor laporan kehadiran PDF dan Excel',
      ],
      thumbnailUrl: '/src/assets/images/product_guestly_checkin_1798303125189.jpg',
      isActive: true,
      createdAt: '2026-10-08T09:00:00.000Z',
    },
    {
      id: 'prod-gs-enterprise',
      businessLineId: 'bl-guestly',
      businessLineKey: 'guestly',
      businessLineName: 'Guestly',
      name: 'Guestly Summit & Expo',
      slug: 'guestly-summit-expo',
      category: 'Event Korporat',
      price: 1850000,
      baseCost: 420000,
      partnerCommissionPct: 12,
      deliveryDays: '3 Hari Kerja',
      summary: 'Sistem registrasi multi-sesi untuk seminar, konser, dan pameran dengan cetak badge dan manajemen kuota.',
      features: [
        'Multi-gate dan multi-sesi check-in',
        'Penomoran kursi dan kategori VIP/Reguler',
        'Integrasi notifikasi tiket WhatsApp',
        'Dukungan teknis selama hari pelaksanaan',
      ],
      thumbnailUrl: '/src/assets/images/product_guestly_checkin_1798303125189.jpg',
      isActive: true,
      createdAt: '2026-10-12T09:00:00.000Z',
    },
    {
      id: 'prod-wa-compro',
      businessLineId: 'bl-webapp',
      businessLineKey: 'webapp',
      businessLineName: 'Web & App Development',
      name: 'Website Company Profile & Katalog',
      slug: 'website-company-profile-katalog',
      category: 'Website Bisnis',
      price: 3500000,
      baseCost: 1150000,
      partnerCommissionPct: 10,
      deliveryDays: '7-10 Hari Kerja',
      summary: 'Website perusahaan profesional lengkap dengan halaman layanan, katalog produk, dan optimasi kecepatan.',
      features: [
        'Desain UI kustom mengikuti identitas brand',
        'Panel pengelolaan konten mandiri',
        'Domain, SSL, dan cloud hosting tahun pertama',
        'Formulir penawaran terhubung WhatsApp',
      ],
      thumbnailUrl: '/src/assets/images/product_webapp_system_1798303126154.jpg',
      isActive: true,
      createdAt: '2026-10-14T09:00:00.000Z',
    },
    {
      id: 'prod-wa-system',
      businessLineId: 'bl-webapp',
      businessLineKey: 'webapp',
      businessLineName: 'Web & App Development',
      name: 'Sistem Operasional & Web App Kustom',
      slug: 'sistem-operasional-web-app-kustom',
      category: 'Aplikasi Kustom',
      price: 9500000,
      baseCost: 3400000,
      partnerCommissionPct: 8,
      deliveryDays: '21-30 Hari Kerja',
      summary: 'Pengembangan aplikasi web operasional (ERP ringan, booking, invoice, dan dashboard manajemen multi-role).',
      features: [
        'Arsitektur database terstruktur & hak akses role',
        'Integrasi API pembayaran, storage, dan WhatsApp',
        'Laporan keuangan dan ekspor data',
        'Garansi pemeliharaan dan dokumentasi 90 hari',
      ],
      thumbnailUrl: '/src/assets/images/hero_digital_studio_1798303124426.jpg',
      isActive: true,
      createdAt: '2026-10-18T09:00:00.000Z',
    },
  ];

  const users: StoredUser[] = [
    {
      id: 'usr-superadmin-1',
      userCode: '1A001',
      name: 'Iklas (Super Admin)',
      email: '64.iklas@gmail.com',
      phone: '6281100000001',
      role: 'super_admin',
      birthPlace: 'Jakarta',
      birthDate: '1994-05-14',
      address: {
        provinceId: '31',
        provinceName: 'DKI Jakarta',
        regencyId: '31.74',
        regencyName: 'Kota Administrasi Jakarta Selatan',
        districtId: '31.74.07',
        districtName: 'Kebayoran Baru',
        villageId: '31.74.07.1003',
        villageName: 'Senayan',
        postalCode: '12190',
        streetAddress: 'Jl. Senopati No. 18, Kebayoran Baru',
      },
      marketBusinessLineKeys: ['queinvite', 'guestly', 'webapp'],
      discountSetting: { type: 'none', value: 0 },
      passwordHash:
        'cc3e4a0abe6c0b10acdb4e6ffad4dde2:efcb35ad2c65b622de5276469577a21c1e2ed174e781112028c9e38ca8a2e673e2b24fe34a421abdc40678d585075884c1f0e83102301b37bf9f81b0456a272b',
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'usr-partner-1',
      userCode: '1A002',
      name: 'Nusantara Wedding Organizer',
      email: 'partner@nusantarawo.id',
      phone: '6281234567890',
      role: 'partner',
      birthPlace: 'Bandung',
      birthDate: '1991-08-20',
      address: {
        provinceId: '32',
        provinceName: 'Jawa Barat',
        regencyId: '32.73',
        regencyName: 'Kota Bandung',
        districtId: '32.73.01',
        districtName: 'Sukasari',
        villageId: '32.73.01.1001',
        villageName: 'Sukarasa',
        postalCode: '40152',
        streetAddress: 'Jl. Setiabudi No. 42, RT 03/RW 05',
      },
      marketBusinessLineKeys: ['queinvite', 'guestly'],
      discountSetting: { type: 'percentage', value: 10 },
      marketDiscounts: {
        queinvite: { type: 'percentage', value: 15 },
        guestly: { type: 'fixed', value: 50000 },
      },
      partnerCode: 'PARTNER-NWO',
      commissionRatePct: 15,
      passwordHash: '',
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'usr-partner-2',
      userCode: '1A003',
      name: 'Karsa Event Management',
      email: 'partner@karsaevent.id',
      phone: '6281398765432',
      role: 'partner',
      birthPlace: 'Surabaya',
      birthDate: '1993-02-11',
      marketBusinessLineKeys: ['guestly', 'webapp'],
      discountSetting: { type: 'percentage', value: 5 },
      marketDiscounts: {
        guestly: { type: 'percentage', value: 10 },
        webapp: { type: 'tiered_percentage', value: 8, minOrderAmount: 3000000 },
      },
      partnerCode: 'PARTNER-KRS',
      commissionRatePct: 12,
      passwordHash: '',
      isActive: true,
      createdAt: '2026-10-05T08:00:00.000Z',
    },
    {
      id: 'usr-admin-1',
      userCode: '1A004',
      name: 'Rizky Pratama',
      email: 'ops@mediacreativedigital.id',
      phone: '6281122334455',
      role: 'admin',
      birthPlace: 'Yogyakarta',
      birthDate: '1995-11-03',
      marketBusinessLineKeys: ['queinvite', 'guestly', 'webapp'],
      discountSetting: { type: 'none', value: 0 },
      passwordHash: '',
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'usr-client-1',
      userCode: '1A005',
      name: 'Nadia Kusuma',
      email: 'nadia.kusuma@gmail.com',
      phone: '6285678901234',
      role: 'client',
      birthPlace: 'Semarang',
      birthDate: '1997-04-27',
      marketBusinessLineKeys: ['queinvite'],
      discountSetting: { type: 'fixed', value: 25000 },
      marketDiscounts: {
        queinvite: { type: 'fixed', value: 25000 },
      },
      passwordHash: '',
      isActive: true,
      createdAt: '2026-11-10T08:00:00.000Z',
    },
  ];

  const orders: OrderRecord[] = [];

  const costs: CostEntry[] = [];

  const commissions: CommissionRecord[] = [];

  const media: MediaAsset[] = [
    {
      id: 'med-1',
      fileName: 'hero_digital_studio_1798303124426.jpg',
      originalName: 'hero-studio-mcd.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 184200,
      url: '/src/assets/images/hero_digital_studio_1798303124426.jpg',
      storageProvider: 'local',
      scope: 'brand',
      uploadedBy: 'Media Creative Digital',
      createdAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'med-2',
      fileName: 'product_queinvite_mockup_1798303126318.jpg',
      originalName: 'queinvite-editorial.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 162400,
      url: '/src/assets/images/product_queinvite_mockup_1798303126318.jpg',
      storageProvider: 'local',
      scope: 'product',
      uploadedBy: 'Media Creative Digital',
      createdAt: '2026-10-02T08:00:00.000Z',
    },
    {
      id: 'med-3',
      fileName: 'product_guestly_checkin_1798303125189.jpg',
      originalName: 'guestly-qr-stand.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 158900,
      url: '/src/assets/images/product_guestly_checkin_1798303125189.jpg',
      storageProvider: 'local',
      scope: 'product',
      uploadedBy: 'Media Creative Digital',
      createdAt: '2026-10-08T08:00:00.000Z',
    },
    {
      id: 'med-4',
      fileName: 'product_webapp_system_1798303126154.jpg',
      originalName: 'webapp-dashboard.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 174300,
      url: '/src/assets/images/product_webapp_system_1798303126154.jpg',
      storageProvider: 'local',
      scope: 'product',
      uploadedBy: 'Media Creative Digital',
      createdAt: '2026-10-14T08:00:00.000Z',
    },
  ];

  const notifications: NotificationLog[] = [];

  const salesOrders: SalesOrder[] = [];

  const cashBankAccounts: CashBankAccount[] = [
    {
      id: 'kb-bca-01',
      code: 'KB001',
      name: 'Transfer BCA',
      accountType: 'bank',
      bankName: 'Bank BCA',
      bankLogoSlug: 'bca',
      accountNumber: '1280-4455-90',
      accountHolder: 'Media Creative Digital',
      balance: 25000000,
      instructions: 'Cantumkan nomor invoice pada berita transfer untuk verifikasi lebih cepat.',
      showInDashboard: true,
      showInCatalog: true,
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'kb-mandiri-02',
      code: 'KB002',
      name: 'Transfer Mandiri',
      accountType: 'bank',
      bankName: 'Bank Mandiri',
      bankLogoSlug: 'mandiri',
      accountNumber: '1310-0088-2211-4',
      accountHolder: 'Media Creative Digital',
      balance: 15000000,
      instructions: 'Transfer sesuai nominal tagihan dan unggah bukti transaksi.',
      showInDashboard: true,
      showInCatalog: true,
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'kb-qris-03',
      code: 'KB003',
      name: 'QRIS Media Creative',
      accountType: 'qris',
      bankName: 'QRIS Nasional',
      bankLogoSlug: 'qris',
      accountNumber: 'ID1020039481920',
      accountHolder: 'Media Creative Digital',
      balance: 8000000,
      instructions: 'Mendukung semua e-wallet & mobile banking berlogo QRIS.',
      showInDashboard: true,
      showInCatalog: true,
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    },
    {
      id: 'kb-cash-04',
      code: 'KB004',
      name: 'Kas Tunai Kantor',
      accountType: 'cash',
      bankName: 'Kas Operasional',
      accountNumber: '-',
      accountHolder: 'Media Creative Digital',
      balance: 5000000,
      instructions: 'Pembayaran langsung di kasir / bagian administrasi.',
      showInDashboard: true,
      showInCatalog: false,
      isActive: true,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    },
  ];

  const { categories: productCategories, nextCounter: productCategoryCounter } =
    deriveCategoriesFromProducts(products);

  return {
    businessLines,
    productCategories,
    products,
    users,
    orders,
    salesOrders,
    salesInvoices: [],
    invoicePayments: [],
    cashBankAccounts,
    costs,
    expenseTransactions: [],
    commissions,
    salesTargets: [],
    media,
    notifications,
    invoiceCounter: 1,
    soCounter: 1,
    salesInvoiceCounter: 1,
    paymentCounter: 1,
    cashBankCounter: 5,
    productCategoryCounter,
  };
}

class StoreRepository {
  private state: StoreState;
  private supabase: SupabaseClient | null = null;
  private initialized = false;
  private syncCache: SyncCache = createSyncCache();
  private syncMode: 'relational' | 'snapshot' | 'local_store' = 'local_store';
  private writeChain: Promise<void> = Promise.resolve();

  constructor() {
    this.state = buildInitialState();
    if (isSupabaseConfigured()) {
      this.supabase = createClient(
        process.env.SUPABASE_URL!.trim(),
        process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
        { auth: { persistSession: false } },
      );
    }
  }

  public getActiveSyncMode(): 'relational' | 'snapshot' | 'local_store' {
    return this.syncMode;
  }

  private normalizeLoadedState(raw: StoreState): { state: StoreState; patched: boolean } {
    const next = { ...raw };
    let patched = false;
    if (!Array.isArray(next.businessLines)) {
      next.businessLines = buildInitialState().businessLines;
      patched = true;
    }
    if (!Array.isArray(next.products)) {
      next.products = buildInitialState().products;
      patched = true;
    }
    if (!Array.isArray(next.users)) {
      next.users = [];
      patched = true;
    }
    if (!Array.isArray(next.orders)) {
      next.orders = [];
      patched = true;
    }
    if (!Array.isArray(next.commissions)) {
      next.commissions = [];
      patched = true;
    }
    if (!Array.isArray(next.costs)) {
      next.costs = [];
      patched = true;
    }
    if (!Array.isArray(next.notifications)) {
      next.notifications = [];
      patched = true;
    }
    if (!Array.isArray(next.salesOrders)) {
      next.salesOrders = [];
      next.soCounter = 1;
      patched = true;
    }
    if (!Array.isArray(next.salesInvoices)) {
      next.salesInvoices = [];
      patched = true;
    }
    if (typeof next.salesInvoiceCounter !== 'number' || next.salesInvoiceCounter < 1) {
      next.salesInvoiceCounter = Math.max(1, next.salesInvoices.length + 1);
      patched = true;
    }
    if (!Array.isArray(next.invoicePayments)) {
      next.invoicePayments = [];
      patched = true;
    }
    if (typeof next.paymentCounter !== 'number' || next.paymentCounter < 1) {
      next.paymentCounter = Math.max(1, next.invoicePayments.length + 1);
      patched = true;
    }
    if (typeof next.invoiceCounter !== 'number' || next.invoiceCounter < 1) {
      next.invoiceCounter = Math.max(1, next.orders.length + 1);
      patched = true;
    }
    if (typeof next.soCounter !== 'number' || next.soCounter < 1) {
      next.soCounter = Math.max(1, next.salesOrders.length + 1);
      patched = true;
    }
    if (!Array.isArray(next.cashBankAccounts) || next.cashBankAccounts.length === 0) {
      const initial = buildInitialState();
      next.cashBankAccounts = initial.cashBankAccounts;
      next.cashBankCounter = initial.cashBankCounter;
      patched = true;
    }
    if (typeof next.cashBankCounter !== 'number' || next.cashBankCounter < 1) {
      next.cashBankCounter = (next.cashBankAccounts?.length || 0) + 1;
      patched = true;
    }
    if (!Array.isArray(next.productCategories) || next.productCategories.length === 0) {
      const derived = deriveCategoriesFromProducts(next.products || []);
      next.productCategories = derived.categories;
      next.productCategoryCounter = derived.nextCounter;
      patched = true;
    }
    if (typeof next.productCategoryCounter !== 'number' || next.productCategoryCounter < 1) {
      next.productCategoryCounter = (next.productCategories?.length || 0) + 1;
      patched = true;
    }
    if (!Array.isArray(next.media)) {
      next.media = [];
      patched = true;
    }
    if (!Array.isArray(next.expenseTransactions)) {
      next.expenseTransactions = [];
      patched = true;
    }
    if (!Array.isArray(next.salesTargets)) {
      next.salesTargets = [];
      patched = true;
    }
    for (const acc of next.cashBankAccounts || []) {
      if (typeof acc.balance !== 'number') {
        acc.balance =
          acc.accountType === 'cash'
            ? 5000000
            : acc.accountType === 'qris'
              ? 8000000
              : 15000000;
        patched = true;
      }
    }
    return { state: next, patched };
  }

  private ensureDataDir(): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private generateNextUserCode(): string {
    let maxSeq = 0;
    for (const u of this.state.users) {
      const m = /^1A(\d+)$/i.exec((u.userCode || '').trim());
      if (m) {
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    return `1A${String(maxSeq + 1).padStart(3, '0')}`;
  }

  private async ensureUserCodes(): Promise<void> {
    let changed = false;
    const seen = new Set<string>();
    for (const u of this.state.users) {
      const code = (u.userCode || '').trim().toUpperCase();
      if (/^1A\d{3,}$/.test(code) && !seen.has(code)) {
        if (u.userCode !== code) {
          u.userCode = code;
          changed = true;
        }
        seen.add(code);
      } else {
        u.userCode = '';
      }
    }
    for (const u of this.state.users) {
      if (!u.userCode) {
        u.userCode = this.generateNextUserCode();
        seen.add(u.userCode);
        changed = true;
      }
    }
    if (changed) {
      await this.persist();
    }
  }

  private async ensurePrimarySuperAdmin(): Promise<void> {
    const targetEmail = '64.iklas@gmail.com';
    const defaultHash =
      'cc3e4a0abe6c0b10acdb4e6ffad4dde2:efcb35ad2c65b622de5276469577a21c1e2ed174e781112028c9e38ca8a2e673e2b24fe34a421abdc40678d585075884c1f0e83102301b37bf9f81b0456a272b';
    const existing = this.state.users.find((u) => u.email.toLowerCase() === targetEmail);
    if (!existing) {
      this.state.users.unshift({
        id: 'usr-superadmin-1',
        userCode: this.generateNextUserCode(),
        name: 'Iklas (Super Admin)',
        email: targetEmail,
        phone: '6281100000001',
        role: 'super_admin',
        passwordHash: defaultHash,
        isActive: true,
        createdAt: '2026-10-01T08:00:00.000Z',
      });
      await this.persist();
      return;
    }

    if (existing.role !== 'super_admin' || !existing.passwordHash) {
      existing.role = 'super_admin';
      existing.isActive = true;
      existing.passwordHash = defaultHash;
      await this.persist();
    }
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    const strictSupabase = isRequireSupabase();

    if (this.supabase) {
      try {
        const relational = await loadStateFromSupabaseTables(this.supabase);

        if (relational.hasData && relational.state) {
          const normalized = this.normalizeLoadedState(relational.state);
          this.state = normalized.state;
          this.syncMode = 'relational';
          primeSyncCacheFromState(this.syncCache, this.state);
          this.initialized = true;
          await this.ensurePrimarySuperAdmin();
          await this.ensureUserCodes();
          if (normalized.patched) {
            await this.persist();
          }
          return;
        }

        // Relational tables exist (not missingSchema) or need initial snapshot migration
        const snapshot = await loadSnapshotFallback(this.supabase).catch((snapErr) => {
          if (relational.missingSchema) {
            throw snapErr;
          }
          return null;
        });

        if (snapshot) {
          const normalized = this.normalizeLoadedState(snapshot);
          this.state = normalized.state;
          if (!relational.missingSchema) {
            this.syncMode = 'relational';
            this.initialized = true;
            await this.ensurePrimarySuperAdmin();
            await this.ensureUserCodes();
            await syncStateToSupabaseTables(this.supabase, this.state, this.syncCache, {
              force: true,
              alsoWriteSnapshot: true,
            });
            console.info(
              '[store] Berhasil migrasi data dari mcd_state_snapshot ke seluruh tabel relasional Supabase.',
            );
            return;
          }

          if (strictSupabase) {
            throw new Error(
              'Skema tabel relasional Supabase belum lengkap. Jalankan supabase/schema.sql di Supabase SQL Editor.',
            );
          }

          console.warn(
            '[store] Tabel relasional Supabase belum ditemukan; sementara berjalan dengan mcd_state_snapshot. Jalankan supabase/schema.sql untuk mengaktifkan mode relasional penuh.',
          );
          this.syncMode = 'snapshot';
          this.initialized = true;
          await this.ensurePrimarySuperAdmin();
          await this.ensureUserCodes();
          return;
        }

        // Empty Supabase database — seed initial state cleanly
        if (!relational.missingSchema) {
          this.syncMode = 'relational';
          this.initialized = true;
          await this.ensurePrimarySuperAdmin();
          await this.ensureUserCodes();
          await syncStateToSupabaseTables(this.supabase, this.state, this.syncCache, {
            force: true,
            alsoWriteSnapshot: true,
          });
          console.info('[store] Database relasional Supabase berhasil diinisialisasi.');
          return;
        }

        throw new Error(
          'Tabel Supabase belum dibuat. Jalankan file supabase/schema.sql di Supabase SQL Editor.',
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (strictSupabase) {
          throw new Error(
            `Gagal terhubung ke Supabase (REQUIRE_SUPABASE=true, fallback lokal dinonaktifkan): ${message}`,
          );
        }
        console.error(
          `[store] Supabase gagal dimuat, beralih ke store lokal sementara: ${message}`,
        );
      }
    } else if (strictSupabase) {
      throw new Error(
        'REQUIRE_SUPABASE=true tetapi SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi.',
      );
    }

    this.syncMode = 'local_store';
    this.ensureDataDir();
    if (fs.existsSync(STORE_FILE)) {
      try {
        const raw = fs.readFileSync(STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as StoreState;
        const normalized = this.normalizeLoadedState(parsed);
        this.state = normalized.state;
        if (normalized.patched) {
          this.saveLocal();
        }
      } catch {
        this.saveLocal();
      }
    } else {
      this.saveLocal();
    }
    this.initialized = true;
    await this.ensurePrimarySuperAdmin();
    await this.ensureUserCodes();
  }

  private saveLocal(): void {
    this.ensureDataDir();
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpFile, STORE_FILE);
  }

  private async persist(): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.supabase) {
        if (this.syncMode === 'relational') {
          await syncStateToSupabaseTables(this.supabase, this.state, this.syncCache, {
            alsoWriteSnapshot: true,
          });
        } else if (this.syncMode === 'snapshot') {
          const { error } = await this.supabase
            .from('mcd_state_snapshot')
            .upsert(
              {
                id: 'primary',
                payload: this.state,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'id' },
            );
          if (error) {
            throw new Error(`[Supabase upsert mcd_state_snapshot] ${error.message}`);
          }
        } else if (isRequireSupabase()) {
          throw new Error(
            'Koneksi Supabase belum aktif dalam mode REQUIRE_SUPABASE=true.',
          );
        }

        if (process.env.SUPABASE_MIRROR_LOCAL === 'true') {
          this.saveLocal();
        }
        return;
      }

      if (isRequireSupabase()) {
        throw new Error(
          'Mode REQUIRE_SUPABASE=true: penyimpanan lokal dinonaktifkan.',
        );
      }

      this.saveLocal();
    };

    const next = this.writeChain.then(run, run);
    this.writeChain = next.catch(() => {
      // Prevent broken promise chain for subsequent writes while still rejecting caller
    });
    return next;
  }

  public async countLocalMediaAssets(): Promise<number> {
    await this.init();
    return (this.state.media || []).filter((m) => m.storageProvider === 'local').length;
  }

  public async exportFullStateBackup(): Promise<{
    exportedAt: string;
    version: string;
    syncMode: 'relational' | 'snapshot' | 'local_store';
    state: StoreState;
  }> {
    await this.init();
    return {
      exportedAt: new Date().toISOString(),
      version: '2.0',
      syncMode: this.syncMode,
      state: structuredClone(this.state),
    };
  }

  public async syncCurrentStateToSupabase(): Promise<{
    syncedTables: string[];
    totalRows: number;
    mode: 'relational' | 'snapshot' | 'local_store';
  }> {
    await this.init();
    if (!this.supabase) {
      throw new Error(
        'SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY belum diisi di environment server.',
      );
    }
    const result = await syncStateToSupabaseTables(
      this.supabase,
      this.state,
      this.syncCache,
      { force: true, alsoWriteSnapshot: true },
    );
    this.syncMode = 'relational';
    return { ...result, mode: this.syncMode };
  }

  public async importFullStateBackup(incomingState: StoreState): Promise<{
    syncedTables: string[];
    totalRows: number;
    mode: 'relational' | 'snapshot' | 'local_store';
  }> {
    await this.init();
    if (!incomingState || typeof incomingState !== 'object') {
      throw new Error('Format file backup tidak valid.');
    }
    const normalized = this.normalizeLoadedState(incomingState);
    this.state = normalized.state;
    await this.ensurePrimarySuperAdmin();
    await this.ensureUserCodes();

    if (this.supabase) {
      const result = await syncStateToSupabaseTables(
        this.supabase,
        this.state,
        this.syncCache,
        { force: true, alsoWriteSnapshot: true },
      );
      this.syncMode = 'relational';
      if (process.env.SUPABASE_MIRROR_LOCAL === 'true') {
        this.saveLocal();
      }
      return { ...result, mode: this.syncMode };
    }

    this.saveLocal();
    this.syncMode = 'local_store';
    return { syncedTables: ['local_store'], totalRows: this.state.users.length, mode: this.syncMode };
  }

  public async migrateLocalMediaFiles(
    uploader: (params: {
      buffer: Buffer;
      objectKey: string;
      fileName: string;
      mimeType: string;
    }) => Promise<{ fileName: string; url: string; storageProvider: 'r2' | 'supabase_storage' } | null>,
  ): Promise<{
    migrated: number;
    skipped: number;
    failed: Array<{ fileName: string; reason: string }>;
  }> {
    await this.init();
    let migrated = 0;
    let skipped = 0;
    const failed: Array<{ fileName: string; reason: string }> = [];
    const urlMap = new Map<string, string>();

    for (const asset of this.state.media || []) {
      if (asset.storageProvider !== 'local') {
        skipped += 1;
        continue;
      }
      const cleanName = path.basename(asset.fileName || '');
      const localPath = path.resolve(UPLOADS_DIR, cleanName);
      if (!localPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(localPath)) {
        skipped += 1;
        continue;
      }
      try {
        const buffer = fs.readFileSync(localPath);
        const uploaded = await uploader({
          buffer,
          objectKey: `${asset.scope}/${cleanName}`,
          fileName: cleanName,
          mimeType: asset.mimeType || 'application/octet-stream',
        });
        if (!uploaded) {
          throw new Error('Penyimpanan cloud (R2 / Supabase Storage) belum terkonfigurasi.');
        }
        const oldUrl = asset.url;
        urlMap.set(oldUrl, uploaded.url);
        asset.url = uploaded.url;
        asset.storageProvider = uploaded.storageProvider;
        migrated += 1;
      } catch (err) {
        failed.push({
          fileName: cleanName,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (urlMap.size > 0) {
      const replaceUrl = (u?: string) => (u ? urlMap.get(u) ?? u : u);
      for (const p of this.state.products) {
        p.thumbnailUrl = replaceUrl(p.thumbnailUrl) ?? p.thumbnailUrl;
        if (Array.isArray(p.galleryUrls)) {
          p.galleryUrls = p.galleryUrls.map((g) => urlMap.get(g) ?? g);
        }
      }
      for (const bl of this.state.businessLines) {
        bl.logoUrl = replaceUrl(bl.logoUrl);
      }
      for (const acc of this.state.cashBankAccounts) {
        acc.qrisImageUrl = replaceUrl(acc.qrisImageUrl);
      }
      for (const ord of this.state.orders) {
        ord.paymentProofUrl = replaceUrl(ord.paymentProofUrl);
        ord.paymentQrisUrl = replaceUrl(ord.paymentQrisUrl);
      }
      for (const cost of this.state.costs) {
        cost.proofUrl = replaceUrl(cost.proofUrl);
      }
      for (const tx of this.state.expenseTransactions) {
        for (const item of tx.items || []) {
          item.proofUrl = replaceUrl(item.proofUrl);
        }
      }
      if (this.state.homepageMedia) {
        this.state.homepageMedia.heroImageUrl =
          replaceUrl(this.state.homepageMedia.heroImageUrl) ??
          this.state.homepageMedia.heroImageUrl;
        this.state.homepageMedia.queinviteImageUrl =
          replaceUrl(this.state.homepageMedia.queinviteImageUrl) ??
          this.state.homepageMedia.queinviteImageUrl;
        this.state.homepageMedia.guestlyImageUrl =
          replaceUrl(this.state.homepageMedia.guestlyImageUrl) ??
          this.state.homepageMedia.guestlyImageUrl;
        this.state.homepageMedia.webappImageUrl =
          replaceUrl(this.state.homepageMedia.webappImageUrl) ??
          this.state.homepageMedia.webappImageUrl;
      }
      await this.persist();
    }

    return { migrated, skipped, failed };
  }

  private toPublicUser(user: StoredUser): PublicUser {
    const { passwordHash: _removed, ...rest } = user;
    return rest;
  }

  public async getBootstrapStatus(): Promise<{
    needsSuperAdminSetup: boolean;
    envAdminConfigured: boolean;
  }> {
    await this.init();
    const envConfigured = Boolean(process.env.ADMIN_INITIAL_PASSWORD?.trim());
    const hasClaimedSuperAdmin = this.state.users.some(
      (u) => u.role === 'super_admin' && Boolean(u.passwordHash),
    );
    return {
      needsSuperAdminSetup: !envConfigured && !hasClaimedSuperAdmin,
      envAdminConfigured: envConfigured,
    };
  }

  public async bootstrapSuperAdmin(input: {
    name: string;
    email: string;
    phone: string;
    password: string;
  }): Promise<PublicUser> {
    await this.init();
    const status = await this.getBootstrapStatus();
    if (!status.needsSuperAdminSetup) {
      throw new Error('Akun Super Admin sudah diaktifkan sebelumnya.');
    }

    const cleanEmail = input.email.trim().toLowerCase();
    const existing = this.state.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existing) {
      existing.role = 'super_admin';
      existing.name = input.name.trim();
      existing.phone = input.phone.trim();
      existing.passwordHash = hashPassword(input.password);
      existing.isActive = true;
      await this.persist();
      return this.toPublicUser(existing);
    }

    const newAdmin: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      userCode: this.generateNextUserCode(),
      name: input.name.trim(),
      email: cleanEmail,
      phone: input.phone.trim(),
      role: 'super_admin',
      passwordHash: hashPassword(input.password),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.users.unshift(newAdmin);
    await this.persist();
    return this.toPublicUser(newAdmin);
  }

  public async authenticateUser(email: string, password: string): Promise<PublicUser | null> {
    await this.init();
    const cleanEmail = email.trim().toLowerCase();
    const envPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim();

    const user = this.state.users.find((u) => u.email.toLowerCase() === cleanEmail);

    // If ADMIN_INITIAL_PASSWORD env var is set, allow logging into super_admin with it
    if (envPassword && password === envPassword) {
      if (user && user.role === 'super_admin') {
        return user.isActive ? this.toPublicUser(user) : null;
      }
      if (!user && !this.state.users.some((u) => u.role === 'super_admin')) {
        const created: StoredUser = {
          id: `usr-${crypto.randomUUID().slice(0, 8)}`,
          userCode: this.generateNextUserCode(),
          name: 'Super Admin MCD',
          email: cleanEmail,
          phone: '6281100000001',
          role: 'super_admin',
          passwordHash: '',
          isActive: true,
          createdAt: new Date().toISOString(),
        };
        this.state.users.unshift(created);
        await this.persist();
        return this.toPublicUser(created);
      }
    }

    if (!user || !user.isActive || !user.passwordHash) return null;
    if (!verifyPassword(password, user.passwordHash)) return null;
    return this.toPublicUser(user);
  }

  public async registerClient(input: {
    name: string;
    email: string;
    phone: string;
    password: string;
  }): Promise<PublicUser> {
    await this.init();
    const cleanEmail = input.email.trim().toLowerCase();
    const existing = this.state.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existing && existing.passwordHash) {
      throw new Error('Email ini sudah terdaftar. Silakan masuk menggunakan kata sandi Anda.');
    }

    if (existing && !existing.passwordHash) {
      existing.name = input.name.trim();
      existing.phone = input.phone.trim();
      existing.passwordHash = hashPassword(input.password);
      existing.isActive = true;
      await this.persist();
      return this.toPublicUser(existing);
    }

    const client: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      userCode: this.generateNextUserCode(),
      name: input.name.trim(),
      email: cleanEmail,
      phone: input.phone.trim(),
      role: 'client',
      passwordHash: hashPassword(input.password),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(client);

    // Attach historical orders with matching email
    for (const order of this.state.orders) {
      if (order.clientEmail.toLowerCase() === cleanEmail && !order.clientUserId) {
        order.clientUserId = client.id;
      }
    }

    await this.persist();
    return this.toPublicUser(client);
  }

  private sanitizeAddress(addr?: Partial<UserAddress>): UserAddress | undefined {
    if (!addr) return undefined;
    return {
      provinceId: (addr.provinceId || '').trim(),
      provinceName: (addr.provinceName || '').trim(),
      regencyId: (addr.regencyId || '').trim(),
      regencyName: (addr.regencyName || '').trim(),
      districtId: (addr.districtId || '').trim(),
      districtName: (addr.districtName || '').trim(),
      villageId: (addr.villageId || '').trim(),
      villageName: (addr.villageName || '').trim(),
      postalCode: (addr.postalCode || '').trim(),
      streetAddress: (addr.streetAddress || '').trim(),
    };
  }

  private sanitizeDiscountRule(rule?: Partial<UserDiscountRule>): UserDiscountRule | undefined {
    if (!rule || !rule.type || rule.type === 'none') {
      return { type: 'none', value: 0 };
    }
    const cleanType = rule.type;
    const rawVal = Number(rule.value) || 0;
    const cleanValue =
      cleanType === 'fixed'
        ? Math.max(0, Math.round(rawVal))
        : Math.max(0, Math.min(100, rawVal));
    const minOrderAmount =
      rule.minOrderAmount !== undefined && Number(rule.minOrderAmount) > 0
        ? Math.round(Number(rule.minOrderAmount))
        : undefined;
    const maxDiscountAmount =
      rule.maxDiscountAmount !== undefined && Number(rule.maxDiscountAmount) > 0
        ? Math.round(Number(rule.maxDiscountAmount))
        : undefined;
    return {
      type: cleanType,
      value: cleanValue,
      minOrderAmount,
      maxDiscountAmount,
    };
  }

  private sanitizeMarketDiscounts(
    raw?: Record<string, Partial<UserDiscountRule>>,
  ): UserMarketDiscountMap | undefined {
    if (!raw) return undefined;
    const result: UserMarketDiscountMap = {};
    for (const [key, rule] of Object.entries(raw)) {
      const clean = this.sanitizeDiscountRule(rule);
      if (clean) result[key] = clean;
    }
    return result;
  }

  public async getUserById(id: string): Promise<PublicUser | null> {
    await this.init();
    const found = this.state.users.find((u) => u.id === id);
    return found ? this.toPublicUser(found) : null;
  }

  public async listUsers(): Promise<PublicUser[]> {
    await this.init();
    return this.state.users.map((u) => this.toPublicUser(u));
  }

  public async createUser(input: {
    name: string;
    email: string;
    phone: string;
    role: UserRole;
    password: string;
    birthPlace?: string;
    birthDate?: string;
    address?: Partial<UserAddress>;
    marketBusinessLineKeys?: BusinessLineKey[];
    discountSetting?: Partial<UserDiscountRule>;
    marketDiscounts?: Record<string, Partial<UserDiscountRule>>;
    partnerCode?: string;
    commissionRatePct?: number;
  }): Promise<PublicUser> {
    await this.init();
    const cleanEmail = input.email.trim().toLowerCase();
    if (this.state.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw new Error('Email sudah digunakan oleh akun lain.');
    }

    let finalPartnerCode = input.partnerCode?.trim().toUpperCase();
    if (input.role === 'partner' && !finalPartnerCode) {
      finalPartnerCode = `PARTNER-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    }

    if (
      finalPartnerCode &&
      this.state.users.some((u) => u.partnerCode?.toUpperCase() === finalPartnerCode)
    ) {
      throw new Error('Kode Partner sudah digunakan. Gunakan kode unik lain.');
    }

    const validLineKeys = new Set(this.state.businessLines.map((b) => b.key));
    const cleanMarkets = Array.isArray(input.marketBusinessLineKeys)
      ? Array.from(new Set(input.marketBusinessLineKeys.filter((k) => validLineKeys.has(k))))
      : [];

    const created: StoredUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      userCode: this.generateNextUserCode(),
      name: input.name.trim(),
      email: cleanEmail,
      phone: input.phone.trim(),
      role: input.role,
      birthPlace: input.birthPlace?.trim() || undefined,
      birthDate: input.birthDate?.trim() || undefined,
      address: this.sanitizeAddress(input.address),
      marketBusinessLineKeys: cleanMarkets,
      discountSetting: this.sanitizeDiscountRule(input.discountSetting),
      marketDiscounts: this.sanitizeMarketDiscounts(input.marketDiscounts),
      partnerCode: input.role === 'partner' ? finalPartnerCode : undefined,
      commissionRatePct:
        input.role === 'partner' ? Math.max(0, Math.min(50, input.commissionRatePct ?? 15)) : undefined,
      passwordHash: hashPassword(input.password),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.users.unshift(created);
    await this.persist();
    return this.toPublicUser(created);
  }

  public async syncWordpressUsers(
    entries: Array<{
      wpUserId?: string;
      email: string;
      name?: string;
      username?: string;
      roles?: string[];
      phone?: string;
      partnerCode?: string;
    }>,
  ): Promise<{
    created: PublicUser[];
    skippedExisting: string[];
    skippedNonAuthor: string[];
    skippedInvalid: number;
  }> {
    await this.init();

    const existingEmails = new Set(this.state.users.map((u) => u.email.trim().toLowerCase()));
    const existingPartnerCodes = new Set(
      this.state.users
        .map((u) => u.partnerCode?.trim().toUpperCase())
        .filter((c): c is string => Boolean(c)),
    );

    const hasQueinvite = this.state.businessLines.some((b) => b.key === 'queinvite');
    const defaultMarkets: BusinessLineKey[] = hasQueinvite ? ['queinvite'] : [];

    const created: PublicUser[] = [];
    const skippedExisting: string[] = [];
    const skippedNonAuthor: string[] = [];
    let skippedInvalid = 0;
    const nowIso = new Date().toISOString();

    for (const raw of entries) {
      const cleanEmail = (raw.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        skippedInvalid += 1;
        continue;
      }

      const normalizedRoles = (raw.roles || [])
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean);
      const isAuthor = normalizedRoles.includes('author');
      if (!isAuthor) {
        skippedNonAuthor.push(cleanEmail);
        continue;
      }

      if (existingEmails.has(cleanEmail)) {
        skippedExisting.push(cleanEmail);
        continue;
      }

      const fallbackName = raw.username?.trim() || cleanEmail.split('@')[0] || 'Partner WordPress';
      const cleanName = (raw.name || fallbackName).trim().slice(0, 120);
      const cleanPhone = (raw.phone || '').replace(/[^\d+]/g, '').slice(0, 24);

      let finalPartnerCode = raw.partnerCode
        ?.trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32);
      if (!finalPartnerCode || existingPartnerCodes.has(finalPartnerCode)) {
        do {
          finalPartnerCode = `PARTNER-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        } while (existingPartnerCodes.has(finalPartnerCode));
      }

      const newUser: StoredUser = {
        id: `usr-${crypto.randomUUID().slice(0, 8)}`,
        userCode: this.generateNextUserCode(),
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        role: 'partner',
        marketBusinessLineKeys: [...defaultMarkets],
        discountSetting: { type: 'none', value: 0 },
        marketDiscounts: {},
        partnerCode: finalPartnerCode,
        commissionRatePct: 0,
        // WordPress password is never copied; admin can set a portal password later if needed.
        passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
        isActive: true,
        createdAt: nowIso,
      };

      this.state.users.unshift(newUser);
      existingEmails.add(cleanEmail);
      existingPartnerCodes.add(finalPartnerCode);
      created.push(this.toPublicUser(newUser));
    }

    // Single batch write to local store and Supabase snapshot
    if (created.length > 0) {
      await this.persist();
    }

    return { created, skippedExisting, skippedNonAuthor, skippedInvalid };
  }

  public async updateUser(
    id: string,
    patch: {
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
      newPassword?: string;
    },
  ): Promise<PublicUser> {
    await this.init();
    const user = this.state.users.find((u) => u.id === id);
    if (!user) throw new Error('Pengguna tidak ditemukan.');

    if (patch.email !== undefined) {
      const nextEmail = patch.email.trim().toLowerCase();
      if (
        nextEmail &&
        nextEmail !== user.email.toLowerCase() &&
        this.state.users.some((u) => u.id !== id && u.email.toLowerCase() === nextEmail)
      ) {
        throw new Error('Email sudah digunakan oleh akun lain.');
      }
      if (nextEmail) user.email = nextEmail;
    }
    if (patch.name !== undefined) user.name = patch.name.trim();
    if (patch.phone !== undefined) user.phone = patch.phone.trim();
    if (patch.role !== undefined) user.role = patch.role;
    if (patch.isActive !== undefined) user.isActive = patch.isActive;
    if (patch.birthPlace !== undefined) user.birthPlace = patch.birthPlace.trim() || undefined;
    if (patch.birthDate !== undefined) user.birthDate = patch.birthDate.trim() || undefined;
    if (patch.address !== undefined) user.address = this.sanitizeAddress(patch.address);
    if (patch.marketBusinessLineKeys !== undefined) {
      const validLineKeys = new Set(this.state.businessLines.map((b) => b.key));
      user.marketBusinessLineKeys = Array.from(
        new Set(patch.marketBusinessLineKeys.filter((k) => validLineKeys.has(k))),
      );
    }
    if (patch.discountSetting !== undefined) {
      user.discountSetting = this.sanitizeDiscountRule(patch.discountSetting);
    }
    if (patch.marketDiscounts !== undefined) {
      user.marketDiscounts = this.sanitizeMarketDiscounts(patch.marketDiscounts);
    }
    if (patch.commissionRatePct !== undefined) {
      user.commissionRatePct = Math.max(0, Math.min(50, patch.commissionRatePct));
    }
    if (patch.partnerCode !== undefined && patch.partnerCode.trim()) {
      user.partnerCode = patch.partnerCode.trim().toUpperCase();
    }
    if (patch.newPassword && patch.newPassword.trim().length >= 6) {
      user.passwordHash = hashPassword(patch.newPassword.trim());
    }
    await this.persist();
    return this.toPublicUser(user);
  }

  public async listBusinessLines(): Promise<BusinessLine[]> {
    await this.init();
    return this.state.businessLines;
  }

  public async createBusinessLine(input: {
    name: string;
    key?: string;
    tagline?: string;
    invoicePrefix?: string;
    targetMarginPct?: number;
    description?: string;
    logoUrl?: string;
  }): Promise<BusinessLine> {
    await this.init();
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Nama Lini Bisnis wajib diisi.');

    const cleanKey = (
      input.key?.trim() ||
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
    ).toLowerCase();

    if (!cleanKey) throw new Error('Kode key Lini Bisnis tidak valid.');
    if (this.state.businessLines.some((b) => b.key.toLowerCase() === cleanKey)) {
      throw new Error(`Lini Bisnis dengan key "${cleanKey}" sudah ada.`);
    }

    const prefixLetters = cleanName
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 2)
      .toUpperCase()
      .padEnd(2, 'X');
    const created: BusinessLine = {
      id: `bl-${cleanKey}`,
      key: cleanKey,
      name: cleanName,
      tagline: input.tagline?.trim() || `Layanan ${cleanName}`,
      invoicePrefix: (input.invoicePrefix?.trim() || `INV-${prefixLetters}`).toUpperCase(),
      targetMarginPct: Math.max(0, Math.min(100, Number(input.targetMarginPct ?? 60))),
      description: input.description?.trim() || `Unit bisnis ${cleanName} di bawah Media Creative Digital.`,
      logoUrl: input.logoUrl?.trim() || undefined,
    };
    this.state.businessLines.push(created);
    await this.persist();
    return created;
  }

  public async updateBusinessLine(
    id: string,
    patch: {
      name?: string;
      tagline?: string;
      invoicePrefix?: string;
      targetMarginPct?: number;
      description?: string;
      logoUrl?: string;
    },
  ): Promise<BusinessLine> {
    await this.init();
    const bl = this.state.businessLines.find((b) => b.id === id);
    if (!bl) throw new Error('Lini Bisnis tidak ditemukan.');

    if (patch.name !== undefined && patch.name.trim()) {
      bl.name = patch.name.trim();
      for (const p of this.state.products) {
        if (p.businessLineId === bl.id || p.businessLineKey === bl.key) {
          p.businessLineName = bl.name;
        }
      }
    }
    if (patch.tagline !== undefined) bl.tagline = patch.tagline.trim();
    if (patch.invoicePrefix !== undefined && patch.invoicePrefix.trim()) {
      bl.invoicePrefix = patch.invoicePrefix.trim().toUpperCase();
    }
    if (patch.targetMarginPct !== undefined) {
      bl.targetMarginPct = Math.max(0, Math.min(100, Number(patch.targetMarginPct)));
    }
    if (patch.description !== undefined) bl.description = patch.description.trim();
    if (patch.logoUrl !== undefined) {
      bl.logoUrl = patch.logoUrl.trim() || undefined;
    }

    await this.persist();
    return bl;
  }

  public async deleteBusinessLine(id: string): Promise<void> {
    await this.init();
    const idx = this.state.businessLines.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Lini Bisnis tidak ditemukan.');
    const target = this.state.businessLines[idx];

    const hasProducts = this.state.products.some(
      (p) => p.businessLineId === id || p.businessLineKey === target.key,
    );
    if (hasProducts) {
      throw new Error('Lini Bisnis masih memiliki produk di katalog. Hapus atau pindahkan produk terlebih dahulu.');
    }

    this.state.businessLines.splice(idx, 1);
    await this.persist();
  }

  public async listProductCategories(): Promise<ProductCategory[]> {
    await this.init();
    if (!Array.isArray(this.state.productCategories)) {
      const derived = deriveCategoriesFromProducts(this.state.products || []);
      this.state.productCategories = derived.categories;
      this.state.productCategoryCounter = derived.nextCounter;
      await this.persist();
    }
    return this.state.productCategories;
  }

  public async createProductCategory(input: {
    name: string;
    businessLineKey?: BusinessLineKey;
    description?: string;
    isActive?: boolean;
  }): Promise<ProductCategory> {
    await this.init();
    if (!Array.isArray(this.state.productCategories)) {
      this.state.productCategories = [];
    }
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Nama Kategori wajib diisi.');

    const cleanSlug = slugifyCategoryName(cleanName);
    if (!cleanSlug) throw new Error('Nama Kategori tidak valid.');

    if (
      this.state.productCategories.some(
        (c) => c.name.trim().toLowerCase() === cleanName.toLowerCase() || c.slug === cleanSlug,
      )
    ) {
      throw new Error(`Kategori "${cleanName}" sudah ada.`);
    }

    let counter =
      typeof this.state.productCategoryCounter === 'number' && this.state.productCategoryCounter >= 1
        ? this.state.productCategoryCounter
        : this.state.productCategories.length + 1;
    let cleanCode = `KAT${String(counter).padStart(3, '0')}`;
    while (this.state.productCategories.some((c) => c.code.toUpperCase() === cleanCode)) {
      counter += 1;
      cleanCode = `KAT${String(counter).padStart(3, '0')}`;
    }
    this.state.productCategoryCounter = counter + 1;

    const cleanLineKey = input.businessLineKey?.trim() || undefined;
    if (cleanLineKey && !this.state.businessLines.some((b) => b.key === cleanLineKey)) {
      throw new Error('Lini Bisnis yang dipilih tidak ditemukan.');
    }

    const now = new Date().toISOString();
    const created: ProductCategory = {
      id: `cat-${crypto.randomUUID().slice(0, 8)}`,
      code: cleanCode,
      name: cleanName,
      slug: cleanSlug,
      businessLineKey: cleanLineKey,
      description: input.description?.trim() || '',
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };

    this.state.productCategories.push(created);
    await this.persist();
    return created;
  }

  public async updateProductCategory(
    id: string,
    patch: {
      name?: string;
      businessLineKey?: BusinessLineKey | '';
      description?: string;
      isActive?: boolean;
    },
  ): Promise<ProductCategory> {
    await this.init();
    if (!Array.isArray(this.state.productCategories)) {
      this.state.productCategories = [];
    }
    const cat = this.state.productCategories.find((c) => c.id === id);
    if (!cat) throw new Error('Kategori tidak ditemukan.');

    if (patch.name !== undefined) {
      const cleanName = patch.name.trim();
      if (!cleanName) throw new Error('Nama Kategori wajib diisi.');
      const cleanSlug = slugifyCategoryName(cleanName);
      if (!cleanSlug) throw new Error('Nama Kategori tidak valid.');

      const duplicate = this.state.productCategories.some(
        (c) =>
          c.id !== id &&
          (c.name.trim().toLowerCase() === cleanName.toLowerCase() || c.slug === cleanSlug),
      );
      if (duplicate) {
        throw new Error(`Kategori "${cleanName}" sudah ada.`);
      }

      const oldNameLower = cat.name.trim().toLowerCase();
      cat.name = cleanName;
      cat.slug = cleanSlug;

      for (const p of this.state.products) {
        if ((p.category || '').trim().toLowerCase() === oldNameLower) {
          p.category = cleanName;
        }
      }
    }

    if (patch.businessLineKey !== undefined) {
      const cleanLineKey = patch.businessLineKey.trim() || undefined;
      if (cleanLineKey && !this.state.businessLines.some((b) => b.key === cleanLineKey)) {
        throw new Error('Lini Bisnis yang dipilih tidak ditemukan.');
      }
      cat.businessLineKey = cleanLineKey;
    }

    if (patch.description !== undefined) {
      cat.description = patch.description.trim();
    }

    if (typeof patch.isActive === 'boolean') {
      cat.isActive = patch.isActive;
    }

    cat.updatedAt = new Date().toISOString();
    await this.persist();
    return cat;
  }

  public async deleteProductCategory(id: string): Promise<void> {
    await this.init();
    if (!Array.isArray(this.state.productCategories)) {
      this.state.productCategories = [];
    }
    const idx = this.state.productCategories.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error('Kategori tidak ditemukan.');
    const target = this.state.productCategories[idx];
    const targetNameLower = target.name.trim().toLowerCase();

    const usedCount = this.state.products.filter(
      (p) => (p.category || '').trim().toLowerCase() === targetNameLower,
    ).length;
    if (usedCount > 0) {
      throw new Error(
        `Kategori "${target.name}" masih digunakan oleh ${usedCount} produk. Ubah kategori produk terlebih dahulu.`,
      );
    }

    this.state.productCategories.splice(idx, 1);
    await this.persist();
  }

  public async getHomepageMedia(): Promise<HomepageMediaSettings> {
    await this.init();
    const saved = this.state.homepageMedia;
    return {
      heroImageUrl: saved?.heroImageUrl?.trim() || DEFAULT_HOMEPAGE_MEDIA.heroImageUrl,
      queinviteImageUrl:
        saved?.queinviteImageUrl?.trim() || DEFAULT_HOMEPAGE_MEDIA.queinviteImageUrl,
      guestlyImageUrl: saved?.guestlyImageUrl?.trim() || DEFAULT_HOMEPAGE_MEDIA.guestlyImageUrl,
      webappImageUrl: saved?.webappImageUrl?.trim() || DEFAULT_HOMEPAGE_MEDIA.webappImageUrl,
      updatedAt: saved?.updatedAt,
      updatedBy: saved?.updatedBy,
    };
  }

  public async updateHomepageMedia(
    input: Partial<
      Pick<
        HomepageMediaSettings,
        'heroImageUrl' | 'queinviteImageUrl' | 'guestlyImageUrl' | 'webappImageUrl'
      >
    >,
    actorName: string,
  ): Promise<HomepageMediaSettings> {
    await this.init();
    const current = await this.getHomepageMedia();
    const next: HomepageMediaSettings = {
      heroImageUrl:
        input.heroImageUrl !== undefined
          ? input.heroImageUrl.trim() || DEFAULT_HOMEPAGE_MEDIA.heroImageUrl
          : current.heroImageUrl,
      queinviteImageUrl:
        input.queinviteImageUrl !== undefined
          ? input.queinviteImageUrl.trim() || DEFAULT_HOMEPAGE_MEDIA.queinviteImageUrl
          : current.queinviteImageUrl,
      guestlyImageUrl:
        input.guestlyImageUrl !== undefined
          ? input.guestlyImageUrl.trim() || DEFAULT_HOMEPAGE_MEDIA.guestlyImageUrl
          : current.guestlyImageUrl,
      webappImageUrl:
        input.webappImageUrl !== undefined
          ? input.webappImageUrl.trim() || DEFAULT_HOMEPAGE_MEDIA.webappImageUrl
          : current.webappImageUrl,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
    };
    this.state.homepageMedia = next;
    await this.persist();
    return next;
  }

  public async getCatalog(): Promise<{
    businessLines: BusinessLine[];
    products: Product[];
    partnerCodes: Array<{ code: string; name: string }>;
    paymentMethods: CashBankAccount[];
    homepageMedia: HomepageMediaSettings;
  }> {
    await this.init();
    return {
      businessLines: this.state.businessLines,
      products: this.state.products.filter((p) => p.isActive),
      partnerCodes: this.state.users
        .filter((u) => u.role === 'partner' && u.isActive && u.partnerCode)
        .map((u) => ({ code: u.partnerCode!, name: u.name })),
      paymentMethods: (this.state.cashBankAccounts || []).filter(
        (acc) => acc.isActive && acc.showInCatalog,
      ),
      homepageMedia: await this.getHomepageMedia(),
    };
  }

  public async listAllProducts(): Promise<Product[]> {
    await this.init();
    return this.state.products;
  }

  public async createProduct(input: {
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
  }): Promise<Product> {
    await this.init();
    const bl = this.state.businessLines.find((b) => b.key === input.businessLineKey);
    if (!bl) throw new Error('Lini bisnis tidak valid.');

    const rawScheme = input.billingScheme;
    const billingScheme: ProductBillingScheme =
      rawScheme === 'monthly' || rawScheme === 'yearly' || rawScheme === 'one_time'
        ? rawScheme
        : 'one_time';

    const cleanDemoUrl = input.demoUrl?.trim() || '';
    if (cleanDemoUrl && !/^https?:\/\//i.test(cleanDemoUrl)) {
      throw new Error('Link Demo harus diawali dengan http:// atau https://');
    }

    const cleanThumbnail = input.thumbnailUrl?.trim() || '';
    const cleanGallery = Array.from(
      new Set(
        (Array.isArray(input.galleryUrls) ? input.galleryUrls : [])
          .map((u) => (typeof u === 'string' ? u.trim() : ''))
          .filter((u) => u.length > 0 && u !== cleanThumbnail),
      ),
    );

    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const product: Product = {
      id: `prod-${crypto.randomUUID().slice(0, 8)}`,
      businessLineId: bl.id,
      businessLineKey: bl.key,
      businessLineName: bl.name,
      name: input.name.trim(),
      slug: `${slugBase}-${crypto.randomBytes(2).toString('hex')}`,
      category: input.category.trim(),
      price: Math.max(0, Math.round(input.price)),
      baseCost: Math.max(0, Math.round(input.baseCost)),
      partnerCommissionPct: Math.max(0, Math.min(50, input.partnerCommissionPct)),
      billingScheme,
      deliveryDays: input.deliveryDays.trim(),
      summary: input.summary.trim(),
      features: (Array.isArray(input.features) ? input.features : [])
        .map((f) => f.trim())
        .filter((f) => f.length > 0),
      thumbnailUrl: cleanThumbnail,
      galleryUrls: cleanGallery,
      demoUrl: cleanDemoUrl || undefined,
      demoUsername: input.demoUsername?.trim() || undefined,
      demoPassword: input.demoPassword?.trim() || undefined,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.products.unshift(product);
    await this.persist();
    return product;
  }

  public async updateProduct(id: string, patch: Partial<Product>): Promise<Product> {
    await this.init();
    const product = this.state.products.find((p) => p.id === id);
    if (!product) throw new Error('Produk tidak ditemukan.');

    if (patch.name !== undefined) product.name = patch.name.trim();
    if (patch.category !== undefined) product.category = patch.category.trim();
    if (patch.price !== undefined) product.price = Math.max(0, Math.round(patch.price));
    if (patch.baseCost !== undefined) product.baseCost = Math.max(0, Math.round(patch.baseCost));
    if (patch.partnerCommissionPct !== undefined) {
      product.partnerCommissionPct = Math.max(0, Math.min(50, patch.partnerCommissionPct));
    }
    if (patch.billingScheme !== undefined) {
      if (
        patch.billingScheme !== 'one_time' &&
        patch.billingScheme !== 'monthly' &&
        patch.billingScheme !== 'yearly'
      ) {
        throw new Error('Skema langganan tidak valid.');
      }
      product.billingScheme = patch.billingScheme;
    }
    if (patch.deliveryDays !== undefined) product.deliveryDays = patch.deliveryDays.trim();
    if (patch.summary !== undefined) product.summary = patch.summary.trim();
    if (patch.features !== undefined) {
      product.features = (Array.isArray(patch.features) ? patch.features : [])
        .map((f) => (typeof f === 'string' ? f.trim() : ''))
        .filter((f) => f.length > 0);
    }
    if (patch.thumbnailUrl !== undefined) {
      product.thumbnailUrl = patch.thumbnailUrl.trim();
    }
    if (patch.galleryUrls !== undefined) {
      product.galleryUrls = Array.from(
        new Set(
          (Array.isArray(patch.galleryUrls) ? patch.galleryUrls : [])
            .map((u) => (typeof u === 'string' ? u.trim() : ''))
            .filter((u) => u.length > 0 && u !== product.thumbnailUrl),
        ),
      );
    }
    if (patch.demoUrl !== undefined) {
      const cleanDemoUrl = patch.demoUrl.trim();
      if (cleanDemoUrl && !/^https?:\/\//i.test(cleanDemoUrl)) {
        throw new Error('Link Demo harus diawali dengan http:// atau https://');
      }
      product.demoUrl = cleanDemoUrl || undefined;
    }
    if (patch.demoUsername !== undefined) {
      product.demoUsername = patch.demoUsername.trim() || undefined;
    }
    if (patch.demoPassword !== undefined) {
      product.demoPassword = patch.demoPassword.trim() || undefined;
    }
    if (patch.isActive !== undefined) product.isActive = patch.isActive;

    await this.persist();
    return product;
  }

  public async deleteProduct(id: string): Promise<void> {
    await this.init();
    this.state.products = this.state.products.filter((p) => p.id !== id);
    await this.persist();
  }

  public async createOrder(input: {
    productId: string;
    clientName: string;
    clientEmail: string;
    clientPhone: string;
    quantity: number;
    notes: string;
    partnerCode?: string;
    paymentMethodId?: string;
    actorUser?: PublicUser;
  }): Promise<OrderRecord> {
    await this.init();
    const product = this.state.products.find((p) => p.id === input.productId && p.isActive);
    if (!product) throw new Error('Produk yang dipilih tidak tersedia.');

    const bl = this.state.businessLines.find((b) => b.id === product.businessLineId)!;
    const qty = Math.max(1, Math.min(100, Math.round(input.quantity || 1)));

    let partner: StoredUser | undefined;
    const cleanCode = input.partnerCode?.trim().toUpperCase();
    if (cleanCode) {
      partner = this.state.users.find(
        (u) => u.role === 'partner' && u.isActive && u.partnerCode?.toUpperCase() === cleanCode,
      );
    } else if (input.actorUser?.role === 'partner') {
      partner = this.state.users.find((u) => u.id === input.actorUser!.id);
    }

    const totalAmount = product.price * qty;
    const estimatedCost = product.baseCost * qty;
    const commissionPct = partner
      ? partner.commissionRatePct ?? product.partnerCommissionPct
      : 0;
    const commissionAmount = partner ? Math.round((totalAmount * commissionPct) / 100) : 0;

    const now = new Date();
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const seq = String(this.state.invoiceCounter).padStart(3, '0');
    this.state.invoiceCounter += 1;

    const invoiceNumber = `${bl.invoicePrefix}-${ym}-${seq}`;
    const matchingClient = this.state.users.find(
      (u) => u.email.toLowerCase() === input.clientEmail.trim().toLowerCase(),
    );

    const catalogAccounts = (this.state.cashBankAccounts || []).filter(
      (a) => a.isActive && a.showInCatalog,
    );
    const chosenMethod = input.paymentMethodId
      ? catalogAccounts.find((a) => a.id === input.paymentMethodId)
      : catalogAccounts[0];
    const paymentAccountInfo = chosenMethod
      ? chosenMethod.accountNumber && chosenMethod.accountNumber !== '-'
        ? `${chosenMethod.bankName} ${chosenMethod.accountNumber} a.n. ${chosenMethod.accountHolder}`
        : `${chosenMethod.bankName} (${chosenMethod.accountHolder})`
      : undefined;

    const order: OrderRecord = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      invoiceNumber,
      businessLineId: bl.id,
      businessLineKey: bl.key,
      businessLineName: bl.name,
      productId: product.id,
      productName: product.name,
      clientName: input.clientName.trim(),
      clientEmail: input.clientEmail.trim().toLowerCase(),
      clientPhone: input.clientPhone.trim(),
      clientUserId:
        input.actorUser?.role === 'client' ? input.actorUser.id : matchingClient?.id,
      partnerCode: partner?.partnerCode,
      partnerId: partner?.id,
      partnerName: partner?.name,
      quantity: qty,
      unitPrice: product.price,
      discountAmount: 0,
      totalAmount,
      estimatedCost,
      commissionAmount,
      notes: input.notes.trim(),
      orderStatus: 'menunggu_bayar',
      paymentStatus: 'unpaid',
      paymentMethodId: chosenMethod?.id,
      paymentMethodName: chosenMethod?.name,
      paymentAccountInfo,
      paymentQrisUrl:
        chosenMethod?.accountType === 'qris' ? chosenMethod.qrisImageUrl : undefined,
      createdAt: now.toISOString(),
    };

    this.state.orders.unshift(order);
    await this.persist();
    return order;
  }

  public async findInvoicePublic(invoiceNumber: string): Promise<OrderRecord | null> {
    await this.init();
    const cleanInv = invoiceNumber.trim().toUpperCase();
    return this.state.orders.find((o) => o.invoiceNumber.toUpperCase() === cleanInv) ?? null;
  }

  public async listOrdersForUser(user: PublicUser): Promise<OrderRecord[]> {
    await this.init();
    if (user.role === 'super_admin' || user.role === 'admin') {
      return this.state.orders;
    }
    if (user.role === 'partner') {
      return this.state.orders.filter(
        (o) =>
          o.partnerId === user.id ||
          (user.partnerCode && o.partnerCode?.toUpperCase() === user.partnerCode.toUpperCase()),
      );
    }
    return this.state.orders.filter(
      (o) =>
        o.clientUserId === user.id || o.clientEmail.toLowerCase() === user.email.toLowerCase(),
    );
  }

  public async getOrderById(id: string): Promise<OrderRecord | null> {
    await this.init();
    return this.state.orders.find((o) => o.id === id) ?? null;
  }

  public async attachPaymentProof(orderId: string, proofUrl: string): Promise<OrderRecord> {
    await this.init();
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order tidak ditemukan.');
    order.paymentProofUrl = proofUrl;
    if (order.paymentStatus === 'unpaid') {
      order.paymentStatus = 'submitted';
      order.orderStatus = 'verifikasi_bayar';
    }
    await this.persist();
    return order;
  }

  public async verifyOrderPayment(orderId: string, recordedBy: string): Promise<OrderRecord> {
    await this.init();
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order tidak ditemukan.');

    if (order.paymentStatus !== 'paid') {
      order.paymentStatus = 'paid';
      order.paidAt = new Date().toISOString();
      if (order.orderStatus === 'menunggu_bayar' || order.orderStatus === 'verifikasi_bayar') {
        order.orderStatus = 'diproses';
      }

      const linkedSalesInvoice = (this.state.salesInvoices || []).find(
        (inv) => inv.linkedOrderId === order.id || inv.invoiceNumber === order.invoiceNumber,
      );

      // Automatically record estimated direct HPP cost if none recorded yet for this order
      // Split per business line when the linked invoice spans multiple business lines
      const hasOrderCost = this.state.costs.some((c) => c.orderId === order.id);
      if (!hasOrderCost && order.estimatedCost > 0) {
        const invItems = linkedSalesInvoice?.items ?? [];
        const uniqueLines = new Set(invItems.map((it) => it.businessLineKey));
        if (linkedSalesInvoice && uniqueLines.size > 1) {
          const lineGroups = new Map<
            BusinessLineKey,
            { key: BusinessLineKey; name: string; costWeight: number; subWeight: number; names: string[] }
          >();
          for (const it of invItems) {
            const prod = it.productId
              ? this.state.products.find((p) => p.id === it.productId)
              : undefined;
            const cur = lineGroups.get(it.businessLineKey) ?? {
              key: it.businessLineKey,
              name: it.businessLineName,
              costWeight: 0,
              subWeight: 0,
              names: [],
            };
            cur.costWeight += Math.max(0, (prod?.baseCost ?? 0) * it.qty);
            cur.subWeight += Math.max(0, it.subtotal ?? it.qty * it.unitPrice);
            if (it.productName) cur.names.push(it.productName);
            lineGroups.set(it.businessLineKey, cur);
          }
          const groups = Array.from(lineGroups.values());
          const useCostWeight = groups.some((g) => g.costWeight > 0);
          const weights = groups.map((g) => (useCostWeight ? g.costWeight : g.subWeight));
          const weightSum = weights.reduce((s, w) => s + w, 0);
          let largestIdx = 0;
          for (let i = 1; i < weights.length; i += 1) {
            if (weights[i] > weights[largestIdx]) largestIdx = i;
          }
          let allocated = 0;
          const parts = groups.map((_, idx) => {
            if (idx === largestIdx) return 0;
            const amt =
              weightSum > 0
                ? Math.round((order.estimatedCost * weights[idx]) / weightSum)
                : Math.floor(order.estimatedCost / groups.length);
            allocated += amt;
            return amt;
          });
          parts[largestIdx] = Math.max(0, order.estimatedCost - allocated);

          groups.forEach((g, idx) => {
            const amount = parts[idx];
            if (amount <= 0) return;
            const bl = this.state.businessLines.find((b) => b.key === g.key);
            const titleSuffix =
              g.names.length > 1
                ? `${g.names[0]} (+${g.names.length - 1} item lainnya)`
                : g.names[0] || g.name;
            this.state.costs.unshift({
              id: `cost-${crypto.randomUUID().slice(0, 8)}`,
              businessLineId: bl?.id || order.businessLineId,
              businessLineKey: g.key,
              businessLineName: bl?.name || g.name,
              orderId: order.id,
              invoiceNumber: order.invoiceNumber,
              category: 'produksi_vendor',
              title: `HPP Produksi ${titleSuffix}`,
              amount,
              expenseDate: order.paidAt!.slice(0, 10),
              notes: `Pencatatan biaya produksi otomatis dari verifikasi ${order.invoiceNumber}`,
              recordedBy,
              createdAt: order.paidAt!,
            });
          });
        } else {
          this.state.costs.unshift({
            id: `cost-${crypto.randomUUID().slice(0, 8)}`,
            businessLineId: order.businessLineId,
            businessLineKey: order.businessLineKey,
            businessLineName: order.businessLineName,
            orderId: order.id,
            invoiceNumber: order.invoiceNumber,
            category: 'produksi_vendor',
            title: `HPP Produksi ${order.productName}`,
            amount: order.estimatedCost,
            expenseDate: order.paidAt.slice(0, 10),
            notes: `Pencatatan biaya produksi otomatis dari verifikasi ${order.invoiceNumber}`,
            recordedBy,
            createdAt: order.paidAt,
          });
        }
      }

      // Automatically create partner commission ledger entry if order used a partner
      if (order.partnerId && order.partnerCode && order.commissionAmount > 0) {
        const alreadyLogged = this.state.commissions.some((c) => c.orderId === order.id);
        if (!alreadyLogged) {
          const pct =
            order.totalAmount > 0
              ? Number(((order.commissionAmount / order.totalAmount) * 100).toFixed(1))
              : 0;
          this.state.commissions.unshift({
            id: `com-${crypto.randomUUID().slice(0, 8)}`,
            partnerId: order.partnerId,
            partnerName: order.partnerName || 'Partner',
            partnerCode: order.partnerCode,
            orderId: order.id,
            invoiceNumber: order.invoiceNumber,
            businessLineName: order.businessLineName,
            productName: order.productName,
            orderTotal: order.totalAmount,
            commissionPct: pct,
            commissionAmount: order.commissionAmount,
            status: 'approved',
            createdAt: order.paidAt,
          });
        }
      }
      if (linkedSalesInvoice) {
        linkedSalesInvoice.paymentStatus = 'paid';
        linkedSalesInvoice.paidAmount = linkedSalesInvoice.totalAmount;
        linkedSalesInvoice.remainingAmount = 0;
        linkedSalesInvoice.paidAt = order.paidAt;
        linkedSalesInvoice.updatedAt = order.paidAt;
      }
    }

    await this.persist();
    return order;
  }

  public async updateOrderStatus(orderId: string, status: OrderStatus): Promise<OrderRecord> {
    await this.init();
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) throw new Error('Order tidak ditemukan.');
    order.orderStatus = status;
    if (status === 'selesai') {
      const linkedSo = this.state.salesOrders.find(
        (so) => so.linkedInvoiceNumber === order.invoiceNumber,
      );
      if (linkedSo) {
        linkedSo.status = 'completed';
        linkedSo.updatedAt = new Date().toISOString();
      }
    }
    await this.persist();
    return order;
  }

  public async listCosts(): Promise<CostEntry[]> {
    await this.init();
    return this.state.costs;
  }

  public async createCost(input: {
    businessLineKey: BusinessLineKey | 'holding';
    orderId?: string;
    category: CostCategory;
    title: string;
    amount: number;
    expenseDate: string;
    notes: string;
    cashBankAccountId?: string;
    proofUrl?: string;
    recordedBy: string;
    actorRole?: UserRole;
  }): Promise<CostEntry> {
    await this.init();
    let blId = 'holding';
    let blName = 'Holding (Media Creative Digital)';
    if (input.businessLineKey !== 'holding') {
      const bl = this.state.businessLines.find((b) => b.key === input.businessLineKey);
      if (!bl) throw new Error('Lini bisnis tidak ditemukan.');
      blId = bl.id;
      blName = bl.name;
    }

    let linkedOrder: OrderRecord | undefined;
    if (input.orderId) {
      linkedOrder = this.state.orders.find((o) => o.id === input.orderId);
    }

    let linkedAccount: CashBankAccount | undefined;
    if (input.cashBankAccountId) {
      linkedAccount = this.state.cashBankAccounts.find((a) => a.id === input.cashBankAccountId);
    }

    const cleanProofUrl = input.proofUrl?.trim() || '';
    const todayDate = new Date().toISOString().slice(0, 10);
    const effectiveExpenseDate =
      input.actorRole === 'super_admin' ? input.expenseDate.trim() || todayDate : todayDate;

    const entry: CostEntry = {
      id: `cost-${crypto.randomUUID().slice(0, 8)}`,
      businessLineId: blId,
      businessLineKey: input.businessLineKey,
      businessLineName: blName,
      orderId: linkedOrder?.id,
      invoiceNumber: linkedOrder?.invoiceNumber,
      category: input.category,
      title: input.title.trim(),
      amount: Math.max(0, Math.round(input.amount)),
      expenseDate: effectiveExpenseDate,
      notes: input.notes.trim(),
      cashBankAccountId: linkedAccount?.id,
      cashBankAccountName: linkedAccount ? `${linkedAccount.name} (${linkedAccount.bankName})` : undefined,
      proofUrl: cleanProofUrl || undefined,
      recordedBy: input.recordedBy,
      createdAt: new Date().toISOString(),
    };

    this.state.costs.unshift(entry);
    await this.persist();
    return entry;
  }

  public async updateCost(
    id: string,
    patch: {
      businessLineKey?: BusinessLineKey | 'holding';
      orderId?: string | null;
      category?: CostCategory;
      title?: string;
      amount?: number;
      expenseDate?: string;
      notes?: string;
      cashBankAccountId?: string | null;
      proofUrl?: string | null;
    },
    actorUser?: PublicUser,
  ): Promise<CostEntry> {
    await this.init();
    const entry = this.state.costs.find((c) => c.id === id);
    if (!entry) throw new Error('Catatan pengeluaran tidak ditemukan.');

    if (patch.businessLineKey !== undefined) {
      if (patch.businessLineKey === 'holding') {
        entry.businessLineId = 'holding';
        entry.businessLineKey = 'holding';
        entry.businessLineName = 'Holding (Media Creative Digital)';
      } else {
        const bl = this.state.businessLines.find((b) => b.key === patch.businessLineKey);
        if (!bl) throw new Error('Lini bisnis tidak ditemukan.');
        entry.businessLineId = bl.id;
        entry.businessLineKey = bl.key;
        entry.businessLineName = bl.name;
      }
    }

    if (patch.orderId !== undefined) {
      if (!patch.orderId) {
        entry.orderId = undefined;
        entry.invoiceNumber = undefined;
      } else {
        const linkedOrder = this.state.orders.find((o) => o.id === patch.orderId);
        entry.orderId = linkedOrder?.id;
        entry.invoiceNumber = linkedOrder?.invoiceNumber;
      }
    }

    if (patch.cashBankAccountId !== undefined) {
      if (!patch.cashBankAccountId) {
        entry.cashBankAccountId = undefined;
        entry.cashBankAccountName = undefined;
      } else {
        const linkedAccount = this.state.cashBankAccounts.find(
          (a) => a.id === patch.cashBankAccountId,
        );
        entry.cashBankAccountId = linkedAccount?.id;
        entry.cashBankAccountName = linkedAccount
          ? `${linkedAccount.name} (${linkedAccount.bankName})`
          : undefined;
      }
    }

    if (patch.category !== undefined) {
      if (
        patch.category !== 'produksi_vendor' &&
        patch.category !== 'infrastruktur_r2' &&
        patch.category !== 'marketing' &&
        patch.category !== 'operasional' &&
        patch.category !== 'kendaraan'
      ) {
        throw new Error('Kategori pengeluaran tidak valid.');
      }
      entry.category = patch.category;
    }

    if (patch.title !== undefined) {
      const cleanTitle = patch.title.trim();
      if (!cleanTitle) throw new Error('Judul pengeluaran wajib diisi.');
      entry.title = cleanTitle;
    }

    if (patch.amount !== undefined) {
      const numeric = Number(patch.amount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        throw new Error('Nominal pengeluaran harus lebih dari 0.');
      }
      entry.amount = Math.round(numeric);
    }

    if (patch.expenseDate !== undefined) {
      const cleanDate = patch.expenseDate.trim();
      if (!cleanDate) throw new Error('Tanggal pengeluaran wajib diisi.');
      if (actorUser?.role !== 'super_admin' && cleanDate !== entry.expenseDate) {
        throw new Error('Hanya Super Admin yang diperbolehkan mengubah tanggal transaksi.');
      }
      entry.expenseDate = cleanDate;
    }

    if (patch.notes !== undefined) {
      entry.notes = patch.notes.trim();
    }

    if (patch.proofUrl !== undefined) {
      entry.proofUrl = patch.proofUrl?.trim() || undefined;
    }

    await this.persist();
    return entry;
  }

  public async deleteCost(id: string): Promise<void> {
    await this.init();
    this.state.costs = this.state.costs.filter((c) => c.id !== id);
    await this.persist();
  }

  // ── Multi-Line Expense Transactions (CE-xxxx) ──────────────────────────────
  private generateNextExpenseCode(dateIso?: string): string {
    const d = dateIso ? new Date(dateIso) : new Date();
    const year = Number.isNaN(d.getFullYear()) ? new Date().getFullYear() : d.getFullYear();
    const month = Number.isNaN(d.getMonth()) ? new Date().getMonth() + 1 : d.getMonth() + 1;
    const yyyymm = `${year}${String(month).padStart(2, '0')}`;
    const prefix = `CE${yyyymm}`;

    let maxSeq = 0;
    const regex = new RegExp(`^CE${yyyymm}(\\d{4,})$`, 'i');
    for (const tx of this.state.expenseTransactions || []) {
      const m = regex.exec((tx.code || '').trim());
      if (m) {
        const seq = Number.parseInt(m[1], 10);
        if (Number.isFinite(seq) && seq > maxSeq) {
          maxSeq = seq;
        }
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  private applyCashDeductions(items: ExpenseItem[], revert = false): void {
    for (const item of items) {
      if (!item.cashBankAccountId || item.amount <= 0) continue;
      const acc = this.state.cashBankAccounts.find((a) => a.id === item.cashBankAccountId);
      if (acc) {
        if (typeof acc.balance !== 'number') acc.balance = 0;
        if (revert) {
          acc.balance += item.amount;
        } else {
          acc.balance -= item.amount;
        }
      }
    }
  }

  public async listExpenseTransactions(): Promise<ExpenseTransaction[]> {
    await this.init();
    if (!Array.isArray(this.state.expenseTransactions)) {
      this.state.expenseTransactions = [];
    }
    return this.state.expenseTransactions;
  }

  public async getExpenseTransactionById(id: string): Promise<ExpenseTransaction | null> {
    await this.init();
    const found = (this.state.expenseTransactions || []).find(
      (tx) => tx.id === id || tx.code.toLowerCase() === id.toLowerCase(),
    );
    return found || null;
  }

  public async createExpenseTransaction(input: {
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
    recordedBy: string;
    actorRole?: UserRole;
  }): Promise<ExpenseTransaction> {
    await this.init();
    if (!Array.isArray(this.state.expenseTransactions)) {
      this.state.expenseTransactions = [];
    }

    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('Minimal harus ada 1 baris pengeluaran.');
    }

    const todayDate = new Date().toISOString().slice(0, 10);
    const transactionDate =
      input.actorRole === 'super_admin' ? input.transactionDate?.trim() || todayDate : todayDate;
    const code = this.generateNextExpenseCode(transactionDate);

    const items: ExpenseItem[] = input.items.map((raw, idx) => {
      const cleanUser = raw.userName?.trim() || input.recordedBy || 'Staf';
      const cleanActivity = raw.activity?.trim() || 'Operasional';
      const numericAmount = Math.max(0, Math.round(Number(raw.amount) || 0));
      const category = raw.category || 'operasional';
      const purchaseDate = raw.purchaseDate?.trim() || undefined;
      const vehiclePlate =
        category === 'kendaraan' ? raw.vehiclePlate?.trim().toUpperCase() || undefined : undefined;
      const parsedLiters =
        category === 'kendaraan' && raw.fuelLiters !== undefined && Number.isFinite(Number(raw.fuelLiters)) && Number(raw.fuelLiters) > 0
          ? Number(Number(raw.fuelLiters).toFixed(2))
          : undefined;

      let blName = 'Holding (Media Creative Digital)';
      const blKey = raw.businessLineKey || 'holding';
      if (blKey !== 'holding') {
        const bl = this.state.businessLines.find((b) => b.key === blKey);
        if (bl) blName = bl.name;
      }

      let cashName: string | undefined;
      if (raw.cashBankAccountId) {
        const acc = this.state.cashBankAccounts.find((a) => a.id === raw.cashBankAccountId);
        if (acc) cashName = `${acc.name} (${acc.bankName})`;
      }

      return {
        id: `item-${Date.now()}-${idx}-${crypto.randomBytes(3).toString('hex')}`,
        userName: cleanUser,
        category,
        activity: cleanActivity,
        businessLineKey: blKey,
        businessLineName: blName,
        cashBankAccountId: raw.cashBankAccountId || undefined,
        cashBankAccountName: cashName,
        amount: numericAmount,
        notes: raw.notes?.trim() || '',
        purchaseDate,
        vehiclePlate,
        fuelLiters: parsedLiters,
        proofUrl: raw.proofUrl?.trim() || undefined,
      };
    });

    const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);

    const tx: ExpenseTransaction = {
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      code,
      transactionDate,
      status: 'pending', // Status awal selalu Pending
      totalAmount,
      items,
      notes: input.notes?.trim() || '',
      recordedBy: input.recordedBy,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.state.expenseTransactions.unshift(tx);
    await this.persist();
    return tx;
  }

  public async updateExpenseTransaction(
    id: string,
    patch: {
      transactionDate?: string;
      notes?: string;
      status?: ExpenseStatus;
      items?: Array<{
        id?: string;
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
    },
    actorUser: PublicUser,
  ): Promise<ExpenseTransaction> {
    await this.init();
    const tx = (this.state.expenseTransactions || []).find(
      (t) => t.id === id || t.code.toLowerCase() === id.toLowerCase(),
    );
    if (!tx) throw new Error('Transaksi pengeluaran tidak ditemukan.');

    const oldStatus = tx.status;
    const newStatus = patch.status && ['pending', 'approved', 'rejected'].includes(patch.status)
      ? patch.status
      : oldStatus;

    if (patch.transactionDate !== undefined) {
      const clean = patch.transactionDate.trim();
      if (clean && actorUser.role !== 'super_admin' && clean !== tx.transactionDate) {
        throw new Error('Hanya Super Admin yang diperbolehkan mengubah tanggal transaksi.');
      }
      if (clean) tx.transactionDate = clean;
    }

    if (patch.notes !== undefined) {
      tx.notes = patch.notes.trim();
    }

    let updatedItems = tx.items;
    if (Array.isArray(patch.items) && patch.items.length > 0) {
      updatedItems = patch.items.map((raw, idx) => {
        const cleanUser = raw.userName?.trim() || tx.recordedBy || 'Staf';
        const cleanActivity = raw.activity?.trim() || 'Operasional';
        const numericAmount = Math.max(0, Math.round(Number(raw.amount) || 0));
        const category = raw.category || 'operasional';
        const purchaseDate = raw.purchaseDate?.trim() || undefined;
        const vehiclePlate =
          category === 'kendaraan' ? raw.vehiclePlate?.trim().toUpperCase() || undefined : undefined;
        const parsedLiters =
          category === 'kendaraan' && raw.fuelLiters !== undefined && Number.isFinite(Number(raw.fuelLiters)) && Number(raw.fuelLiters) > 0
            ? Number(Number(raw.fuelLiters).toFixed(2))
            : undefined;

        let blName = 'Holding (Media Creative Digital)';
        const blKey = raw.businessLineKey || 'holding';
        if (blKey !== 'holding') {
          const bl = this.state.businessLines.find((b) => b.key === blKey);
          if (bl) blName = bl.name;
        }

        let cashName: string | undefined;
        if (raw.cashBankAccountId) {
          const acc = this.state.cashBankAccounts.find((a) => a.id === raw.cashBankAccountId);
          if (acc) cashName = `${acc.name} (${acc.bankName})`;
        }

        return {
          id: raw.id || `item-${Date.now()}-${idx}-${crypto.randomBytes(3).toString('hex')}`,
          userName: cleanUser,
          category,
          activity: cleanActivity,
          businessLineKey: blKey,
          businessLineName: blName,
          cashBankAccountId: raw.cashBankAccountId || undefined,
          cashBankAccountName: cashName,
          amount: numericAmount,
          notes: raw.notes?.trim() || '',
          purchaseDate,
          vehiclePlate,
          fuelLiters: parsedLiters,
          proofUrl: raw.proofUrl?.trim() || undefined,
        };
      });
    }

    // Cash deduction transitions:
    if (oldStatus !== 'approved' && newStatus === 'approved') {
      // Transitioning to approved -> deduct cash!
      this.applyCashDeductions(updatedItems, false);
      tx.approvedBy = actorUser.name;
      tx.approvedAt = new Date().toISOString();
    } else if (oldStatus === 'approved' && newStatus !== 'approved') {
      // Reverting from approved -> restore cash!
      this.applyCashDeductions(tx.items, true);
      tx.approvedBy = undefined;
      tx.approvedAt = undefined;
    } else if (oldStatus === 'approved' && newStatus === 'approved') {
      // Still approved, but items changed -> adjust diff
      this.applyCashDeductions(tx.items, true);
      this.applyCashDeductions(updatedItems, false);
    }

    tx.items = updatedItems;
    tx.totalAmount = updatedItems.reduce((sum, it) => sum + it.amount, 0);
    tx.status = newStatus;
    tx.updatedAt = new Date().toISOString();

    await this.persist();
    return tx;
  }

  public async deleteExpenseTransaction(id: string): Promise<void> {
    await this.init();
    const tx = (this.state.expenseTransactions || []).find(
      (t) => t.id === id || t.code.toLowerCase() === id.toLowerCase(),
    );
    if (!tx) throw new Error('Transaksi pengeluaran tidak ditemukan.');

    // If was approved, restore cash balance
    if (tx.status === 'approved') {
      this.applyCashDeductions(tx.items, true);
    }

    this.state.expenseTransactions = this.state.expenseTransactions.filter((t) => t.id !== tx.id);
    await this.persist();
  }

  public async listCommissionsForUser(user: PublicUser): Promise<CommissionRecord[]> {
    await this.init();
    if (user.role === 'super_admin' || user.role === 'admin') {
      return this.state.commissions;
    }
    if (user.role === 'partner') {
      return this.state.commissions.filter(
        (c) =>
          c.partnerId === user.id ||
          (user.partnerCode && c.partnerCode.toUpperCase() === user.partnerCode.toUpperCase()),
      );
    }
    return [];
  }

  public async markCommissionPaid(commissionId: string): Promise<CommissionRecord> {
    await this.init();
    const record = this.state.commissions.find((c) => c.id === commissionId);
    if (!record) throw new Error('Data komisi tidak ditemukan.');
    record.status = 'paid';
    record.paidAt = new Date().toISOString();
    await this.persist();
    return record;
  }

  public async addMediaAsset(asset: Omit<MediaAsset, 'id' | 'createdAt'>): Promise<MediaAsset> {
    await this.init();
    const created: MediaAsset = {
      ...asset,
      id: `med-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
    };
    this.state.media.unshift(created);
    await this.persist();
    return created;
  }

  public async listMediaAssets(): Promise<MediaAsset[]> {
    await this.init();
    return this.state.media;
  }

  public async addNotificationLog(
    log: Omit<NotificationLog, 'id' | 'createdAt'>,
  ): Promise<NotificationLog> {
    await this.init();
    const created: NotificationLog = {
      ...log,
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
    };
    this.state.notifications.unshift(created);
    await this.persist();
    return created;
  }

  public async listNotificationLogs(): Promise<NotificationLog[]> {
    await this.init();
    return this.state.notifications;
  }

  public async getFinanceReport(monthFilter = 'all'): Promise<FinanceReport> {
    await this.init();

    const matchesMonth = (isoOrDate: string): boolean => {
      if (!monthFilter || monthFilter === 'all') return true;
      return (isoOrDate || '').slice(0, 7) === monthFilter;
    };

    const allocateByWeights = (total: number, weights: number[]): number[] => {
      const roundedTotal = Math.round(total);
      if (weights.length === 0) return [];
      const sumW = weights.reduce((s, w) => s + Math.max(0, w), 0);
      if (sumW <= 0) {
        const base = Math.floor(roundedTotal / weights.length);
        const rem = roundedTotal - base * weights.length;
        return weights.map((_, idx) => base + (idx < rem ? 1 : 0));
      }
      const raw = weights.map((w) => (roundedTotal * Math.max(0, w)) / sumW);
      const floored = raw.map((v) => Math.floor(v));
      let rem = roundedTotal - floored.reduce((s, v) => s + v, 0);
      const order = raw
        .map((v, idx) => ({ idx, frac: v - floored[idx] }))
        .sort((a, b) => b.frac - a.frac);
      for (let i = 0; i < order.length && rem > 0; i++) {
        floored[order[i].idx] += 1;
        rem -= 1;
      }
      return floored;
    };

    const salesInvoices = this.state.salesInvoices || [];
    const invoicePayments = this.state.invoicePayments || [];
    const expenseTransactions = this.state.expenseTransactions || [];
    const products = this.state.products || [];

    const blNameByKey = new Map<string, string>();
    const blKeyByName = new Map<string, BusinessLineKey>();
    for (const bl of this.state.businessLines) {
      blNameByKey.set(bl.key, bl.name);
      blKeyByName.set(bl.name.trim().toLowerCase(), bl.key);
    }

    const invoiceById = new Map<string, SalesInvoice>();
    const invoiceByNumber = new Map<string, SalesInvoice>();
    for (const inv of salesInvoices) {
      invoiceById.set(inv.id, inv);
      invoiceByNumber.set(inv.invoiceNumber.trim().toUpperCase(), inv);
    }

    const productById = new Map<string, Product>();
    for (const p of products) productById.set(p.id, p);

    const splitInvoiceByLine = (
      inv: SalesInvoice,
      amount: number,
      useProductCost = false,
    ): Array<{ key: BusinessLineKey; name: string; amount: number }> => {
      if (!inv.items || inv.items.length === 0) {
        return [
          {
            key: inv.businessLineKey,
            name: blNameByKey.get(inv.businessLineKey) || inv.businessLineName,
            amount: Math.round(amount),
          },
        ];
      }
      const grouped = new Map<
        BusinessLineKey,
        { key: BusinessLineKey; name: string; costWeight: number; subWeight: number }
      >();
      for (const it of inv.items) {
        const key = it.businessLineKey || inv.businessLineKey;
        const name = blNameByKey.get(key) || it.businessLineName || inv.businessLineName;
        const prod = it.productId ? productById.get(it.productId) : undefined;
        const cur = grouped.get(key) ?? { key, name, costWeight: 0, subWeight: 0 };
        cur.costWeight += Math.max(0, (prod?.baseCost ?? 0) * it.qty);
        cur.subWeight += Math.max(0, it.subtotal ?? it.qty * it.unitPrice);
        grouped.set(key, cur);
      }
      const groups = Array.from(grouped.values());
      const useCost = useProductCost && groups.some((g) => g.costWeight > 0);
      const amounts = allocateByWeights(
        amount,
        groups.map((g) => (useCost ? g.costWeight : g.subWeight)),
      );
      return groups.map((g, idx) => ({ key: g.key, name: g.name, amount: amounts[idx] }));
    };

    // 1. Build realized cash inflow entries (payments + paid legacy orders without invoicePayments)
    const inflowEntries: Array<{
      date: string;
      businessLineKey: BusinessLineKey | 'holding';
      amount: number;
    }> = [];
    const coveredPaymentInvoiceNumbers = new Set<string>();
    for (const p of invoicePayments) {
      coveredPaymentInvoiceNumbers.add(p.invoiceNumber.trim().toUpperCase());
      const inv =
        invoiceById.get(p.invoiceId) ?? invoiceByNumber.get(p.invoiceNumber.trim().toUpperCase());
      const payDate = p.paymentDate || '';
      if (inv) {
        for (const part of splitInvoiceByLine(inv, p.amount, false)) {
          inflowEntries.push({
            date: payDate,
            businessLineKey: part.key,
            amount: part.amount,
          });
        }
      } else {
        const key = blKeyByName.get((p.businessLineName || '').trim().toLowerCase()) ?? 'holding';
        inflowEntries.push({
          date: payDate,
          businessLineKey: key,
          amount: p.amount,
        });
      }
    }
    for (const ord of this.state.orders) {
      if (ord.orderStatus === 'dibatalkan' || ord.paymentStatus !== 'paid') continue;
      if (coveredPaymentInvoiceNumbers.has(ord.invoiceNumber.trim().toUpperCase())) continue;
      inflowEntries.push({
        date: (ord.paidAt || ord.createdAt).slice(0, 10),
        businessLineKey: ord.businessLineKey,
        amount: ord.totalAmount,
      });
    }

    // 2. Build pending receivable entries & unique order counts per business line
    const pendingEntries: Array<{
      date: string;
      businessLineKey: BusinessLineKey;
      amount: number;
    }> = [];
    const totalOrderSets = new Map<BusinessLineKey, Set<string>>();
    const paidOrderSets = new Map<BusinessLineKey, Set<string>>();
    const addOrderCount = (key: BusinessLineKey, refId: string, isPaid: boolean) => {
      if (!totalOrderSets.has(key)) totalOrderSets.set(key, new Set());
      if (!paidOrderSets.has(key)) paidOrderSets.set(key, new Set());
      totalOrderSets.get(key)!.add(refId);
      if (isPaid) paidOrderSets.get(key)!.add(refId);
    };

    const coveredInvoiceNumbers = new Set<string>();
    for (const inv of salesInvoices) {
      coveredInvoiceNumbers.add(inv.invoiceNumber.trim().toUpperCase());
      const invDate = inv.invoiceDate || '';
      if (!matchesMonth(invDate)) continue;
      const rawRem = inv.remainingAmount ?? Math.max(0, inv.totalAmount - (inv.paidAmount ?? 0));
      const isPaid = inv.paymentStatus === 'paid' || rawRem <= 0;
      const rem = Math.max(0, rawRem);
      const parts = splitInvoiceByLine(inv, rem > 0 ? rem : inv.totalAmount, false);
      for (const part of parts) {
        addOrderCount(part.key, inv.invoiceNumber, isPaid);
        if (rem > 0) {
          pendingEntries.push({
            date: invDate,
            businessLineKey: part.key,
            amount: part.amount,
          });
        }
      }
    }
    for (const ord of this.state.orders) {
      if (ord.orderStatus === 'dibatalkan') continue;
      if (coveredInvoiceNumbers.has(ord.invoiceNumber.trim().toUpperCase())) continue;
      const ordDate = ord.createdAt.slice(0, 10);
      if (!matchesMonth(ordDate)) continue;
      const isPaid = ord.paymentStatus === 'paid';
      addOrderCount(ord.businessLineKey, ord.invoiceNumber, isPaid);
      if (!isPaid) {
        pendingEntries.push({
          date: ordDate,
          businessLineKey: ord.businessLineKey,
          amount: ord.totalAmount,
        });
      }
    }

    // 3. Build outflow entries (CostEntry with multi-line auto-HPP split + approved ExpenseTransactions)
    const costEntries: Array<{
      date: string;
      businessLineKey: BusinessLineKey | 'holding';
      category: CostCategory;
      amount: number;
    }> = [];
    for (const c of this.state.costs) {
      const linkedInv = c.invoiceNumber
        ? invoiceByNumber.get(c.invoiceNumber.trim().toUpperCase())
        : undefined;
      const isCombinedHpp =
        c.category === 'produksi_vendor' &&
        linkedInv &&
        new Set(linkedInv.items.map((it) => it.businessLineKey)).size > 1 &&
        /\+\d+\s+item/i.test(c.title);

      if (isCombinedHpp && linkedInv) {
        for (const part of splitInvoiceByLine(linkedInv, c.amount, true)) {
          costEntries.push({
            date: c.expenseDate,
            businessLineKey: part.key,
            category: c.category,
            amount: part.amount,
          });
        }
      } else {
        costEntries.push({
          date: c.expenseDate,
          businessLineKey: c.businessLineKey,
          category: c.category,
          amount: c.amount,
        });
      }
    }
    for (const tx of expenseTransactions) {
      if (tx.status !== 'approved') continue;
      for (const item of tx.items) {
        costEntries.push({
          date: tx.transactionDate,
          businessLineKey: item.businessLineKey,
          category: item.category,
          amount: item.amount,
        });
      }
    }

    // 4. Paid partner commissions (cash-basis, aligned with FinancialReportSection)
    const commEntries = this.state.commissions
      .filter((c) => c.status === 'paid')
      .map((c) => ({
        date: (c.paidAt || c.createdAt).slice(0, 10),
        businessLineKey: blKeyByName.get((c.businessLineName || '').trim().toLowerCase()) ?? 'holding',
        amount: c.commissionAmount,
      }));

    // 5. Filtered summary per business line
    const byBusinessLine: BusinessLineFinanceSummary[] = this.state.businessLines.map((bl) => {
      const grossRev = inflowEntries
        .filter((e) => e.businessLineKey === bl.key && matchesMonth(e.date))
        .reduce((s, e) => s + e.amount, 0);
      const pendingRev = pendingEntries
        .filter((e) => e.businessLineKey === bl.key)
        .reduce((s, e) => s + e.amount, 0);
      const blCosts = costEntries.filter(
        (e) => e.businessLineKey === bl.key && matchesMonth(e.date),
      );
      const directCost = blCosts
        .filter((e) => e.category === 'produksi_vendor')
        .reduce((s, e) => s + e.amount, 0);
      const operationalCost = blCosts
        .filter((e) => e.category !== 'produksi_vendor')
        .reduce((s, e) => s + e.amount, 0);
      const partnerCommission = commEntries
        .filter((e) => e.businessLineKey === bl.key && matchesMonth(e.date))
        .reduce((s, e) => s + e.amount, 0);

      const netProfit = grossRev - directCost - operationalCost - partnerCommission;
      const marginPct = grossRev > 0 ? Number(((netProfit / grossRev) * 100).toFixed(1)) : 0;

      return {
        businessLineKey: bl.key,
        businessLineName: bl.name,
        totalOrders: totalOrderSets.get(bl.key)?.size ?? 0,
        paidOrders: paidOrderSets.get(bl.key)?.size ?? 0,
        grossRevenue: grossRev,
        pendingRevenue: pendingRev,
        directCost,
        operationalCost,
        partnerCommission,
        netProfit,
        marginPct,
      };
    });

    const holdingOverhead = costEntries
      .filter((e) => e.businessLineKey === 'holding' && matchesMonth(e.date))
      .reduce((s, e) => s + e.amount, 0);

    const grossRevenue = inflowEntries
      .filter((e) => matchesMonth(e.date))
      .reduce((s, e) => s + e.amount, 0);
    const pendingRevenue = pendingEntries.reduce((s, e) => s + e.amount, 0);
    const totalCosts = costEntries
      .filter((e) => matchesMonth(e.date))
      .reduce((s, e) => s + e.amount, 0);
    const totalCommissions = commEntries
      .filter((e) => matchesMonth(e.date))
      .reduce((s, e) => s + e.amount, 0);
    const netProfit = grossRevenue - totalCosts - totalCommissions;
    const marginPct = grossRevenue > 0 ? Number(((netProfit / grossRevenue) * 100).toFixed(1)) : 0;

    // 6. Monthly series across all active months
    const monthsSet = new Set<string>();
    for (const e of inflowEntries) if (e.date) monthsSet.add(e.date.slice(0, 7));
    for (const e of costEntries) if (e.date) monthsSet.add(e.date.slice(0, 7));
    for (const e of commEntries) if (e.date) monthsSet.add(e.date.slice(0, 7));
    for (const inv of salesInvoices) if (inv.invoiceDate) monthsSet.add(inv.invoiceDate.slice(0, 7));
    const sortedMonths = Array.from(monthsSet).filter(Boolean).sort();

    const monthLabels: Record<string, string> = {
      '01': 'Jan',
      '02': 'Feb',
      '03': 'Mar',
      '04': 'Apr',
      '05': 'Mei',
      '06': 'Jun',
      '07': 'Jul',
      '08': 'Agu',
      '09': 'Sep',
      '10': 'Okt',
      '11': 'Nov',
      '12': 'Des',
    };

    const monthlySeries = sortedMonths.map((ym) => {
      const rev = inflowEntries
        .filter((e) => e.date.slice(0, 7) === ym)
        .reduce((s, e) => s + e.amount, 0);
      const cst = costEntries
        .filter((e) => e.date.slice(0, 7) === ym)
        .reduce((s, e) => s + e.amount, 0);
      const com = commEntries
        .filter((e) => e.date.slice(0, 7) === ym)
        .reduce((s, e) => s + e.amount, 0);
      const [year, mm] = ym.split('-');
      return {
        month: ym,
        label: `${monthLabels[mm] ?? mm} ${year}`,
        revenue: rev,
        cost: cst + com,
        profit: rev - (cst + com),
      };
    });

    return {
      monthFilter,
      holdingSummary: {
        grossRevenue,
        pendingRevenue,
        totalCosts,
        totalCommissions,
        holdingOverhead,
        netProfit,
        marginPct,
      },
      byBusinessLine,
      monthlySeries,
    };
  }

  public async listSalesOrdersForUser(user: PublicUser): Promise<SalesOrder[]> {
    await this.init();
    if (user.role === 'super_admin' || user.role === 'admin') {
      return this.state.salesOrders;
    }
    if (user.role === 'partner') {
      return this.state.salesOrders.filter(
        (so) =>
          so.partnerId === user.id ||
          (user.partnerCode && so.partnerCode?.toUpperCase() === user.partnerCode.toUpperCase()),
      );
    }
    return [];
  }

  public async createSalesOrder(input: {
    soDate: string;
    customerCode?: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    partnerCode?: string;
    items: Array<{ productId: string; qty: number; unitPrice?: number }>;
    discountAmount?: number;
    notes?: string;
    status?: SalesOrderStatus;
    actorUser: PublicUser;
  }): Promise<SalesOrder> {
    await this.init();
    if (!input.items || input.items.length === 0) {
      throw new Error('Minimal satu item produk harus ditambahkan ke Sales Order.');
    }

    const isPartnerActor = input.actorUser.role === 'partner';
    const builtItems: SalesOrderItem[] = input.items.map((item) => {
      const product = this.state.products.find((p) => p.id === item.productId);
      if (!product) {
        throw new Error('Salah satu produk yang dipilih tidak ditemukan.');
      }
      const qty = Math.max(1, Math.round(item.qty || 1));
      const unitPrice =
        !isPartnerActor && typeof item.unitPrice === 'number' && item.unitPrice >= 0
          ? Math.round(item.unitPrice)
          : product.price;
      return {
        productId: product.id,
        productName: product.name,
        businessLineKey: product.businessLineKey,
        businessLineName: product.businessLineName,
        qty,
        unitPrice,
        subtotal: qty * unitPrice,
      };
    });

    const primaryLine = builtItems[0];
    const subtotalAmount = builtItems.reduce((s, it) => s + it.subtotal, 0);

    let partner: StoredUser | undefined;
    const cleanCode = input.partnerCode?.trim().toUpperCase();
    if (isPartnerActor) {
      partner = this.state.users.find((u) => u.id === input.actorUser.id);
    } else if (cleanCode) {
      partner = this.state.users.find(
        (u) => u.role === 'partner' && u.isActive && u.partnerCode?.toUpperCase() === cleanCode,
      );
    }

    const discountAmount = isPartnerActor
      ? calculateUserDiscountForLines(partner ?? input.actorUser, builtItems)
      : Math.max(0, Math.min(subtotalAmount, Math.round(input.discountAmount || 0)));
    const totalAmount = subtotalAmount - discountAmount;

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);
    const effectiveSoDate =
      input.actorUser.role === 'super_admin' ? input.soDate?.trim() || todayDate : todayDate;
    const dateRef = new Date(`${effectiveSoDate}T00:00:00Z`);
    const safeDate = Number.isNaN(dateRef.getTime()) ? new Date() : dateRef;
    const ym = `${safeDate.getUTCFullYear()}${String(safeDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const counter = typeof this.state.soCounter === 'number' ? this.state.soCounter : 1;
    this.state.soCounter = counter + 1;
    const soNumber = `SO${ym}${String(counter).padStart(4, '0')}`;

    const cleanCustomerEmail = input.customerEmail.trim().toLowerCase();
    const matchedCustomer = this.state.users.find(
      (u) => u.email.toLowerCase() === cleanCustomerEmail,
    );

    const so: SalesOrder = {
      id: `so-${crypto.randomUUID().slice(0, 8)}`,
      soNumber,
      soDate: effectiveSoDate,
      businessLineKey: primaryLine.businessLineKey,
      businessLineName: primaryLine.businessLineName,
      customerCode: input.customerCode?.trim() || matchedCustomer?.userCode,
      customerName: input.customerName.trim(),
      customerEmail: cleanCustomerEmail,
      customerPhone: input.customerPhone.trim(),
      partnerCode: partner?.partnerCode,
      partnerId: partner?.id,
      partnerName: partner?.name,
      items: builtItems,
      subtotalAmount,
      discountAmount,
      totalAmount,
      notes: (input.notes || '').trim(),
      status: input.status || 'pending',
      createdBy: input.actorUser.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.state.salesOrders.unshift(so);
    await this.persist();
    return so;
  }

  public async createOrFindWordpressSalesOrder(input: {
    wpPostId: string;
    postTitle: string;
    postUrl?: string;
    postDate?: string;
    authorEmail?: string;
    authorUsername?: string;
    partnerCode?: string;
  }): Promise<{ salesOrder: SalesOrder; duplicate: boolean }> {
    await this.init();

    const wpPostId = input.wpPostId.trim();
    const postTitle = input.postTitle.trim();
    if (!wpPostId) {
      throw new Error('Field wpPostId / post_id wajib diisi.');
    }
    if (!postTitle) {
      throw new Error('Field postTitle / post_title (Nama Mempelai) wajib diisi.');
    }

    // Idempotent deduplication: skip creating duplicate SO for same WP post
    const existing = this.state.salesOrders.find(
      (s) => s.status !== 'cancelled' && s.wpPostId && s.wpPostId === wpPostId,
    );
    if (existing) {
      return { salesOrder: existing, duplicate: true };
    }

    // Match active Partner user
    const activePartners = this.state.users.filter(
      (u) => u.role === 'partner' && u.isActive,
    );
    const cleanPartnerCode = input.partnerCode?.trim().toUpperCase() || '';
    const cleanEmail = input.authorEmail?.trim().toLowerCase() || '';
    const cleanUsername = input.authorUsername?.trim() || '';
    const normUsername = cleanUsername.toLowerCase().replace(/[^a-z0-9]/g, '');

    let partner: StoredUser | undefined;
    if (cleanPartnerCode) {
      partner = activePartners.find(
        (u) => u.partnerCode?.trim().toUpperCase() === cleanPartnerCode,
      );
    }
    if (!partner && cleanEmail) {
      partner = activePartners.find((u) => u.email.trim().toLowerCase() === cleanEmail);
    }
    if (!partner && cleanUsername) {
      const upperUser = cleanUsername.toUpperCase();
      partner = activePartners.find((u) => {
        if (u.partnerCode?.trim().toUpperCase() === upperUser) return true;
        const emailLocal = u.email.split('@')[0]?.toLowerCase() || '';
        if (emailLocal && emailLocal === cleanUsername.toLowerCase()) return true;
        const normName = u.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        return Boolean(normUsername && normName && normName === normUsername);
      });
    }

    if (!partner) {
      throw new Error(
        `Partner aktif tidak ditemukan untuk data pengirim WordPress (kode: "${cleanPartnerCode || '-'}", email: "${cleanEmail || '-'}", username: "${cleanUsername || '-'}").`,
      );
    }

    // Lookup Queinvite Partner Service product (HET)
    let product = this.state.products.find(
      (p) => p.isActive && p.name.trim().toLowerCase() === 'queinvite partner service',
    );
    if (!product) {
      product = this.state.products.find(
        (p) => p.name.trim().toLowerCase() === 'queinvite partner service',
      );
    }
    if (!product) {
      product = this.state.products.find(
        (p) =>
          p.isActive &&
          p.businessLineKey === 'queinvite' &&
          p.name.toLowerCase().includes('partner'),
      );
    }
    if (!product) {
      throw new Error(
        'Produk "Queinvite Partner Service" tidak ditemukan atau belum tersedia di katalog.',
      );
    }

    // Safe external URL validation (http/https only)
    let safePostUrl: string | undefined;
    if (input.postUrl && typeof input.postUrl === 'string') {
      try {
        const parsed = new URL(input.postUrl.trim());
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          safePostUrl = parsed.toString();
        }
      } catch {
        safePostUrl = undefined;
      }
    }

    const subtotalAmount = Math.max(0, Math.round(product.price));
    const discountAmount = calculateUserDiscountForLines(partner, [
      { businessLineKey: product.businessLineKey, subtotal: subtotalAmount },
    ]);
    const totalAmount = Math.max(0, subtotalAmount - discountAmount);

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.slice(0, 10);
    let effectiveSoDate = todayDate;
    if (input.postDate?.trim()) {
      const candidate = input.postDate.trim().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
        const check = new Date(`${candidate}T00:00:00Z`);
        if (!Number.isNaN(check.getTime())) {
          effectiveSoDate = candidate;
        }
      }
    }

    const dateRef = new Date(`${effectiveSoDate}T00:00:00Z`);
    const safeDate = Number.isNaN(dateRef.getTime()) ? new Date() : dateRef;
    const ym = `${safeDate.getUTCFullYear()}${String(safeDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const counter = typeof this.state.soCounter === 'number' ? this.state.soCounter : 1;
    this.state.soCounter = counter + 1;
    const soNumber = `SO${ym}${String(counter).padStart(4, '0')}`;

    const item: SalesOrderItem = {
      productId: product.id,
      productName: product.name,
      businessLineKey: product.businessLineKey,
      businessLineName: product.businessLineName,
      qty: 1,
      unitPrice: subtotalAmount,
      subtotal: subtotalAmount,
    };

    const so: SalesOrder = {
      id: `so-${crypto.randomUUID().slice(0, 8)}`,
      soNumber,
      soDate: effectiveSoDate,
      businessLineKey: product.businessLineKey,
      businessLineName: product.businessLineName,
      customerCode: partner.userCode,
      customerName: partner.name,
      customerEmail: partner.email.trim().toLowerCase(),
      customerPhone: partner.phone.trim(),
      partnerCode: partner.partnerCode,
      partnerId: partner.id,
      partnerName: partner.name,
      source: 'wordpress',
      clientName: postTitle,
      wpPostId,
      wpPostUrl: safePostUrl,
      wpAuthorUsername: cleanUsername || undefined,
      items: [item],
      subtotalAmount,
      discountAmount,
      totalAmount,
      notes: `Order otomatis dari WordPress · Mempelai: ${postTitle} · Post #${wpPostId}`,
      status: 'pending',
      createdBy: 'WordPress Webhook',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.state.salesOrders.unshift(so);
    await this.persist();
    return { salesOrder: so, duplicate: false };
  }

  public async updateSalesOrder(
    id: string,
    input: {
      soDate?: string;
      customerCode?: string;
      customerName?: string;
      customerEmail?: string;
      customerPhone?: string;
      partnerCode?: string;
      items?: Array<{ productId: string; qty: number; unitPrice?: number }>;
      discountAmount?: number;
      notes?: string;
      status?: SalesOrderStatus;
    },
    actorUser: PublicUser,
  ): Promise<SalesOrder> {
    await this.init();
    const so = this.state.salesOrders.find((s) => s.id === id);
    if (!so) throw new Error('Sales Order tidak ditemukan.');

    if (
      actorUser.role === 'partner' &&
      so.partnerId !== actorUser.id &&
      so.partnerCode !== actorUser.partnerCode
    ) {
      throw new Error('Anda tidak memiliki akses untuk mengubah Sales Order ini.');
    }

    if (so.status === 'confirmed' || so.status === 'invoiced' || so.status === 'completed') {
      throw new Error('Sales Order yang sudah berstatus Confirmed tidak dapat diubah.');
    }

    if (input.soDate !== undefined) {
      const cleanDate = input.soDate.trim();
      if (actorUser.role !== 'super_admin' && cleanDate && cleanDate !== so.soDate) {
        throw new Error('Hanya Super Admin yang diperbolehkan mengubah tanggal transaksi.');
      }
      if (cleanDate) so.soDate = cleanDate;
    }
    if (input.customerName !== undefined) so.customerName = input.customerName.trim();
    if (input.customerEmail !== undefined) so.customerEmail = input.customerEmail.trim().toLowerCase();
    if (input.customerCode !== undefined) {
      so.customerCode = input.customerCode.trim() || undefined;
    } else if (input.customerEmail !== undefined) {
      const matchedCustomer = this.state.users.find(
        (u) => u.email.toLowerCase() === so.customerEmail.toLowerCase(),
      );
      if (matchedCustomer?.userCode) so.customerCode = matchedCustomer.userCode;
    }
    if (input.customerPhone !== undefined) so.customerPhone = input.customerPhone.trim();
    if (input.notes !== undefined) so.notes = input.notes.trim();
    if (input.status !== undefined) so.status = input.status;

    const isPartnerActor = actorUser.role === 'partner';
    if (!isPartnerActor && input.partnerCode !== undefined) {
      const cleanCode = input.partnerCode.trim().toUpperCase();
      if (!cleanCode) {
        so.partnerCode = undefined;
        so.partnerId = undefined;
        so.partnerName = undefined;
      } else {
        const partner = this.state.users.find(
          (u) => u.role === 'partner' && u.isActive && u.partnerCode?.toUpperCase() === cleanCode,
        );
        if (partner) {
          so.partnerCode = partner.partnerCode;
          so.partnerId = partner.id;
          so.partnerName = partner.name;
        }
      }
    }

    if (input.items && input.items.length > 0) {
      so.items = input.items.map((item) => {
        const product = this.state.products.find((p) => p.id === item.productId);
        if (!product) throw new Error('Produk tidak ditemukan.');
        const qty = Math.max(1, Math.round(item.qty || 1));
        const unitPrice =
          !isPartnerActor && typeof item.unitPrice === 'number' && item.unitPrice >= 0
            ? Math.round(item.unitPrice)
            : product.price;
        return {
          productId: product.id,
          productName: product.name,
          businessLineKey: product.businessLineKey,
          businessLineName: product.businessLineName,
          qty,
          unitPrice,
          subtotal: qty * unitPrice,
        };
      });
      so.businessLineKey = so.items[0].businessLineKey;
      so.businessLineName = so.items[0].businessLineName;
    }

    so.subtotalAmount = so.items.reduce((s, it) => s + it.subtotal, 0);
    if (isPartnerActor) {
      const partnerAccount = this.state.users.find((u) => u.id === actorUser.id);
      so.discountAmount = calculateUserDiscountForLines(partnerAccount ?? actorUser, so.items);
    } else {
      const nextDiscount =
        input.discountAmount !== undefined ? input.discountAmount : so.discountAmount;
      so.discountAmount = Math.max(0, Math.min(so.subtotalAmount, Math.round(nextDiscount || 0)));
    }
    so.totalAmount = so.subtotalAmount - so.discountAmount;
    so.updatedAt = new Date().toISOString();

    await this.persist();
    return so;
  }

  public async deleteSalesOrder(id: string, actorUser: PublicUser): Promise<void> {
    await this.init();
    const so = this.state.salesOrders.find((s) => s.id === id);
    if (!so) throw new Error('Sales Order tidak ditemukan.');

    if (
      actorUser.role === 'partner' &&
      so.partnerId !== actorUser.id &&
      so.partnerCode !== actorUser.partnerCode
    ) {
      throw new Error('Anda tidak memiliki akses untuk menghapus Sales Order ini.');
    }

    if (so.status === 'confirmed' || so.status === 'invoiced' || so.status === 'completed') {
      throw new Error('Sales Order yang sudah berstatus Confirmed tidak dapat dihapus.');
    }

    this.state.salesOrders = this.state.salesOrders.filter((s) => s.id !== id);
    await this.persist();
  }

  public async listSalesInvoicesForUser(user: PublicUser): Promise<SalesInvoice[]> {
    await this.init();
    if (!Array.isArray(this.state.salesInvoices)) {
      this.state.salesInvoices = [];
    }
    if (user.role === 'super_admin' || user.role === 'admin') {
      return this.state.salesInvoices;
    }
    if (user.role === 'partner') {
      return this.state.salesInvoices.filter(
        (inv) =>
          inv.partnerId === user.id ||
          (user.partnerCode && inv.partnerCode?.toUpperCase() === user.partnerCode.toUpperCase()),
      );
    }
    const userEmail = user.email.trim().toLowerCase();
    const userCode = user.userCode?.trim().toUpperCase();
    return this.state.salesInvoices.filter(
      (inv) =>
        inv.customerEmail.trim().toLowerCase() === userEmail ||
        (Boolean(userCode) && inv.customerCode?.trim().toUpperCase() === userCode),
    );
  }

  public async createSalesInvoiceFromSalesOrder(input: {
    soId: string;
    invoiceDate?: string;
    dueDate?: string;
    notes?: string;
    actorUser: PublicUser;
  }): Promise<{ salesInvoice: SalesInvoice; salesOrder: SalesOrder; order: OrderRecord }> {
    await this.init();
    if (!Array.isArray(this.state.salesInvoices)) {
      this.state.salesInvoices = [];
    }
    const so = this.state.salesOrders.find((s) => s.id === input.soId);
    if (!so) throw new Error('Sales Order tidak ditemukan.');
    if (so.linkedInvoiceNumber) {
      throw new Error(`Sales Order ${so.soNumber} sudah memiliki invoice (${so.linkedInvoiceNumber}).`);
    }
    if (so.status !== 'confirmed') {
      throw new Error(
        `Sales Order ${so.soNumber} harus berstatus Confirmed terlebih dahulu sebelum dibuatkan Faktur & Invoice.`,
      );
    }

    if (
      input.actorUser.role === 'partner' &&
      so.partnerId !== input.actorUser.id &&
      so.partnerCode !== input.actorUser.partnerCode
    ) {
      throw new Error('Anda tidak memiliki akses untuk menerbitkan invoice dari SO ini.');
    }

    const firstItem = so.items[0];
    const bl = this.state.businessLines.find((b) => b.key === so.businessLineKey)!;
    const now = new Date();
    const todayDate = now.toISOString().slice(0, 10);
    const invoiceDate =
      input.actorUser.role === 'super_admin' ? input.invoiceDate?.trim() || todayDate : todayDate;
    const parsedInvDate = new Date(`${invoiceDate}T00:00:00Z`);
    const safeInvDate = Number.isNaN(parsedInvDate.getTime()) ? now : parsedInvDate;
    const defaultDueDate = new Date(safeInvDate.getTime() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const dueDate = input.dueDate?.trim() || defaultDueDate;

    const ym = `${safeInvDate.getUTCFullYear()}${String(safeInvDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const counter =
      typeof this.state.salesInvoiceCounter === 'number' && this.state.salesInvoiceCounter >= 1
        ? this.state.salesInvoiceCounter
        : 1;
    this.state.salesInvoiceCounter = counter + 1;
    const invoiceNumber = `IN${ym}${String(counter).padStart(4, '0')}`;

    const totalCost = so.items.reduce((sum, it) => {
      const prod = this.state.products.find((p) => p.id === it.productId);
      return sum + (prod ? prod.baseCost * it.qty : 0);
    }, 0);

    const partner = so.partnerId
      ? this.state.users.find((u) => u.id === so.partnerId)
      : undefined;
    const firstProd = this.state.products.find((p) => p.id === firstItem.productId);
    const commPct =
      so.source === 'wordpress'
        ? 0
        : partner
          ? partner.commissionRatePct ?? firstProd?.partnerCommissionPct ?? 15
          : 0;
    const commissionAmount =
      so.source === 'wordpress' || !partner ? 0 : Math.round((so.totalAmount * commPct) / 100);

    const matchingClient = this.state.users.find(
      (u) => u.email.toLowerCase() === so.customerEmail.toLowerCase(),
    );

    const formattedCustomerAddress = matchingClient?.address
      ? [
          matchingClient.address.streetAddress,
          matchingClient.address.villageName,
          matchingClient.address.districtName,
          matchingClient.address.regencyName,
          matchingClient.address.provinceName,
          matchingClient.address.postalCode,
        ]
          .filter(Boolean)
          .join(', ')
      : undefined;

    const productSummaryName =
      so.items.length > 1
        ? `${firstItem.productName} (+${so.items.length - 1} item lainnya)`
        : firstItem.productName;

    const resolvedNotes = input.notes !== undefined ? input.notes.trim() : so.notes;
    const nowIso = now.toISOString();

    const order: OrderRecord = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      invoiceNumber,
      businessLineId: bl.id,
      businessLineKey: bl.key,
      businessLineName: bl.name,
      productId: firstItem.productId,
      productName: productSummaryName,
      clientName: so.customerName,
      clientEmail: so.customerEmail,
      clientPhone: so.customerPhone,
      clientUserId: matchingClient?.id,
      partnerCode: so.partnerCode,
      partnerId: so.partnerId,
      partnerName: so.partnerName,
      quantity: so.items.reduce((s, it) => s + it.qty, 0),
      unitPrice: so.items.length === 1 ? firstItem.unitPrice : so.totalAmount,
      discountAmount: so.discountAmount,
      totalAmount: so.totalAmount,
      estimatedCost: totalCost,
      commissionAmount,
      notes: `${so.soNumber}${resolvedNotes ? ` — ${resolvedNotes}` : ''}`,
      orderStatus: 'menunggu_bayar',
      paymentStatus: 'unpaid',
      createdAt: nowIso,
    };

    const salesInvoice: SalesInvoice = {
      id: `inv-${crypto.randomUUID().slice(0, 8)}`,
      invoiceNumber,
      invoiceDate,
      dueDate,
      soId: so.id,
      soNumber: so.soNumber,
      soDate: so.soDate,
      businessLineKey: so.businessLineKey,
      businessLineName: so.businessLineName,
      customerCode: so.customerCode || matchingClient?.userCode,
      customerName: so.customerName,
      customerEmail: so.customerEmail,
      customerPhone: so.customerPhone,
      customerAddress: formattedCustomerAddress,
      partnerCode: so.partnerCode,
      partnerId: so.partnerId,
      partnerName: so.partnerName,
      source: so.source,
      clientName: so.clientName,
      wpPostId: so.wpPostId,
      wpPostUrl: so.wpPostUrl,
      wpAuthorUsername: so.wpAuthorUsername,
      items: so.items.map((it) => ({ ...it })),
      subtotalAmount: so.subtotalAmount,
      discountAmount: so.discountAmount,
      totalAmount: so.totalAmount,
      notes: resolvedNotes,
      paymentStatus: 'unpaid',
      paidAmount: 0,
      remainingAmount: so.totalAmount,
      linkedOrderId: order.id,
      createdBy: input.actorUser.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.state.orders.unshift(order);
    this.state.salesInvoices.unshift(salesInvoice);
    so.status = 'invoiced';
    so.linkedInvoiceNumber = invoiceNumber;
    so.updatedAt = nowIso;

    await this.persist();
    return { salesInvoice, salesOrder: so, order };
  }

  public async verifySalesInvoicePayment(
    invoiceId: string,
    recordedBy: string,
  ): Promise<{ salesInvoice: SalesInvoice; order?: OrderRecord }> {
    await this.init();
    const inv = (this.state.salesInvoices || []).find((i) => i.id === invoiceId);
    if (!inv) throw new Error('Faktur & Invoice tidak ditemukan.');

    let updatedOrder: OrderRecord | undefined;
    if (inv.linkedOrderId) {
      updatedOrder = await this.verifyOrderPayment(inv.linkedOrderId, recordedBy);
    } else {
      inv.paymentStatus = 'paid';
      inv.paidAmount = inv.totalAmount;
      inv.remainingAmount = 0;
      inv.paidAt = new Date().toISOString();
      inv.updatedAt = inv.paidAt;
      await this.persist();
    }

    const refreshed = this.state.salesInvoices.find((i) => i.id === invoiceId)!;
    return { salesInvoice: refreshed, order: updatedOrder };
  }

  public async deleteSalesInvoice(id: string, actorUser: PublicUser): Promise<void> {
    await this.init();
    const inv = (this.state.salesInvoices || []).find((i) => i.id === id);
    if (!inv) throw new Error('Faktur & Invoice tidak ditemukan.');

    if (
      actorUser.role === 'partner' &&
      inv.partnerId !== actorUser.id &&
      inv.partnerCode !== actorUser.partnerCode
    ) {
      throw new Error('Anda tidak memiliki akses untuk menghapus faktur ini.');
    }

    const currentPaid = inv.paidAmount ?? (inv.paymentStatus === 'paid' ? inv.totalAmount : 0);
    if (
      inv.paymentStatus === 'paid' ||
      inv.paymentStatus === 'dp' ||
      inv.paymentStatus === 'cicil' ||
      currentPaid > 0
    ) {
      throw new Error('Faktur yang sudah memiliki pembayaran (DP, Cicilan, atau Lunas) tidak dapat dihapus.');
    }

    const linkedSo = this.state.salesOrders.find((s) => s.id === inv.soId);
    if (linkedSo) {
      linkedSo.status = 'confirmed';
      linkedSo.linkedInvoiceNumber = undefined;
      linkedSo.updatedAt = new Date().toISOString();
    }

    if (inv.linkedOrderId) {
      this.state.orders = this.state.orders.filter((o) => o.id !== inv.linkedOrderId);
    }

    this.state.salesInvoices = this.state.salesInvoices.filter((i) => i.id !== id);
    await this.persist();
  }

  public async listInvoicePayments(): Promise<InvoicePaymentRecord[]> {
    await this.init();
    if (!Array.isArray(this.state.invoicePayments)) {
      this.state.invoicePayments = [];
    }
    return this.state.invoicePayments;
  }

  public async recordInvoicePayment(input: {
    invoiceId: string;
    paymentDate: string;
    paymentType: PaymentSchemeType;
    paymentMethod: string;
    amount: number;
    notes?: string;
    actorUser: PublicUser;
  }): Promise<{ payment: InvoicePaymentRecord; salesInvoice: SalesInvoice; order?: OrderRecord }> {
    await this.init();
    if (!Array.isArray(this.state.invoicePayments)) {
      this.state.invoicePayments = [];
    }
    const inv = (this.state.salesInvoices || []).find((i) => i.id === input.invoiceId);
    if (!inv) throw new Error('Faktur & Invoice tidak ditemukan.');
    if (inv.paymentStatus === 'paid' || inv.paymentStatus === 'refunded') {
      throw new Error(`Faktur ${inv.invoiceNumber} sudah berstatus Lunas atau tidak aktif.`);
    }

    const previousPaid = inv.paidAmount ?? 0;
    const currentRemaining = Math.max(0, inv.totalAmount - previousPaid);
    if (currentRemaining <= 0) {
      throw new Error(`Faktur ${inv.invoiceNumber} tidak memiliki sisa tagihan.`);
    }

    const rawAmount = Math.round(Number(input.amount) || 0);
    const amount = input.paymentType === 'lunas' ? currentRemaining : rawAmount;
    if (amount <= 0) {
      throw new Error('Nominal pembayaran harus lebih dari Rp 0.');
    }
    if (amount > currentRemaining) {
      throw new Error(
        `Nominal pembayaran melebihi sisa tagihan (${currentRemaining.toLocaleString('id-ID')}).`,
      );
    }

    const totalPaidAfter = previousPaid + amount;
    const remainingAfter = Math.max(0, inv.totalAmount - totalPaidAfter);
    const resolvedPaymentType: PaymentSchemeType =
      remainingAfter === 0 ? 'lunas' : input.paymentType === 'dp' ? 'dp' : 'cicil';

    const now = new Date();
    const todayDate = now.toISOString().slice(0, 10);
    const payDate =
      input.actorUser.role === 'super_admin' ? input.paymentDate?.trim() || todayDate : todayDate;
    const parsedPayDate = new Date(`${payDate}T00:00:00Z`);
    const safePayDate = Number.isNaN(parsedPayDate.getTime()) ? now : parsedPayDate;
    const ym = `${safePayDate.getUTCFullYear()}${String(safePayDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const counter =
      typeof this.state.paymentCounter === 'number' && this.state.paymentCounter >= 1
        ? this.state.paymentCounter
        : 1;
    this.state.paymentCounter = counter + 1;
    const paymentNumber = `PAY${ym}${String(counter).padStart(4, '0')}`;
    const nowIso = now.toISOString();

    const payment: InvoicePaymentRecord = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      paymentNumber,
      paymentDate: payDate,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      soNumber: inv.soNumber,
      customerCode: inv.customerCode,
      customerName: inv.customerName,
      customerEmail: inv.customerEmail,
      customerPhone: inv.customerPhone,
      businessLineName: inv.businessLineName,
      paymentType: resolvedPaymentType,
      paymentMethod: input.paymentMethod?.trim() || 'Transfer Bank',
      amount,
      previousPaidAmount: previousPaid,
      totalPaidAfter,
      remainingAfter,
      notes: (input.notes || '').trim(),
      receivedBy: input.actorUser.name,
      createdAt: nowIso,
    };

    inv.paidAmount = totalPaidAfter;
    inv.remainingAmount = remainingAfter;
    inv.updatedAt = nowIso;

    let updatedOrder: OrderRecord | undefined;
    if (remainingAfter === 0) {
      inv.paymentStatus = 'paid';
      inv.paidAt = nowIso;
      if (inv.linkedOrderId) {
        updatedOrder = await this.verifyOrderPayment(inv.linkedOrderId, input.actorUser.name);
      }
    } else {
      inv.paymentStatus = resolvedPaymentType === 'dp' ? 'dp' : 'cicil';
      if (inv.linkedOrderId) {
        const ord = this.state.orders.find((o) => o.id === inv.linkedOrderId);
        if (ord && ord.paymentStatus !== 'paid') {
          ord.paymentStatus = inv.paymentStatus;
          updatedOrder = ord;
        }
      }
    }

    this.state.invoicePayments.unshift(payment);
    await this.persist();
    return { payment, salesInvoice: inv, order: updatedOrder };
  }

  public async deleteInvoicePayment(paymentId: string): Promise<void> {
    await this.init();
    if (!Array.isArray(this.state.invoicePayments)) {
      this.state.invoicePayments = [];
    }
    const target = this.state.invoicePayments.find((p) => p.id === paymentId);
    if (!target) throw new Error('Data penerimaan pembayaran tidak ditemukan.');

    this.state.invoicePayments = this.state.invoicePayments.filter((p) => p.id !== paymentId);

    const inv = (this.state.salesInvoices || []).find((i) => i.id === target.invoiceId);
    if (inv) {
      const remainingRecords = this.state.invoicePayments.filter((p) => p.invoiceId === inv.id);
      const recalculatedPaid = remainingRecords.reduce((s, r) => s + r.amount, 0);
      inv.paidAmount = recalculatedPaid;
      inv.remainingAmount = Math.max(0, inv.totalAmount - recalculatedPaid);
      inv.updatedAt = new Date().toISOString();

      if (inv.remainingAmount === 0 && recalculatedPaid > 0) {
        inv.paymentStatus = 'paid';
      } else if (recalculatedPaid === 0) {
        inv.paymentStatus = 'unpaid';
        inv.paidAt = undefined;
      } else {
        const hasDp = remainingRecords.some((r) => r.paymentType === 'dp');
        const latestType = remainingRecords[0]?.paymentType;
        inv.paymentStatus = latestType === 'dp' || (hasDp && remainingRecords.length === 1) ? 'dp' : 'cicil';
        inv.paidAt = undefined;
      }

      if (inv.linkedOrderId) {
        const ord = this.state.orders.find((o) => o.id === inv.linkedOrderId);
        if (ord && inv.paymentStatus !== 'paid') {
          ord.paymentStatus = inv.paymentStatus;
          ord.paidAt = undefined;
          if (ord.orderStatus === 'diproses') {
            ord.orderStatus = 'menunggu_bayar';
          }
        }
      }
    }

    await this.persist();
  }

  public async convertSalesOrderToInvoice(
    id: string,
    actorUser: PublicUser,
  ): Promise<{ salesInvoice: SalesInvoice; salesOrder: SalesOrder; order: OrderRecord }> {
    return this.createSalesInvoiceFromSalesOrder({
      soId: id,
      actorUser,
    });
  }

  public async listCashBankAccounts(): Promise<CashBankAccount[]> {
    await this.init();
    if (!Array.isArray(this.state.cashBankAccounts)) {
      this.state.cashBankAccounts = [];
    }
    return this.state.cashBankAccounts;
  }

  public async createCashBankAccount(input: {
    code?: string;
    name: string;
    accountType: CashBankAccountType;
    bankName: string;
    bankLogoSlug?: string;
    accountNumber?: string;
    accountHolder?: string;
    instructions?: string;
    qrisImageUrl?: string;
    showInDashboard?: boolean;
    showInCatalog?: boolean;
    isActive?: boolean;
  }): Promise<CashBankAccount> {
    await this.init();
    if (!Array.isArray(this.state.cashBankAccounts)) {
      this.state.cashBankAccounts = [];
    }
    const cleanName = input.name.trim();
    const cleanBank = input.bankName.trim();
    if (!cleanName || !cleanBank) {
      throw new Error('Nama metode pembayaran dan nama bank/penyedia wajib diisi.');
    }

    let counter =
      typeof this.state.cashBankCounter === 'number' && this.state.cashBankCounter >= 1
        ? this.state.cashBankCounter
        : this.state.cashBankAccounts.length + 1;
    let cleanCode = `KB${String(counter).padStart(3, '0')}`;
    while (this.state.cashBankAccounts.some((a) => a.code.toUpperCase() === cleanCode)) {
      counter += 1;
      cleanCode = `KB${String(counter).padStart(3, '0')}`;
    }
    this.state.cashBankCounter = counter + 1;

    const now = new Date().toISOString();
    const cleanQrisUrl =
      (input.accountType || 'bank') === 'qris' && input.qrisImageUrl?.trim()
        ? input.qrisImageUrl.trim()
        : undefined;
    const account: CashBankAccount = {
      id: `kb-${crypto.randomUUID().slice(0, 8)}`,
      code: cleanCode,
      name: cleanName,
      accountType: input.accountType || 'bank',
      bankName: cleanBank,
      bankLogoSlug: input.bankLogoSlug?.trim() || undefined,
      accountNumber: (input.accountNumber || '-').trim() || '-',
      accountHolder: (input.accountHolder || 'Media Creative Digital').trim(),
      instructions: (input.instructions || '').trim(),
      qrisImageUrl: cleanQrisUrl,
      showInDashboard: input.showInDashboard ?? true,
      showInCatalog: input.showInCatalog ?? false,
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };

    this.state.cashBankAccounts.push(account);
    await this.persist();
    return account;
  }

  public async updateCashBankAccount(
    id: string,
    patch: Partial<{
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
    }>,
  ): Promise<CashBankAccount> {
    await this.init();
    if (!Array.isArray(this.state.cashBankAccounts)) {
      this.state.cashBankAccounts = [];
    }
    const account = this.state.cashBankAccounts.find((a) => a.id === id);
    if (!account) throw new Error('Data Kas & Bank tidak ditemukan.');
    if (patch.name !== undefined) {
      if (!patch.name.trim()) throw new Error('Nama metode pembayaran wajib diisi.');
      account.name = patch.name.trim();
    }
    if (patch.accountType !== undefined) account.accountType = patch.accountType;
    if (patch.bankName !== undefined) {
      if (!patch.bankName.trim()) throw new Error('Nama bank / penyedia wajib diisi.');
      account.bankName = patch.bankName.trim();
    }
    if (patch.bankLogoSlug !== undefined) {
      account.bankLogoSlug = patch.bankLogoSlug.trim() || undefined;
    }
    if (patch.accountNumber !== undefined) {
      account.accountNumber = patch.accountNumber.trim() || '-';
    }
    if (patch.accountHolder !== undefined) {
      account.accountHolder = patch.accountHolder.trim() || 'Media Creative Digital';
    }
    if (patch.instructions !== undefined) account.instructions = patch.instructions.trim();
    if (patch.qrisImageUrl !== undefined) {
      account.qrisImageUrl = patch.qrisImageUrl.trim() || undefined;
    }
    if (account.accountType !== 'qris') {
      account.qrisImageUrl = undefined;
    }
    if (patch.showInDashboard !== undefined) account.showInDashboard = patch.showInDashboard;
    if (patch.showInCatalog !== undefined) account.showInCatalog = patch.showInCatalog;
    if (patch.isActive !== undefined) account.isActive = patch.isActive;
    account.updatedAt = new Date().toISOString();

    await this.persist();
    return account;
  }

  public async deleteCashBankAccount(id: string): Promise<void> {
    await this.init();
    if (!Array.isArray(this.state.cashBankAccounts)) {
      this.state.cashBankAccounts = [];
    }
    const target = this.state.cashBankAccounts.find((a) => a.id === id);
    if (!target) throw new Error('Data Kas & Bank tidak ditemukan.');
    this.state.cashBankAccounts = this.state.cashBankAccounts.filter((a) => a.id !== id);
    await this.persist();
  }

  // ── Sales Targets (Per Business Line & Month) ────────────────────────────
  public async listSalesTargets(): Promise<SalesTarget[]> {
    await this.init();
    if (!Array.isArray(this.state.salesTargets)) {
      this.state.salesTargets = [];
    }
    return this.state.salesTargets;
  }

  public async upsertSalesTargetsForPeriod(input: {
    periodMonth: string;
    items: Array<{
      businessLineKey: BusinessLineKey;
      targetRevenue: number;
      targetOrders?: number;
      notes?: string;
    }>;
    actorUser: PublicUser;
  }): Promise<SalesTarget[]> {
    await this.init();
    if (!Array.isArray(this.state.salesTargets)) {
      this.state.salesTargets = [];
    }

    const cleanPeriod = input.periodMonth.trim();
    if (!/^\d{4}-\d{2}$/.test(cleanPeriod)) {
      throw new Error('Periode bulan target harus berformat YYYY-MM.');
    }

    const nowIso = new Date().toISOString();

    for (const raw of input.items) {
      const bl = this.state.businessLines.find((b) => b.key === raw.businessLineKey);
      if (!bl) continue;

      const targetRevenue = Math.max(0, Math.round(Number(raw.targetRevenue) || 0));
      const targetOrders = Math.max(0, Math.round(Number(raw.targetOrders) || 0));
      const notes = (raw.notes || '').trim();

      const existingIdx = this.state.salesTargets.findIndex(
        (t) => t.periodMonth === cleanPeriod && t.businessLineKey === bl.key,
      );

      if (existingIdx >= 0) {
        this.state.salesTargets[existingIdx] = {
          ...this.state.salesTargets[existingIdx],
          businessLineName: bl.name,
          targetRevenue,
          targetOrders,
          notes: notes || undefined,
          updatedBy: input.actorUser.name,
          updatedAt: nowIso,
        };
      } else {
        this.state.salesTargets.push({
          id: `tgt-${cleanPeriod}-${bl.key}`,
          periodMonth: cleanPeriod,
          businessLineKey: bl.key,
          businessLineName: bl.name,
          targetRevenue,
          targetOrders,
          notes: notes || undefined,
          updatedBy: input.actorUser.name,
          updatedAt: nowIso,
        });
      }
    }

    await this.persist();
    return this.state.salesTargets;
  }
}

export const store = new StoreRepository();
