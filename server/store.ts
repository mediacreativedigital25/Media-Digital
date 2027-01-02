import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  BusinessLine,
  BusinessLineFinanceSummary,
  BusinessLineKey,
  BusinessSettings,
  CashBankAccount,
  CashBankAccountType,
  CommissionPayoutRequest,
  CommissionRecord,
  CostCategory,
  CostEntry,
  ExpenseActivityRecord,
  ExpenseCategoryRecord,
  ExpenseItem,
  ExpenseStatus,
  ExpenseTransaction,
  FinanceReport,
  HomepageMediaSettings,
  InvoicePaymentRecord,
  MediaAsset,
  NotificationLog,
  OrderLineItem,
  OrderRecord,
  OrderStatus,
  PaymentSchemeType,
  PaymentStatus,
  Product,
  ProductBillingScheme,
  ProductCategory,
  PublicBusinessSettings,
  PublicUser,
  SalesInvoice,
  SalesInvoiceRestockItem,
  SalesOrder,
  SalesOrderItem,
  SalesOrderStatus,
  SalesTarget,
  UserAddress,
  UserDiscountRule,
  UserMarketDiscountMap,
  UserRole,
  VoucherDiscountType,
  VoucherRecord,
} from '../src/types/domain.ts';
import { calculateUserDiscountForLines } from '../src/lib/discount.ts';
import {
  evaluateVoucherDiscount,
  normalizeVoucherCode,
} from '../src/lib/voucher.ts';
import { hashPassword, verifyPassword } from './auth.ts';
import {
  isRequireSupabase,
  isSupabaseConfigured,
  normalizeStorageUrl,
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

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  businessName: 'Media Creative Digital',
  tagline: 'Satu ekosistem digital untuk berbagai kebutuhan bisnis Anda',
  logoUrl: '',
  address: 'Indonesia',
  whatsapp: '085158636606',
  email: 'mediacreativedigital25@gmail.com',
  website: '',
  operatingHours: 'Senin - Sabtu, 09:00 - 17:00 WIB',
  taxId: '',
  invoiceFooterNote:
    'Terima kasih telah mempercayakan kebutuhan digital Anda kepada kami.',
  paymentNote:
    'Mohon sertakan nomor invoice pada berita transfer dan unggah bukti pembayaran melalui tautan Cek Tagihan & Bayar.',
  waNotifyOnInvoice: true,
  waNotifyOnPaymentApproved: true,
  waNotifyOnWpPublish: true,
  waInvoiceTemplate: [
    '*RINCIAN INVOICE*',
    '',
    'Halo, *{customerName}*,',
    'Terima kasih telah menggunakan layanan *{businessName}*. Berikut adalah rincian invoice Anda:',
    '',
    'Nomor Invoice : *#{invoiceNumber}*',
    'Tanggal : {invoiceDate}',
    'Jatuh Tempo : {dueDate}',
    'Layanan : *{productName}*',
    'Total : *{totalAmount}*',
    '',
    'Silakan melakukan pembayaran melalui metode berikut:',
    '{paymentMethods}',
    '',
    '🔗 *Cek Tagihan & Bayar:*',
    '{payUrl}',
    '',
    'Jika Anda sudah melakukan pembayaran, mohon abaikan pesan ini.',
    '',
    'Info & Layanan:',
    '{businessWhatsapp}',
  ].join('\n'),
  waPaymentApprovedTemplate: [
    '*PEMBAYARAN BERHASIL*',
    '',
    'Halo *{customerName}*,',
    'Pembayaran Anda di *{businessName}* telah berhasil diproses.',
    '',
    'Detail Pembayaran:',
    'Nomor Invoice : *#{invoiceNumber}*',
    'Tanggal : {paymentDate}',
    'Layanan : *{productName}*',
    'Total : *{amountPaid}*',
    'Status tagihan: {paymentStatus}',
    '',
    '🔗 *Cek Status Tagihan:*',
    '{payUrl}',
    '',
    'Terima kasih telah menggunakan layanan kami.',
    '',
    'Info & Layanan:',
    '{businessWhatsapp}',
  ].join('\n'),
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

function slugifyExpenseKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const DEFAULT_EXPENSE_CATEGORIES: ExpenseCategoryRecord[] = [
  {
    id: 'expcat-operasional',
    code: 'JNS001',
    key: 'operasional',
    name: 'Operasional Umum',
    description: 'Listrik, internet kantor, ATK, transport, kurir, konsumsi rapat & tim',
    requiresVehicleDetails: false,
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expcat-infrastruktur_r2',
    code: 'JNS002',
    key: 'infrastruktur_r2',
    name: 'Infrastruktur / R2 / Cloud',
    description: 'Server VPS, Cloudflare R2 storage, domain, SSL, lisensi software & API',
    requiresVehicleDetails: false,
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expcat-produksi_vendor',
    code: 'JNS003',
    key: 'produksi_vendor',
    name: 'Produksi / Vendor',
    description: 'Fee freelancer, jasa produksi, cetak materi, subkontraktor pihak ketiga',
    requiresVehicleDetails: false,
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expcat-marketing',
    code: 'JNS004',
    key: 'marketing',
    name: 'Marketing & Iklan',
    description: 'Top up Meta Ads, Google Ads, TikTok Ads, KOL, materi kampanye promosi',
    requiresVehicleDetails: false,
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expcat-kendaraan',
    code: 'JNS005',
    key: 'kendaraan',
    name: 'Kendaraan',
    description: 'Pembelian BBM (bensin/solar), servis kendaraan, ganti oli, tol, parkir, & pajak',
    requiresVehicleDetails: true,
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
];

const DEFAULT_EXPENSE_ACTIVITIES: ExpenseActivityRecord[] = [
  {
    id: 'expact-001',
    code: 'AKT001',
    title: 'Langganan Cloudflare R2 Storage',
    categoryKey: 'infrastruktur_r2',
    categoryName: 'Infrastruktur / R2 / Cloud',
    hint: 'Biaya penyimpanan media & aset bulanan',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-002',
    code: 'AKT002',
    title: 'Sewa Server VPS & Cloud Hosting',
    categoryKey: 'infrastruktur_r2',
    categoryName: 'Infrastruktur / R2 / Cloud',
    hint: 'Infrastruktur server aplikasi & database',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-003',
    code: 'AKT003',
    title: 'Perpanjangan Domain & SSL',
    categoryKey: 'infrastruktur_r2',
    categoryName: 'Infrastruktur / R2 / Cloud',
    hint: 'Registrasi atau perpanjangan domain klien/internal',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-004',
    code: 'AKT004',
    title: 'Langganan API & Layanan SaaS (Fonnte / AI)',
    categoryKey: 'infrastruktur_r2',
    categoryName: 'Infrastruktur / R2 / Cloud',
    hint: 'Gateway WhatsApp, API pihak ketiga, atau tool kerja',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-005',
    code: 'AKT005',
    title: 'Tagihan Internet & Listrik Kantor',
    categoryKey: 'operasional',
    categoryName: 'Operasional Umum',
    hint: 'Utilitas rutin operasional kantor',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-006',
    code: 'AKT006',
    title: 'Pembelian ATK & Perlengkapan Kantor',
    categoryKey: 'operasional',
    categoryName: 'Operasional Umum',
    hint: 'Alat tulis, kertas, tinta printer, dan perlengkapan kerja',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-007',
    code: 'AKT007',
    title: 'Biaya Transport, Bensin & Kurir',
    categoryKey: 'operasional',
    categoryName: 'Operasional Umum',
    hint: 'Pengiriman dokumen/barang atau perjalanan dinas',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-008',
    code: 'AKT008',
    title: 'Konsumsi Rapat & Operasional Tim',
    categoryKey: 'operasional',
    categoryName: 'Operasional Umum',
    hint: 'Makan siang tim, jamuan tamu, atau rapat proyek',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-009',
    code: 'AKT009',
    title: 'Pembayaran Fee Freelancer / Talent',
    categoryKey: 'produksi_vendor',
    categoryName: 'Produksi / Vendor',
    hint: 'Honor desainer, developer, video editor, atau penulis',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-010',
    code: 'AKT010',
    title: 'Biaya Vendor Cetak & Produksi',
    categoryKey: 'produksi_vendor',
    categoryName: 'Produksi / Vendor',
    hint: 'Vendor percetakan, merchandise, atau produksi proyek',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-011',
    code: 'AKT011',
    title: 'Top Up Saldo Iklan Meta / Instagram Ads',
    categoryKey: 'marketing',
    categoryName: 'Marketing & Iklan',
    hint: 'Anggaran kampanye iklan berbayar Meta',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-012',
    code: 'AKT012',
    title: 'Top Up Saldo Iklan Google / TikTok Ads',
    categoryKey: 'marketing',
    categoryName: 'Marketing & Iklan',
    hint: 'Anggaran kampanye pencarian & video berbayar',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-013',
    code: 'AKT013',
    title: 'Pengisian BBM / Bahan Bakar Kendaraan',
    categoryKey: 'kendaraan',
    categoryName: 'Kendaraan',
    hint: 'Pembelian bensin atau solar kendaraan operasional',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-014',
    code: 'AKT014',
    title: 'Servis & Perawatan Kendaraan',
    categoryKey: 'kendaraan',
    categoryName: 'Kendaraan',
    hint: 'Servis berkala, ganti oli, ban, atau perbaikan kendaraan',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
  {
    id: 'expact-015',
    code: 'AKT015',
    title: 'Biaya Tol, Parkir & Operasional Jalan',
    categoryKey: 'kendaraan',
    categoryName: 'Kendaraan',
    hint: 'Saldo e-toll, parkir lapangan, atau retribusi perjalanan',
    isActive: true,
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  },
];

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
    expenseCategories: DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c })),
    expenseActivities: DEFAULT_EXPENSE_ACTIVITIES.map((a) => ({ ...a })),
    expenseTransactions: [],
    commissions,
    commissionPayouts: [],
    salesTargets: [],
    media,
    notifications,
    vouchers: [],
    invoiceCounter: 1,
    soCounter: 1,
    salesInvoiceCounter: 1,
    paymentCounter: 1,
    cashBankCounter: 5,
    productCategoryCounter,
    expenseCategoryCounter: DEFAULT_EXPENSE_CATEGORIES.length + 1,
    expenseActivityCounter: DEFAULT_EXPENSE_ACTIVITIES.length + 1,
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
    if (!Array.isArray(next.commissionPayouts)) {
      next.commissionPayouts = [];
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
    if (!Array.isArray(next.expenseCategories) || next.expenseCategories.length === 0) {
      next.expenseCategories = DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c }));
      next.expenseCategoryCounter = DEFAULT_EXPENSE_CATEGORIES.length + 1;
      patched = true;
    }
    if (typeof next.expenseCategoryCounter !== 'number' || next.expenseCategoryCounter < 1) {
      next.expenseCategoryCounter = (next.expenseCategories?.length || 0) + 1;
      patched = true;
    }
    if (!Array.isArray(next.expenseActivities) || next.expenseActivities.length === 0) {
      next.expenseActivities = DEFAULT_EXPENSE_ACTIVITIES.map((a) => ({ ...a }));
      next.expenseActivityCounter = DEFAULT_EXPENSE_ACTIVITIES.length + 1;
      patched = true;
    }
    if (typeof next.expenseActivityCounter !== 'number' || next.expenseActivityCounter < 1) {
      next.expenseActivityCounter = (next.expenseActivities?.length || 0) + 1;
      patched = true;
    }
    if (!Array.isArray(next.salesTargets)) {
      next.salesTargets = [];
      patched = true;
    }
    if (!Array.isArray(next.vouchers)) {
      next.vouchers = [];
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
      if (acc.qrisImageUrl) {
        const normalized = normalizeStorageUrl(acc.qrisImageUrl);
        if (normalized !== acc.qrisImageUrl) {
          acc.qrisImageUrl = normalized;
          patched = true;
        }
      }
    }

    const fixUrl = (raw?: string): string | undefined => {
      if (!raw) return raw;
      const normalized = normalizeStorageUrl(raw);
      if (normalized && normalized !== raw) {
        patched = true;
        return normalized;
      }
      return raw;
    };

    for (const asset of next.media || []) {
      asset.url = fixUrl(asset.url) || asset.url;
    }
    for (const p of next.products || []) {
      p.thumbnailUrl = fixUrl(p.thumbnailUrl) ?? p.thumbnailUrl;
      if (Array.isArray(p.galleryUrls)) {
        p.galleryUrls = p.galleryUrls.map((g) => fixUrl(g) ?? g);
      }
    }
    for (const bl of next.businessLines || []) {
      bl.logoUrl = fixUrl(bl.logoUrl);
    }
    for (const ord of next.orders || []) {
      ord.paymentProofUrl = fixUrl(ord.paymentProofUrl);
      ord.paymentQrisUrl = fixUrl(ord.paymentQrisUrl);
    }
    for (const pay of next.invoicePayments || []) {
      pay.proofUrl = fixUrl(pay.proofUrl);
    }
    for (const cost of next.costs || []) {
      cost.proofUrl = fixUrl(cost.proofUrl);
    }
    for (const tx of next.expenseTransactions || []) {
      for (const item of tx.items || []) {
        item.proofUrl = fixUrl(item.proofUrl);
      }
    }
    if (next.homepageMedia) {
      next.homepageMedia.heroImageUrl =
        fixUrl(next.homepageMedia.heroImageUrl) ?? next.homepageMedia.heroImageUrl;
      next.homepageMedia.queinviteImageUrl =
        fixUrl(next.homepageMedia.queinviteImageUrl) ?? next.homepageMedia.queinviteImageUrl;
      next.homepageMedia.guestlyImageUrl =
        fixUrl(next.homepageMedia.guestlyImageUrl) ?? next.homepageMedia.guestlyImageUrl;
      next.homepageMedia.webappImageUrl =
        fixUrl(next.homepageMedia.webappImageUrl) ?? next.homepageMedia.webappImageUrl;
    }
    if (next.businessSettings?.logoUrl) {
      next.businessSettings.logoUrl = fixUrl(next.businessSettings.logoUrl);
    }

    return { state: next, patched };
  }

  private ensureDataDir(): void {
    if (process.env.CLOUDFLARE_WORKER === 'true') return;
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

  private formatUserAddress(user?: StoredUser): string | undefined {
    if (!user?.address) return undefined;
    const parts = [
      user.address.streetAddress,
      user.address.villageName,
      user.address.districtName,
      user.address.regencyName,
      user.address.provinceName,
      user.address.postalCode,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : undefined;
  }

  private generateUniqueSoNumber(soDate: string, existingNumbers?: Set<string>): string {
    const parsed = new Date(`${soDate}T00:00:00Z`);
    const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    const ym = `${safeDate.getUTCFullYear()}${String(safeDate.getUTCMonth() + 1).padStart(2, '0')}`;
    let counter = typeof this.state.soCounter === 'number' && this.state.soCounter >= 1 ? this.state.soCounter : 1;
    let soNumber = `SO${ym}${String(counter).padStart(4, '0')}`;
    while (existingNumbers?.has(soNumber.toUpperCase())) {
      counter += 1;
      soNumber = `SO${ym}${String(counter).padStart(4, '0')}`;
    }
    this.state.soCounter = counter + 1;
    existingNumbers?.add(soNumber.toUpperCase());
    return soNumber;
  }

  private generateUniqueSalesInvoiceNumber(dateInput: Date | string): string {
    const safeDate =
      dateInput instanceof Date
        ? Number.isNaN(dateInput.getTime())
          ? new Date()
          : dateInput
        : (() => {
            const parsed = new Date(`${dateInput}T00:00:00Z`);
            return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
          })();
    const ym = `${safeDate.getUTCFullYear()}${String(safeDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const existing = new Set<string>([
      ...(this.state.salesInvoices || []).map((inv) => (inv.invoiceNumber || '').trim().toUpperCase()),
      ...(this.state.orders || []).map((ord) => (ord.invoiceNumber || '').trim().toUpperCase()),
    ]);
    let counter =
      typeof this.state.salesInvoiceCounter === 'number' && this.state.salesInvoiceCounter >= 1
        ? this.state.salesInvoiceCounter
        : 1;
    let invoiceNumber = `IN${ym}${String(counter).padStart(4, '0')}`;
    while (existing.has(invoiceNumber.toUpperCase())) {
      counter += 1;
      invoiceNumber = `IN${ym}${String(counter).padStart(4, '0')}`;
    }
    this.state.salesInvoiceCounter = counter + 1;
    return invoiceNumber;
  }

  private isPartnerLikeRole(role?: UserRole): boolean {
    return role === 'partner' || role === 'partner_group';
  }

  private findActivePartnerLikeByEmail(email?: string): StoredUser | undefined {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail) return undefined;
    return this.state.users.find(
      (u) =>
        u.isActive &&
        this.isPartnerLikeRole(u.role) &&
        u.email.trim().toLowerCase() === cleanEmail,
    );
  }

  private resolvePartnerGroupAndReseller(
    partnerInput?: StoredUser,
    actorUser?: PublicUser,
  ): {
    assignedPartner?: StoredUser;
    reseller?: StoredUser;
    effectiveCommissionRatePct: number;
  } {
    let partner = partnerInput;
    if (!partner && this.isPartnerLikeRole(actorUser?.role)) {
      partner = this.state.users.find((u) => u.id === actorUser!.id);
    }
    if (!partner && actorUser?.email) {
      partner = this.state.users.find(
        (u) => u.email.toLowerCase() === actorUser.email.toLowerCase() && this.isPartnerLikeRole(u.role),
      );
    }
    if (!partner) {
      return { assignedPartner: undefined, reseller: undefined, effectiveCommissionRatePct: 15 };
    }

    if (partner.role === 'partner_group') {
      return {
        assignedPartner: partner,
        reseller: undefined,
        effectiveCommissionRatePct: partner.commissionRatePct ?? 15,
      };
    }

    let parentLeader: StoredUser | undefined;
    if (partner.parentPartnerId) {
      parentLeader = this.state.users.find(
        (u) =>
          u.id === partner.parentPartnerId &&
          (u.role === 'partner_group' || (u.role === 'partner' && u.isGroupLeader)),
      );
    }
    if (!parentLeader && partner.parentPartnerCode) {
      const pCode = partner.parentPartnerCode.trim().toUpperCase();
      parentLeader = this.state.users.find(
        (u) =>
          (u.role === 'partner_group' || (u.role === 'partner' && u.isGroupLeader)) &&
          u.partnerCode?.toUpperCase() === pCode,
      );
    }

    if (parentLeader && parentLeader.id !== partner.id) {
      const basePct = parentLeader.commissionRatePct ?? 15;
      const extraCashback = parentLeader.resellerCashbackPct ?? 0;
      return {
        assignedPartner: parentLeader,
        reseller: partner,
        effectiveCommissionRatePct: basePct + extraCashback,
      };
    }

    return {
      assignedPartner: partner,
      reseller: undefined,
      effectiveCommissionRatePct: partner.commissionRatePct ?? 15,
    };
  }

  private findPartnerGroupOwner(
    partner: StoredUser,
    excludeGroupId?: string,
    excludeGroupCodeUpper?: string,
  ): StoredUser | undefined {
    const rawParentId = partner.parentPartnerId?.trim();
    const rawParentCode = partner.parentPartnerCode?.trim().toUpperCase();
    if (!rawParentId && !rawParentCode) return undefined;
    return this.state.users.find((u) => {
      if (u.id === partner.id) return false;
      if (excludeGroupId && u.id === excludeGroupId) return false;
      const isGroupOwner = u.role === 'partner_group' || (u.role === 'partner' && u.isGroupLeader);
      if (!isGroupOwner) return false;
      if (excludeGroupCodeUpper && u.partnerCode?.trim().toUpperCase() === excludeGroupCodeUpper) {
        return false;
      }
      return Boolean(
        (rawParentId && u.id === rawParentId) ||
          (rawParentCode && u.partnerCode?.trim().toUpperCase() === rawParentCode),
      );
    });
  }

  private assertSubResellersEligible(
    subResellerIds: string[],
    targetGroupId?: string,
    previousPartnerCode?: string,
  ): void {
    const prevCodeUpper = previousPartnerCode?.trim().toUpperCase();
    for (const rawId of subResellerIds) {
      const rid = rawId.trim();
      if (!rid || (targetGroupId && rid === targetGroupId)) continue;
      const reseller = this.state.users.find((u) => u.id === rid && u.role === 'partner');
      if (!reseller) continue;
      const existingGroup = this.findPartnerGroupOwner(reseller, targetGroupId, prevCodeUpper);
      if (existingGroup) {
        throw new Error(
          `Partner Reseller ${reseller.name} (${reseller.userCode}) sudah tergabung di Partner Grup ${existingGroup.name} dan tidak diperbolehkan bergabung ke 2 atau lebih grup.`,
        );
      }
    }
  }

  private syncSubResellerMemberships(
    groupUser: StoredUser,
    subResellerIds: string[],
    previousPartnerCode?: string,
  ): void {
    const selectedSet = new Set(subResellerIds.map((id) => id.trim()).filter(Boolean));
    selectedSet.delete(groupUser.id);
    const oldCodeUpper = previousPartnerCode?.trim().toUpperCase();
    const newCodeUpper = groupUser.partnerCode?.trim().toUpperCase();

    for (const u of this.state.users) {
      if (u.id === groupUser.id || u.role !== 'partner') continue;
      const wasLinked =
        u.parentPartnerId === groupUser.id ||
        (oldCodeUpper && u.parentPartnerCode?.toUpperCase() === oldCodeUpper) ||
        (newCodeUpper && u.parentPartnerCode?.toUpperCase() === newCodeUpper);

      if (selectedSet.has(u.id)) {
        const conflictGroup = this.findPartnerGroupOwner(u, groupUser.id, oldCodeUpper);
        if (!conflictGroup) {
          u.parentPartnerId = groupUser.id;
          u.parentPartnerCode = groupUser.partnerCode;
        }
      } else if (wasLinked) {
        u.parentPartnerId = undefined;
        u.parentPartnerCode = undefined;
      }
    }
  }

  private buildSalesRecordsFromOrder(
    order: OrderRecord,
    opts: {
      matchingClient?: StoredUser;
      createdBy: string;
      existingSo?: SalesOrder;
      existingSoNumbers?: Set<string>;
    },
  ): { salesOrder: SalesOrder; salesInvoice: SalesInvoice; createdSo: boolean } {
    const createdAtIso = order.createdAt || new Date().toISOString();
    const parsedCreated = new Date(createdAtIso);
    const safeDate = Number.isNaN(parsedCreated.getTime()) ? new Date() : parsedCreated;
    const invoiceDate = `${safeDate.getUTCFullYear()}-${String(safeDate.getUTCMonth() + 1).padStart(2, '0')}-${String(safeDate.getUTCDate()).padStart(2, '0')}`;
    const dueObj = new Date(safeDate.getTime() + 7 * 24 * 60 * 60 * 1000);
    const dueDate = `${dueObj.getUTCFullYear()}-${String(dueObj.getUTCMonth() + 1).padStart(2, '0')}-${String(dueObj.getUTCDate()).padStart(2, '0')}`;

    const salesItems: SalesOrderItem[] =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            businessLineKey: it.businessLineKey,
            businessLineName: it.businessLineName,
            qty: Math.max(1, it.qty || 1),
            unitPrice: it.unitPrice,
            subtotal: it.subtotal,
          }))
        : [
            {
              productId: order.productId,
              productName: order.productName,
              businessLineKey: order.businessLineKey,
              businessLineName: order.businessLineName,
              qty: Math.max(1, order.quantity || 1),
              unitPrice:
                order.unitPrice > 0
                  ? order.unitPrice
                  : order.totalAmount + (order.discountAmount || 0),
              subtotal:
                order.unitPrice > 0
                  ? order.unitPrice * Math.max(1, order.quantity || 1)
                  : order.totalAmount + (order.discountAmount || 0),
            },
          ];

    const itemsSubtotal = salesItems.reduce((sum, it) => sum + it.subtotal, 0);
    const discountAmount = Math.max(0, order.discountAmount || 0);
    const subtotalAmount =
      itemsSubtotal > 0 ? itemsSubtotal : Math.max(order.totalAmount + discountAmount, order.totalAmount);
    const totalAmount = Math.max(0, order.totalAmount);
    const paymentStatus: PaymentStatus = order.paymentStatus || 'unpaid';
    const isPaid = paymentStatus === 'paid';
    const isVoid =
      paymentStatus === 'void' ||
      paymentStatus === 'refunded' ||
      order.orderStatus === 'dibatalkan';
    const paidAmount = isPaid ? totalAmount : 0;
    const remainingAmount = isPaid || isVoid ? 0 : totalAmount;
    const soStatus: SalesOrderStatus = isVoid ? 'cancelled' : isPaid ? 'completed' : 'invoiced';

    const noteParts: string[] = [];
    if (order.notes?.trim()) noteParts.push(order.notes.trim());
    if (order.voucherCode) {
      noteParts.push(`Voucher: ${order.voucherCode}`);
    }
    const notesText = noteParts.join(' · ');

    const clientUser =
      opts.matchingClient ??
      this.state.users.find(
        (u) =>
          (order.clientUserId && u.id === order.clientUserId) ||
          (order.clientEmail && u.email.toLowerCase() === order.clientEmail.toLowerCase()),
      );

    let salesOrder: SalesOrder;
    let createdSo = false;
    if (opts.existingSo) {
      salesOrder = opts.existingSo;
      salesOrder.linkedInvoiceNumber = order.invoiceNumber;
      salesOrder.status = soStatus;
      salesOrder.updatedAt = createdAtIso;
    } else {
      const soNumber = this.generateUniqueSoNumber(invoiceDate, opts.existingSoNumbers);
      salesOrder = {
        id: `so-${crypto.randomUUID().slice(0, 8)}`,
        soNumber,
        soDate: invoiceDate,
        businessLineKey: order.businessLineKey,
        businessLineName: order.businessLineName,
        customerCode: clientUser?.userCode,
        customerName: order.clientName,
        customerEmail: order.clientEmail,
        customerPhone: order.clientPhone,
        partnerCode: order.partnerCode,
        partnerId: order.partnerId,
        partnerName: order.partnerName,
        resellerId: order.resellerId,
        resellerCode: order.resellerCode,
        resellerName: order.resellerName,
        source: 'checkout',
        items: salesItems.map((it) => ({ ...it })),
        subtotalAmount,
        discountAmount,
        voucherCode: order.voucherCode,
        voucherDiscountAmount: order.voucherDiscountAmount,
        totalAmount,
        notes: notesText || `Order dari Checkout Katalog (${order.invoiceNumber})`,
        status: soStatus,
        linkedInvoiceNumber: order.invoiceNumber,
        createdBy: opts.createdBy,
        createdAt: createdAtIso,
        updatedAt: createdAtIso,
      };
      createdSo = true;
    }

    const salesInvoice: SalesInvoice = {
      id: `inv-${crypto.randomUUID().slice(0, 8)}`,
      invoiceNumber: order.invoiceNumber,
      invoiceDate,
      dueDate,
      soId: salesOrder.id,
      soNumber: salesOrder.soNumber,
      soDate: salesOrder.soDate,
      businessLineKey: order.businessLineKey,
      businessLineName: order.businessLineName,
      customerCode: salesOrder.customerCode || clientUser?.userCode,
      customerName: order.clientName,
      customerEmail: order.clientEmail,
      customerPhone: order.clientPhone,
      customerAddress: this.formatUserAddress(clientUser),
      partnerCode: order.partnerCode,
      partnerId: order.partnerId,
      partnerName: order.partnerName,
      resellerId: order.resellerId,
      resellerCode: order.resellerCode,
      resellerName: order.resellerName,
      source: salesOrder.source || 'checkout',
      items: salesItems.map((it) => ({ ...it })),
      subtotalAmount,
      discountAmount,
      totalAmount,
      notes: notesText,
      paymentStatus,
      paidAmount,
      remainingAmount,
      linkedOrderId: order.id,
      paidAt: isPaid ? order.paidAt || createdAtIso : undefined,
      createdBy: opts.createdBy,
      createdAt: createdAtIso,
      updatedAt: createdAtIso,
    };

    return { salesOrder, salesInvoice, createdSo };
  }

  private async ensureOrdersSyncedToSalesRecords(): Promise<void> {
    if (!Array.isArray(this.state.salesOrders)) this.state.salesOrders = [];
    if (!Array.isArray(this.state.salesInvoices)) this.state.salesInvoices = [];
    const orders = this.state.orders || [];
    if (orders.length === 0) return;

    const existingInvNumbers = new Set(
      this.state.salesInvoices
        .map((inv) => (inv.invoiceNumber || '').trim().toUpperCase())
        .filter(Boolean),
    );
    const existingLinkedOrderIds = new Set(
      this.state.salesInvoices.map((inv) => inv.linkedOrderId).filter(Boolean) as string[],
    );
    const existingSoNumbers = new Set(
      this.state.salesOrders
        .map((so) => (so.soNumber || '').trim().toUpperCase())
        .filter(Boolean),
    );
    const soByInvoiceNumber = new Map<string, SalesOrder>();
    for (const so of this.state.salesOrders) {
      if (so.linkedInvoiceNumber) {
        soByInvoiceNumber.set(so.linkedInvoiceNumber.trim().toUpperCase(), so);
      }
    }

    // Iterate oldest-to-newest so generated SO numbers stay chronological
    const chronological = [...orders].sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || ''),
    );
    let backfilledCount = 0;

    for (const ord of chronological) {
      const invKey = (ord.invoiceNumber || '').trim().toUpperCase();
      if (!invKey) continue;
      if (existingLinkedOrderIds.has(ord.id) || existingInvNumbers.has(invKey)) {
        continue;
      }

      const existingSo = soByInvoiceNumber.get(invKey);
      const { salesOrder, salesInvoice, createdSo } = this.buildSalesRecordsFromOrder(ord, {
        createdBy: 'Checkout Katalog',
        existingSo,
        existingSoNumbers,
      });

      if (createdSo) {
        this.state.salesOrders.unshift(salesOrder);
        soByInvoiceNumber.set(invKey, salesOrder);
      }
      this.state.salesInvoices.unshift(salesInvoice);
      existingInvNumbers.add(invKey);
      existingLinkedOrderIds.add(ord.id);
      backfilledCount += 1;
    }

    if (backfilledCount > 0) {
      // Keep newest records first
      this.state.salesOrders.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      this.state.salesInvoices.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      await this.persist();
      console.info(
        `[store] Sinkronisasi otomatis ${backfilledCount} pesanan checkout ke Sales Order & Invoice.`,
      );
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
          await this.ensureOrdersSyncedToSalesRecords();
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
            await this.ensureOrdersSyncedToSalesRecords();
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
          await this.ensureOrdersSyncedToSalesRecords();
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

    if (process.env.CLOUDFLARE_WORKER === 'true') {
      throw new Error(
        'Cloudflare Workers membutuhkan SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY untuk penyimpanan data.',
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
    await this.ensureOrdersSyncedToSalesRecords();
  }

  private saveLocal(): void {
    if (process.env.CLOUDFLARE_WORKER === 'true') return;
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

  public async findUserForPasswordReset(email: string): Promise<{
    id: string;
    name: string;
    email: string;
    phone: string;
  } | null> {
    await this.init();
    const cleanEmail = email.trim().toLowerCase();
    const user = this.state.users.find(
      (u) => u.email.toLowerCase() === cleanEmail && u.isActive,
    );
    if (!user) return null;
    const phoneDigits = (user.phone || '').replace(/\D/g, '');
    if (phoneDigits.length < 9) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
    };
  }

  public async resetUserPasswordById(userId: string, newPassword: string): Promise<boolean> {
    await this.init();
    const user = this.state.users.find((u) => u.id === userId && u.isActive);
    if (!user) return false;
    user.passwordHash = hashPassword(newPassword);
    await this.persist();
    return true;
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
    isGroupLeader?: boolean;
    parentPartnerCode?: string;
    parentPartnerId?: string;
    resellerCashbackPct?: number;
    subResellerIds?: string[];
  }): Promise<PublicUser> {
    await this.init();
    const cleanEmail = input.email.trim().toLowerCase();
    if (this.state.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw new Error('Email sudah digunakan oleh akun lain.');
    }

    const isPartner = this.isPartnerLikeRole(input.role);
    const isGroupRole = input.role === 'partner_group';
    let finalPartnerCode = input.partnerCode?.trim().toUpperCase();
    if (isPartner && !finalPartnerCode) {
      const prefix = isGroupRole ? 'GRUP' : 'PARTNER';
      finalPartnerCode = `${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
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

    let resolvedParentId: string | undefined;
    let resolvedParentCode: string | undefined;
    if (input.role === 'partner') {
      const rawParentId = input.parentPartnerId?.trim();
      const rawParentCode = input.parentPartnerCode?.trim().toUpperCase();
      const parentUser = rawParentId
        ? this.state.users.find((u) => u.id === rawParentId && this.isPartnerLikeRole(u.role))
        : rawParentCode
          ? this.state.users.find(
              (u) => this.isPartnerLikeRole(u.role) && u.partnerCode?.toUpperCase() === rawParentCode,
            )
          : undefined;
      if (parentUser) {
        resolvedParentId = parentUser.id;
        resolvedParentCode = parentUser.partnerCode;
      } else if (rawParentCode) {
        resolvedParentCode = rawParentCode;
      }
    }

    if (isGroupRole && Array.isArray(input.subResellerIds)) {
      this.assertSubResellersEligible(input.subResellerIds);
    }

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
      partnerCode: isPartner ? finalPartnerCode : undefined,
      commissionRatePct: isPartner
        ? Math.max(0, Math.min(50, input.commissionRatePct ?? 15))
        : undefined,
      isGroupLeader: isGroupRole || (input.role === 'partner' && Boolean(input.isGroupLeader)),
      parentPartnerCode: resolvedParentCode,
      parentPartnerId: resolvedParentId,
      resellerCashbackPct: isGroupRole
        ? Math.max(0, Math.min(50, input.resellerCashbackPct ?? 0))
        : 0,
      passwordHash: hashPassword(input.password),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    this.state.users.unshift(created);
    if (isGroupRole && Array.isArray(input.subResellerIds)) {
      this.syncSubResellerMemberships(created, input.subResellerIds);
    }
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
      isGroupLeader?: boolean;
      parentPartnerCode?: string;
      parentPartnerId?: string;
      resellerCashbackPct?: number;
      subResellerIds?: string[];
      newPassword?: string;
    },
  ): Promise<PublicUser> {
    await this.init();
    const user = this.state.users.find((u) => u.id === id);
    if (!user) throw new Error('Pengguna tidak ditemukan.');
    const previousRole = user.role;
    const previousPartnerCode = user.partnerCode;
    const targetRole = patch.role ?? user.role;

    if (targetRole === 'partner_group' && Array.isArray(patch.subResellerIds)) {
      this.assertSubResellersEligible(patch.subResellerIds, user.id, previousPartnerCode);
    }
    if (
      targetRole === 'partner' &&
      (patch.parentPartnerId !== undefined || patch.parentPartnerCode !== undefined)
    ) {
      const rawParentId = patch.parentPartnerId?.trim();
      const rawParentCode = patch.parentPartnerCode?.trim().toUpperCase();
      if (rawParentId || rawParentCode) {
        const existingGroup = this.findPartnerGroupOwner(user);
        if (existingGroup) {
          const requestedParent = rawParentId
            ? this.state.users.find(
                (u) => u.id === rawParentId && u.id !== user.id && this.isPartnerLikeRole(u.role),
              )
            : rawParentCode
              ? this.state.users.find(
                  (u) =>
                    u.id !== user.id &&
                    this.isPartnerLikeRole(u.role) &&
                    u.partnerCode?.toUpperCase() === rawParentCode,
                )
              : undefined;
          const isDifferentGroup = requestedParent
            ? requestedParent.id !== existingGroup.id
            : Boolean(
                rawParentCode &&
                  rawParentCode !== existingGroup.partnerCode?.trim().toUpperCase(),
              );
          if (isDifferentGroup) {
            throw new Error(
              `Partner Reseller ${user.name} (${user.userCode}) sudah tergabung di Partner Grup ${existingGroup.name}. Lepaskan dari grup tersebut terlebih dahulu sebelum bergabung ke grup lain.`,
            );
          }
        }
      }
    }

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
      const nextCode = patch.partnerCode.trim().toUpperCase();
      if (
        this.state.users.some((u) => u.id !== id && u.partnerCode?.toUpperCase() === nextCode)
      ) {
        throw new Error('Kode Partner sudah digunakan oleh akun lain.');
      }
      user.partnerCode = nextCode;
    } else if (this.isPartnerLikeRole(user.role) && !user.partnerCode) {
      const prefix = user.role === 'partner_group' ? 'GRUP' : 'PARTNER';
      user.partnerCode = `${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    }

    if (user.role === 'partner_group') {
      user.isGroupLeader = true;
      user.parentPartnerCode = undefined;
      user.parentPartnerId = undefined;
      if (patch.resellerCashbackPct !== undefined) {
        user.resellerCashbackPct = Math.max(0, Math.min(50, patch.resellerCashbackPct));
      }
      if (Array.isArray(patch.subResellerIds)) {
        this.syncSubResellerMemberships(user, patch.subResellerIds, previousPartnerCode);
      } else if (previousPartnerCode && user.partnerCode && previousPartnerCode !== user.partnerCode) {
        for (const member of this.state.users) {
          if (member.parentPartnerId === user.id) {
            member.parentPartnerCode = user.partnerCode;
          }
        }
      }
    } else if (user.role === 'partner') {
      user.isGroupLeader = false;
      user.resellerCashbackPct = 0;
      if (previousRole === 'partner_group') {
        this.syncSubResellerMemberships(user, [], previousPartnerCode);
      }
      if (patch.parentPartnerId !== undefined || patch.parentPartnerCode !== undefined) {
        const rawParentId = patch.parentPartnerId?.trim();
        const rawParentCode = patch.parentPartnerCode?.trim().toUpperCase();
        if (!rawParentId && !rawParentCode) {
          user.parentPartnerId = undefined;
          user.parentPartnerCode = undefined;
        } else {
          const parentUser = rawParentId
            ? this.state.users.find(
                (u) => u.id === rawParentId && u.id !== user.id && this.isPartnerLikeRole(u.role),
              )
            : rawParentCode
              ? this.state.users.find(
                  (u) =>
                    u.id !== user.id &&
                    this.isPartnerLikeRole(u.role) &&
                    u.partnerCode?.toUpperCase() === rawParentCode,
                )
              : undefined;
          user.parentPartnerId = parentUser?.id || rawParentId || undefined;
          user.parentPartnerCode = parentUser?.partnerCode || rawParentCode || undefined;
        }
      }
    } else {
      user.isGroupLeader = false;
      user.parentPartnerCode = undefined;
      user.parentPartnerId = undefined;
      user.resellerCashbackPct = 0;
      if (previousRole === 'partner_group') {
        this.syncSubResellerMemberships(user, [], previousPartnerCode);
      }
    }

    if (patch.newPassword && patch.newPassword.trim().length >= 6) {
      user.passwordHash = hashPassword(patch.newPassword.trim());
    }
    await this.persist();
    return this.toPublicUser(user);
  }

  public async importUsersBatch(input: {
    rows: Array<{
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
    actorUserId?: string;
  }): Promise<{
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    errors: Array<{ rowNumber: number; email: string; reason: string }>;
  }> {
    await this.init();
    const mode = input.mode === 'create_only' ? 'create_only' : 'upsert';
    const validLineKeys = new Set(this.state.businessLines.map((b) => b.key));
    const cleanDefaultPassword =
      typeof input.defaultPassword === 'string' && input.defaultPassword.trim().length >= 6
        ? input.defaultPassword.trim()
        : undefined;

    const parseRole = (raw?: string): UserRole | null => {
      const val = (raw || '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
      if (!val) return null;
      if (val === 'super_admin' || val === 'superadmin') return 'super_admin';
      if (val === 'admin' || val === 'admin_operasional' || val === 'administrator') return 'admin';
      if (val === 'partner_group' || val === 'partner_grup' || val === 'grup_partner') return 'partner_group';
      if (val === 'partner' || val === 'partner_reseller' || val === 'reseller') return 'partner';
      if (val === 'client' || val === 'klien' || val === 'pelanggan' || val === 'customer') return 'client';
      return null;
    };

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors: Array<{ rowNumber: number; email: string; reason: string }> = [];
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < input.rows.length; idx += 1) {
      const row = input.rows[idx];
      const rowNumber = idx + 1;
      const cleanEmail = (row.email || '').trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        errors.push({
          rowNumber,
          email: row.email || '-',
          reason: 'Email kosong atau format tidak valid.',
        });
        continue;
      }

      const rawRoleStr = (row.role || '').trim();
      const normalizedRole = rawRoleStr ? parseRole(rawRoleStr) : undefined;
      if (rawRoleStr && !normalizedRole) {
        errors.push({
          rowNumber,
          email: cleanEmail,
          reason: `Role "${rawRoleStr}" tidak valid (gunakan super_admin, admin, partner_group, partner, atau client).`,
        });
        continue;
      }

      const existing = this.state.users.find((u) => u.email.toLowerCase() === cleanEmail);
      const cleanPartnerCode = row.partnerCode?.trim().toUpperCase();

      if (existing) {
        if (mode === 'create_only') {
          skippedCount += 1;
          continue;
        }

        if (
          input.actorUserId &&
          existing.id === input.actorUserId &&
          ((normalizedRole && normalizedRole !== 'super_admin') || row.isActive === false)
        ) {
          errors.push({
            rowNumber,
            email: cleanEmail,
            reason: 'Tidak dapat menurunkan role atau menonaktifkan akun Super Admin yang sedang aktif digunakan.',
          });
          continue;
        }

        if (
          cleanPartnerCode &&
          this.state.users.some(
            (u) => u.id !== existing.id && u.partnerCode?.toUpperCase() === cleanPartnerCode,
          )
        ) {
          errors.push({
            rowNumber,
            email: cleanEmail,
            reason: `Kode Partner "${cleanPartnerCode}" sudah digunakan akun lain.`,
          });
          continue;
        }

        if (row.name?.trim()) existing.name = row.name.trim();
        if (row.phone?.trim()) existing.phone = row.phone.trim();
        if (normalizedRole) existing.role = normalizedRole;
        if (typeof row.isActive === 'boolean') existing.isActive = row.isActive;
        if (row.birthPlace !== undefined && row.birthPlace.trim()) {
          existing.birthPlace = row.birthPlace.trim();
        }
        if (row.birthDate !== undefined && row.birthDate.trim()) {
          existing.birthDate = row.birthDate.trim();
        }
        if (row.address) {
          existing.address = this.sanitizeAddress({
            ...(existing.address || {}),
            ...row.address,
          });
        }
        if (Array.isArray(row.marketBusinessLineKeys)) {
          existing.marketBusinessLineKeys = Array.from(
            new Set(
              row.marketBusinessLineKeys
                .map((k) => k.trim() as BusinessLineKey)
                .filter((k) => validLineKeys.has(k)),
            ),
          );
        }
        if (row.discountSetting) {
          existing.discountSetting = this.sanitizeDiscountRule(row.discountSetting);
        }
        if (row.marketDiscounts) {
          existing.marketDiscounts = this.sanitizeMarketDiscounts(row.marketDiscounts);
        }
        if (this.isPartnerLikeRole(existing.role)) {
          if (cleanPartnerCode) {
            existing.partnerCode = cleanPartnerCode;
          } else if (!existing.partnerCode) {
            const prefix = existing.role === 'partner_group' ? 'GRUP' : 'PARTNER';
            existing.partnerCode = `${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          }
          if (typeof row.commissionRatePct === 'number' && Number.isFinite(row.commissionRatePct)) {
            existing.commissionRatePct = Math.max(0, Math.min(50, row.commissionRatePct));
          } else if (existing.commissionRatePct === undefined) {
            existing.commissionRatePct = 15;
          }
          if (existing.role === 'partner_group') {
            existing.isGroupLeader = true;
          }
        }
        if (row.password && row.password.trim().length >= 6) {
          existing.passwordHash = hashPassword(row.password.trim());
        }
        updatedCount += 1;
      } else {
        const cleanName = (row.name || '').trim();
        if (!cleanName) {
          errors.push({
            rowNumber,
            email: cleanEmail,
            reason: 'Nama lengkap wajib diisi untuk pengguna baru.',
          });
          continue;
        }

        const targetRole: UserRole = normalizedRole ?? 'client';
        const isPartnerTarget = this.isPartnerLikeRole(targetRole);
        let finalPartnerCode = isPartnerTarget ? cleanPartnerCode : undefined;
        if (isPartnerTarget && !finalPartnerCode) {
          const prefix = targetRole === 'partner_group' ? 'GRUP' : 'PARTNER';
          do {
            finalPartnerCode = `${prefix}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          } while (this.state.users.some((u) => u.partnerCode?.toUpperCase() === finalPartnerCode));
        } else if (
          finalPartnerCode &&
          this.state.users.some((u) => u.partnerCode?.toUpperCase() === finalPartnerCode)
        ) {
          errors.push({
            rowNumber,
            email: cleanEmail,
            reason: `Kode Partner "${finalPartnerCode}" sudah digunakan akun lain.`,
          });
          continue;
        }

        const cleanMarkets = Array.isArray(row.marketBusinessLineKeys)
          ? Array.from(
              new Set(
                row.marketBusinessLineKeys
                  .map((k) => k.trim() as BusinessLineKey)
                  .filter((k) => validLineKeys.has(k)),
              ),
            )
          : [];

        const rowPass =
          row.password && row.password.trim().length >= 6
            ? row.password.trim()
            : cleanDefaultPassword || crypto.randomBytes(12).toString('hex');

        const created: StoredUser = {
          id: `usr-${crypto.randomUUID().slice(0, 8)}`,
          userCode: this.generateNextUserCode(),
          name: cleanName,
          email: cleanEmail,
          phone: row.phone?.trim() || '6281100000000',
          role: targetRole,
          birthPlace: row.birthPlace?.trim() || undefined,
          birthDate: row.birthDate?.trim() || undefined,
          address: this.sanitizeAddress(row.address),
          marketBusinessLineKeys: cleanMarkets,
          discountSetting: this.sanitizeDiscountRule(row.discountSetting),
          marketDiscounts: this.sanitizeMarketDiscounts(row.marketDiscounts),
          partnerCode: finalPartnerCode,
          commissionRatePct: isPartnerTarget
            ? Math.max(
                0,
                Math.min(
                  50,
                  typeof row.commissionRatePct === 'number' &&
                    Number.isFinite(row.commissionRatePct)
                    ? row.commissionRatePct
                    : 15,
                ),
              )
            : undefined,
          isGroupLeader: targetRole === 'partner_group',
          resellerCashbackPct: 0,
          passwordHash: hashPassword(rowPass),
          isActive: row.isActive ?? true,
          createdAt: nowIso,
        };
        this.state.users.unshift(created);
        createdCount += 1;
      }
    }

    if (createdCount > 0 || updatedCount > 0) {
      await this.persist();
    }

    return { createdCount, updatedCount, skippedCount, errors };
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

  public async getBusinessSettings(): Promise<BusinessSettings> {
    await this.init();
    const saved = this.state.businessSettings;
    return {
      businessName: saved?.businessName?.trim() || DEFAULT_BUSINESS_SETTINGS.businessName,
      tagline: saved?.tagline?.trim() ?? DEFAULT_BUSINESS_SETTINGS.tagline,
      logoUrl: saved?.logoUrl?.trim() || '',
      address: saved?.address?.trim() ?? DEFAULT_BUSINESS_SETTINGS.address,
      whatsapp: saved?.whatsapp?.trim() || DEFAULT_BUSINESS_SETTINGS.whatsapp,
      email: saved?.email?.trim() ?? DEFAULT_BUSINESS_SETTINGS.email,
      website: saved?.website?.trim() || '',
      operatingHours: saved?.operatingHours?.trim() ?? DEFAULT_BUSINESS_SETTINGS.operatingHours,
      taxId: saved?.taxId?.trim() || '',
      invoiceFooterNote:
        saved?.invoiceFooterNote?.trim() ?? DEFAULT_BUSINESS_SETTINGS.invoiceFooterNote,
      paymentNote: saved?.paymentNote?.trim() ?? DEFAULT_BUSINESS_SETTINGS.paymentNote,
      waNotifyOnInvoice:
        typeof saved?.waNotifyOnInvoice === 'boolean'
          ? saved.waNotifyOnInvoice
          : DEFAULT_BUSINESS_SETTINGS.waNotifyOnInvoice,
      waNotifyOnPaymentApproved:
        typeof saved?.waNotifyOnPaymentApproved === 'boolean'
          ? saved.waNotifyOnPaymentApproved
          : DEFAULT_BUSINESS_SETTINGS.waNotifyOnPaymentApproved,
      waNotifyOnWpPublish:
        typeof saved?.waNotifyOnWpPublish === 'boolean'
          ? saved.waNotifyOnWpPublish
          : DEFAULT_BUSINESS_SETTINGS.waNotifyOnWpPublish,
      waInvoiceTemplate:
        saved?.waInvoiceTemplate?.trim() || DEFAULT_BUSINESS_SETTINGS.waInvoiceTemplate,
      waPaymentApprovedTemplate:
        saved?.waPaymentApprovedTemplate?.trim() ||
        DEFAULT_BUSINESS_SETTINGS.waPaymentApprovedTemplate,
      updatedAt: saved?.updatedAt,
      updatedBy: saved?.updatedBy,
    };
  }

  public async getPublicBusinessSettings(): Promise<PublicBusinessSettings> {
    const s = await this.getBusinessSettings();
    return {
      businessName: s.businessName,
      tagline: s.tagline,
      logoUrl: s.logoUrl,
      address: s.address,
      whatsapp: s.whatsapp,
      email: s.email,
      website: s.website,
      operatingHours: s.operatingHours,
      taxId: s.taxId,
      invoiceFooterNote: s.invoiceFooterNote,
      paymentNote: s.paymentNote,
      updatedAt: s.updatedAt,
      updatedBy: s.updatedBy,
    };
  }

  public async updateBusinessSettings(
    input: Partial<BusinessSettings>,
    actorName: string,
  ): Promise<BusinessSettings> {
    await this.init();
    const current = await this.getBusinessSettings();
    const next: BusinessSettings = {
      businessName:
        input.businessName !== undefined
          ? input.businessName.trim() || DEFAULT_BUSINESS_SETTINGS.businessName
          : current.businessName,
      tagline: input.tagline !== undefined ? input.tagline.trim() : current.tagline,
      logoUrl: input.logoUrl !== undefined ? input.logoUrl.trim() : current.logoUrl,
      address: input.address !== undefined ? input.address.trim() : current.address,
      whatsapp: input.whatsapp !== undefined ? input.whatsapp.trim() : current.whatsapp,
      email: input.email !== undefined ? input.email.trim() : current.email,
      website: input.website !== undefined ? input.website.trim() : current.website,
      operatingHours:
        input.operatingHours !== undefined ? input.operatingHours.trim() : current.operatingHours,
      taxId: input.taxId !== undefined ? input.taxId.trim() : current.taxId,
      invoiceFooterNote:
        input.invoiceFooterNote !== undefined
          ? input.invoiceFooterNote.trim()
          : current.invoiceFooterNote,
      paymentNote: input.paymentNote !== undefined ? input.paymentNote.trim() : current.paymentNote,
      waNotifyOnInvoice:
        typeof input.waNotifyOnInvoice === 'boolean'
          ? input.waNotifyOnInvoice
          : current.waNotifyOnInvoice,
      waNotifyOnPaymentApproved:
        typeof input.waNotifyOnPaymentApproved === 'boolean'
          ? input.waNotifyOnPaymentApproved
          : current.waNotifyOnPaymentApproved,
      waNotifyOnWpPublish:
        typeof input.waNotifyOnWpPublish === 'boolean'
          ? input.waNotifyOnWpPublish
          : current.waNotifyOnWpPublish,
      waInvoiceTemplate:
        input.waInvoiceTemplate !== undefined
          ? input.waInvoiceTemplate.trim() || DEFAULT_BUSINESS_SETTINGS.waInvoiceTemplate
          : current.waInvoiceTemplate,
      waPaymentApprovedTemplate:
        input.waPaymentApprovedTemplate !== undefined
          ? input.waPaymentApprovedTemplate.trim() ||
            DEFAULT_BUSINESS_SETTINGS.waPaymentApprovedTemplate
          : current.waPaymentApprovedTemplate,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
    };
    this.state.businessSettings = next;
    await this.persist();
    return next;
  }

  public async getCatalog(): Promise<{
    businessLines: BusinessLine[];
    products: Product[];
    partnerCodes: Array<{ code: string; name: string }>;
    paymentMethods: CashBankAccount[];
    homepageMedia: HomepageMediaSettings;
    businessSettings: PublicBusinessSettings;
  }> {
    await this.init();
    return {
      businessLines: this.state.businessLines,
      products: this.state.products.filter((p) => p.isActive),
      partnerCodes: this.state.users
        .filter((u) => this.isPartnerLikeRole(u.role) && u.isActive && u.partnerCode)
        .map((u) => ({ code: u.partnerCode!, name: u.name })),
      paymentMethods: (this.state.cashBankAccounts || []).filter(
        (acc) => acc.isActive && acc.showInCatalog,
      ),
      homepageMedia: await this.getHomepageMedia(),
      businessSettings: await this.getPublicBusinessSettings(),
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
    sku?: string;
    trackStock?: boolean;
    stock?: number;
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
    const trackStock = Boolean(input.trackStock);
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
      sku: input.sku?.trim().toUpperCase() || undefined,
      trackStock,
      stock: trackStock ? Math.max(0, Math.round(Number(input.stock ?? 0))) : undefined,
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
    if (patch.sku !== undefined) {
      product.sku = patch.sku.trim().toUpperCase() || undefined;
    }
    if (patch.trackStock !== undefined) {
      product.trackStock = Boolean(patch.trackStock);
    }
    if (patch.stock !== undefined) {
      product.stock = product.trackStock
        ? Math.max(0, Math.round(Number(patch.stock || 0)))
        : undefined;
    } else if (patch.trackStock === true && typeof product.stock !== 'number') {
      product.stock = 0;
    } else if (patch.trackStock === false) {
      product.stock = undefined;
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

  public async hasRegisteredUserEmail(email: string): Promise<boolean> {
    await this.init();
    const clean = email.trim().toLowerCase();
    if (!clean) return false;
    return this.state.users.some(
      (u) => u.email.toLowerCase() === clean && Boolean(u.passwordHash),
    );
  }

  public async createOrder(input: {
    productId?: string;
    quantity?: number;
    items?: Array<{ productId: string; quantity: number }>;
    clientName: string;
    clientEmail: string;
    clientPhone: string;
    notes: string;
    partnerCode?: string;
    voucherCode?: string;
    paymentMethodId?: string;
    actorUser?: PublicUser;
  }): Promise<OrderRecord> {
    await this.init();

    const rawItems =
      Array.isArray(input.items) && input.items.length > 0
        ? input.items
        : input.productId
          ? [{ productId: input.productId, quantity: input.quantity ?? 1 }]
          : [];
    if (rawItems.length === 0) {
      throw new Error('Pilih minimal satu produk untuk dipesan.');
    }

    // Merge duplicate productIds cleanly
    const mergedMap = new Map<string, number>();
    for (const raw of rawItems) {
      const pid = String(raw.productId || '').trim();
      if (!pid) continue;
      const qty = Math.max(1, Math.min(100, Math.round(Number(raw.quantity) || 1)));
      mergedMap.set(pid, Math.min(100, (mergedMap.get(pid) ?? 0) + qty));
    }
    if (mergedMap.size === 0) {
      throw new Error('Produk yang dipilih tidak valid.');
    }

    const resolvedItems: Array<{
      product: Product;
      bl: BusinessLine;
      qty: number;
      subtotal: number;
      cost: number;
    }> = [];

    for (const [pid, qty] of mergedMap.entries()) {
      const product = this.state.products.find((p) => p.id === pid && p.isActive);
      if (!product) throw new Error('Salah satu produk yang dipilih tidak tersedia.');
      const bl = this.state.businessLines.find((b) => b.id === product.businessLineId);
      if (!bl) throw new Error(`Lini bisnis untuk "${product.name}" tidak ditemukan.`);
      if (product.trackStock) {
        const available = Math.max(0, product.stock ?? 0);
        if (available < qty) {
          throw new Error(`Stok produk "${product.name}" tidak mencukupi (tersisa ${available}).`);
        }
      }
      resolvedItems.push({
        product,
        bl,
        qty,
        subtotal: product.price * qty,
        cost: product.baseCost * qty,
      });
    }

    // Validate voucher BEFORE mutating product stock or counters
    let appliedVoucher: VoucherRecord | undefined;
    let discountAmount = 0;
    const cleanVoucherCode = input.voucherCode ? normalizeVoucherCode(input.voucherCode) : '';
    if (cleanVoucherCode) {
      const candidate = (this.state.vouchers || []).find(
        (v) => v.code.toUpperCase() === cleanVoucherCode,
      );
      const evalResult = evaluateVoucherDiscount(
        candidate,
        resolvedItems.map((it) => ({
          businessLineKey: it.bl.key,
          subtotal: it.subtotal,
        })),
      );
      if (!evalResult.valid) {
        throw new Error(evalResult.error);
      }
      appliedVoucher = evalResult.voucher;
      discountAmount = evalResult.discountAmount;
    }

    for (const entry of resolvedItems) {
      if (entry.product.trackStock) {
        entry.product.stock = Math.max(0, (entry.product.stock ?? 0) - entry.qty);
      }
    }

    let initialPartner: StoredUser | undefined = this.findActivePartnerLikeByEmail(
      input.clientEmail,
    );
    const cleanCode = input.partnerCode?.trim().toUpperCase();
    if (!initialPartner && cleanCode) {
      initialPartner = this.state.users.find(
        (u) =>
          this.isPartnerLikeRole(u.role) &&
          u.isActive &&
          u.partnerCode?.toUpperCase() === cleanCode,
      );
    } else if (!initialPartner && this.isPartnerLikeRole(input.actorUser?.role)) {
      initialPartner = this.state.users.find((u) => u.id === input.actorUser!.id);
    }

    const { assignedPartner: partner, reseller, effectiveCommissionRatePct } =
      this.resolvePartnerGroupAndReseller(initialPartner, input.actorUser);

    const grossSubtotal = resolvedItems.reduce((sum, it) => sum + it.subtotal, 0);
    const totalAmount = Math.max(0, grossSubtotal - discountAmount);
    const estimatedCost = resolvedItems.reduce((sum, it) => sum + it.cost, 0);
    const totalQty = resolvedItems.reduce((sum, it) => sum + it.qty, 0);
    const rawCommission = partner
      ? resolvedItems.reduce((sum, it) => {
          const pct = effectiveCommissionRatePct ?? it.product.partnerCommissionPct;
          return sum + Math.round((it.subtotal * pct) / 100);
        }, 0)
      : 0;
    const commissionAmount =
      rawCommission > 0 && grossSubtotal > 0
        ? Math.round((rawCommission * totalAmount) / grossSubtotal)
        : 0;

    const now = new Date();
    if (appliedVoucher) {
      appliedVoucher.usedCount = Math.max(0, appliedVoucher.usedCount || 0) + 1;
      appliedVoucher.updatedAt = now.toISOString();
    }

    const first = resolvedItems[0];
    const invoiceNumber = this.generateUniqueSalesInvoiceNumber(now);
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

    const orderItems: OrderLineItem[] = resolvedItems.map((it) => ({
      productId: it.product.id,
      productName: it.product.name,
      businessLineId: it.bl.id,
      businessLineKey: it.bl.key,
      businessLineName: it.bl.name,
      qty: it.qty,
      unitPrice: it.product.price,
      subtotal: it.subtotal,
      baseCost: it.product.baseCost,
    }));

    const productSummaryName =
      orderItems.length > 1
        ? `${first.product.name} (+${orderItems.length - 1} item lainnya)`
        : first.product.name;

    const order: OrderRecord = {
      id: `ord-${crypto.randomUUID().slice(0, 8)}`,
      invoiceNumber,
      businessLineId: first.bl.id,
      businessLineKey: first.bl.key,
      businessLineName: first.bl.name,
      productId: first.product.id,
      productName: productSummaryName,
      items: orderItems,
      clientName: input.clientName.trim(),
      clientEmail: input.clientEmail.trim().toLowerCase(),
      clientPhone: input.clientPhone.trim(),
      clientUserId:
        input.actorUser?.role === 'client' ? input.actorUser.id : matchingClient?.id,
      partnerCode: partner?.partnerCode,
      partnerId: partner?.id,
      partnerName: partner?.name,
      resellerId: reseller?.id,
      resellerCode: reseller?.partnerCode,
      resellerName: reseller?.name,
      quantity: totalQty,
      unitPrice: orderItems.length === 1 ? first.product.price : grossSubtotal,
      discountAmount,
      voucherCode: appliedVoucher?.code,
      voucherDiscountAmount: appliedVoucher ? discountAmount : undefined,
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

    const existingSoNumbers = new Set(
      (this.state.salesOrders || [])
        .map((so) => (so.soNumber || '').trim().toUpperCase())
        .filter(Boolean),
    );
    const { salesOrder, salesInvoice } = this.buildSalesRecordsFromOrder(order, {
      matchingClient,
      createdBy: input.actorUser?.name || 'Checkout Katalog',
      existingSoNumbers,
    });

    this.state.orders.unshift(order);
    this.state.salesOrders.unshift(salesOrder);
    this.state.salesInvoices.unshift(salesInvoice);
    await this.persist();
    return order;
  }

  public async findInvoicePublic(invoiceNumber: string): Promise<OrderRecord | null> {
    await this.init();
    const cleanInv = invoiceNumber.trim().toUpperCase();
    return this.state.orders.find((o) => o.invoiceNumber.toUpperCase() === cleanInv) ?? null;
  }

  public async findSalesInvoicePublic(invoiceNumber: string): Promise<SalesInvoice | null> {
    await this.init();
    const cleanInv = invoiceNumber.trim().toUpperCase();
    return (
      (this.state.salesInvoices || []).find(
        (inv) => inv.invoiceNumber.toUpperCase() === cleanInv,
      ) ?? null
    );
  }

  public async listOrdersForUser(user: PublicUser): Promise<OrderRecord[]> {
    await this.init();
    if (user.role === 'super_admin' || user.role === 'admin') {
      return this.state.orders;
    }
    if (this.isPartnerLikeRole(user.role)) {
      return this.state.orders.filter(
        (o) =>
          o.partnerId === user.id ||
          o.resellerId === user.id ||
          (user.partnerCode &&
            (o.partnerCode?.toUpperCase() === user.partnerCode.toUpperCase() ||
              o.resellerCode?.toUpperCase() === user.partnerCode.toUpperCase())),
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
    if (order.paymentStatus === 'void' || order.orderStatus === 'dibatalkan') {
      throw new Error('Order / Invoice sudah dibatalkan (Void).');
    }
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
    if (order.paymentStatus === 'void' || order.orderStatus === 'dibatalkan') {
      throw new Error('Order / Invoice sudah dibatalkan (Void).');
    }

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
        const invItems =
          linkedSalesInvoice?.items && linkedSalesInvoice.items.length > 0
            ? linkedSalesInvoice.items
            : order.items ?? [];
        const uniqueLines = new Set(invItems.map((it) => it.businessLineKey));
        if (invItems.length > 0 && uniqueLines.size > 1) {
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
            resellerId: order.resellerId,
            resellerCode: order.resellerCode,
            resellerName: order.resellerName,
            orderId: order.id,
            invoiceNumber: order.invoiceNumber,
            businessLineName: order.businessLineName,
            productName: order.productName,
            orderTotal: order.totalAmount,
            commissionPct: pct,
            commissionAmount: order.commissionAmount,
            status: 'approved',
            savingMode: 'saved',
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

  private isVehicleExpenseCategory(categoryKey: string): boolean {
    const cleanKey = (categoryKey || '').trim().toLowerCase();
    const matched = (this.state.expenseCategories || []).find(
      (c) => c.key.toLowerCase() === cleanKey,
    );
    if (matched) {
      return Boolean(matched.requiresVehicleDetails) || matched.key === 'kendaraan';
    }
    return cleanKey === 'kendaraan';
  }

  public async listExpenseCategories(): Promise<ExpenseCategoryRecord[]> {
    await this.init();
    if (!Array.isArray(this.state.expenseCategories) || this.state.expenseCategories.length === 0) {
      this.state.expenseCategories = DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c }));
      this.state.expenseCategoryCounter = DEFAULT_EXPENSE_CATEGORIES.length + 1;
      await this.persist();
    }
    return this.state.expenseCategories;
  }

  public async createExpenseCategory(input: {
    name: string;
    key?: string;
    description?: string;
    requiresVehicleDetails?: boolean;
    isActive?: boolean;
  }): Promise<ExpenseCategoryRecord> {
    await this.init();
    if (!Array.isArray(this.state.expenseCategories)) {
      this.state.expenseCategories = [];
    }
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('Nama Jenis Pengeluaran wajib diisi.');

    const cleanKey = slugifyExpenseKey(input.key?.trim() || cleanName);
    if (!cleanKey) throw new Error('Key Jenis Pengeluaran tidak valid.');

    if (
      this.state.expenseCategories.some(
        (c) =>
          c.name.trim().toLowerCase() === cleanName.toLowerCase() ||
          c.key.trim().toLowerCase() === cleanKey,
      )
    ) {
      throw new Error(`Jenis Pengeluaran "${cleanName}" atau key "${cleanKey}" sudah ada.`);
    }

    let counter =
      typeof this.state.expenseCategoryCounter === 'number' &&
      this.state.expenseCategoryCounter >= 1
        ? this.state.expenseCategoryCounter
        : this.state.expenseCategories.length + 1;
    let cleanCode = `JNS${String(counter).padStart(3, '0')}`;
    while (this.state.expenseCategories.some((c) => c.code.toUpperCase() === cleanCode)) {
      counter += 1;
      cleanCode = `JNS${String(counter).padStart(3, '0')}`;
    }
    this.state.expenseCategoryCounter = counter + 1;

    const now = new Date().toISOString();
    const created: ExpenseCategoryRecord = {
      id: `expcat-${crypto.randomUUID().slice(0, 8)}`,
      code: cleanCode,
      key: cleanKey,
      name: cleanName,
      description: input.description?.trim() || '',
      requiresVehicleDetails: Boolean(input.requiresVehicleDetails),
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };

    this.state.expenseCategories.push(created);
    await this.persist();
    return created;
  }

  public async updateExpenseCategory(
    id: string,
    patch: {
      name?: string;
      description?: string;
      requiresVehicleDetails?: boolean;
      isActive?: boolean;
    },
  ): Promise<ExpenseCategoryRecord> {
    await this.init();
    const list = await this.listExpenseCategories();
    const cat = list.find((c) => c.id === id);
    if (!cat) throw new Error('Jenis Pengeluaran tidak ditemukan.');

    if (patch.name !== undefined) {
      const cleanName = patch.name.trim();
      if (!cleanName) throw new Error('Nama Jenis Pengeluaran wajib diisi.');
      const dup = list.some(
        (c) => c.id !== id && c.name.trim().toLowerCase() === cleanName.toLowerCase(),
      );
      if (dup) throw new Error(`Jenis Pengeluaran "${cleanName}" sudah ada.`);
      cat.name = cleanName;

      // Cascade updated categoryName to linked activities
      for (const act of this.state.expenseActivities || []) {
        if (act.categoryKey === cat.key) {
          act.categoryName = cleanName;
        }
      }
    }

    if (patch.description !== undefined) {
      cat.description = patch.description.trim();
    }

    if (typeof patch.requiresVehicleDetails === 'boolean') {
      cat.requiresVehicleDetails = patch.requiresVehicleDetails;
    }

    if (typeof patch.isActive === 'boolean') {
      cat.isActive = patch.isActive;
    }

    cat.updatedAt = new Date().toISOString();
    await this.persist();
    return cat;
  }

  public async deleteExpenseCategory(id: string): Promise<void> {
    await this.init();
    const list = await this.listExpenseCategories();
    const idx = list.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error('Jenis Pengeluaran tidak ditemukan.');
    const target = list[idx];

    const usedByActivities = (this.state.expenseActivities || []).filter(
      (a) => a.categoryKey === target.key,
    ).length;
    if (usedByActivities > 0) {
      throw new Error(
        `Jenis Pengeluaran "${target.name}" masih digunakan oleh ${usedByActivities} Aktivitas. Hapus atau pindahkan aktivitas terlebih dahulu.`,
      );
    }

    const usedByCosts = (this.state.costs || []).filter((c) => c.category === target.key).length;
    const usedByExpenseTx = (this.state.expenseTransactions || []).filter((tx) =>
      tx.items.some((it) => it.category === target.key),
    ).length;
    if (usedByCosts > 0 || usedByExpenseTx > 0) {
      throw new Error(
        `Jenis Pengeluaran "${target.name}" masih tercatat di riwayat transaksi pengeluaran. Nonaktifkan statusnya jika tidak ingin dipakai lagi.`,
      );
    }

    list.splice(idx, 1);
    await this.persist();
  }

  public async listExpenseActivities(): Promise<ExpenseActivityRecord[]> {
    await this.init();
    if (!Array.isArray(this.state.expenseActivities) || this.state.expenseActivities.length === 0) {
      this.state.expenseActivities = DEFAULT_EXPENSE_ACTIVITIES.map((a) => ({ ...a }));
      this.state.expenseActivityCounter = DEFAULT_EXPENSE_ACTIVITIES.length + 1;
      await this.persist();
    }
    return this.state.expenseActivities;
  }

  public async createExpenseActivity(input: {
    title: string;
    categoryKey: string;
    hint?: string;
    isActive?: boolean;
  }): Promise<ExpenseActivityRecord> {
    await this.init();
    const categories = await this.listExpenseCategories();
    if (!Array.isArray(this.state.expenseActivities)) {
      this.state.expenseActivities = [];
    }

    const cleanTitle = input.title.trim();
    if (!cleanTitle) throw new Error('Nama Aktivitas wajib diisi.');

    const cleanCatKey = input.categoryKey.trim();
    const cat = categories.find((c) => c.key === cleanCatKey);
    if (!cat) throw new Error('Jenis Pengeluaran yang dipilih tidak ditemukan.');

    if (
      this.state.expenseActivities.some(
        (a) =>
          a.title.trim().toLowerCase() === cleanTitle.toLowerCase() &&
          a.categoryKey === cat.key,
      )
    ) {
      throw new Error(`Aktivitas "${cleanTitle}" pada jenis "${cat.name}" sudah ada.`);
    }

    let counter =
      typeof this.state.expenseActivityCounter === 'number' &&
      this.state.expenseActivityCounter >= 1
        ? this.state.expenseActivityCounter
        : this.state.expenseActivities.length + 1;
    let cleanCode = `AKT${String(counter).padStart(3, '0')}`;
    while (this.state.expenseActivities.some((a) => a.code.toUpperCase() === cleanCode)) {
      counter += 1;
      cleanCode = `AKT${String(counter).padStart(3, '0')}`;
    }
    this.state.expenseActivityCounter = counter + 1;

    const now = new Date().toISOString();
    const created: ExpenseActivityRecord = {
      id: `expact-${crypto.randomUUID().slice(0, 8)}`,
      code: cleanCode,
      title: cleanTitle,
      categoryKey: cat.key,
      categoryName: cat.name,
      hint: input.hint?.trim() || '',
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };

    this.state.expenseActivities.push(created);
    await this.persist();
    return created;
  }

  public async updateExpenseActivity(
    id: string,
    patch: {
      title?: string;
      categoryKey?: string;
      hint?: string;
      isActive?: boolean;
    },
  ): Promise<ExpenseActivityRecord> {
    await this.init();
    const categories = await this.listExpenseCategories();
    const activities = await this.listExpenseActivities();
    const target = activities.find((a) => a.id === id);
    if (!target) throw new Error('Aktivitas tidak ditemukan.');

    let nextCategory = categories.find((c) => c.key === target.categoryKey);
    if (patch.categoryKey !== undefined) {
      const cleanCatKey = patch.categoryKey.trim();
      const matched = categories.find((c) => c.key === cleanCatKey);
      if (!matched) throw new Error('Jenis Pengeluaran yang dipilih tidak ditemukan.');
      nextCategory = matched;
      target.categoryKey = matched.key;
      target.categoryName = matched.name;
    }

    if (patch.title !== undefined) {
      const cleanTitle = patch.title.trim();
      if (!cleanTitle) throw new Error('Nama Aktivitas wajib diisi.');
      const dup = activities.some(
        (a) =>
          a.id !== id &&
          a.title.trim().toLowerCase() === cleanTitle.toLowerCase() &&
          a.categoryKey === (nextCategory?.key || target.categoryKey),
      );
      if (dup) {
        throw new Error(`Aktivitas "${cleanTitle}" sudah ada pada jenis pengeluaran tersebut.`);
      }
      target.title = cleanTitle;
    }

    if (patch.hint !== undefined) {
      target.hint = patch.hint.trim();
    }

    if (typeof patch.isActive === 'boolean') {
      target.isActive = patch.isActive;
    }

    target.updatedAt = new Date().toISOString();
    await this.persist();
    return target;
  }

  public async deleteExpenseActivity(id: string): Promise<void> {
    await this.init();
    const activities = await this.listExpenseActivities();
    const idx = activities.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Aktivitas tidak ditemukan.');
    activities.splice(idx, 1);
    await this.persist();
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
      const cleanCategory = patch.category.trim();
      const knownCategories = await this.listExpenseCategories();
      const isValid =
        knownCategories.some((c) => c.key === cleanCategory) ||
        ['produksi_vendor', 'infrastruktur_r2', 'marketing', 'operasional', 'kendaraan'].includes(
          cleanCategory,
        );
      if (!cleanCategory || !isValid) {
        throw new Error('Kategori pengeluaran tidak valid.');
      }
      entry.category = cleanCategory;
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
      const isVehicleCat = this.isVehicleExpenseCategory(category);
      const vehiclePlate = isVehicleCat
        ? raw.vehiclePlate?.trim().toUpperCase() || undefined
        : undefined;
      const parsedLiters =
        isVehicleCat &&
        raw.fuelLiters !== undefined &&
        Number.isFinite(Number(raw.fuelLiters)) &&
        Number(raw.fuelLiters) > 0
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
        const isVehicleCat = this.isVehicleExpenseCategory(category);
        const vehiclePlate = isVehicleCat
          ? raw.vehiclePlate?.trim().toUpperCase() || undefined
          : undefined;
        const parsedLiters =
          isVehicleCat &&
          raw.fuelLiters !== undefined &&
          Number.isFinite(Number(raw.fuelLiters)) &&
          Number(raw.fuelLiters) > 0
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
    if (this.isPartnerLikeRole(user.role)) {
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
    record.savingMode = 'paid';
    record.paidAt = new Date().toISOString();
    await this.persist();
    return record;
  }

  public async updateCommission(
    commissionId: string,
    patch: {
      orderTotal?: number;
      commissionPct?: number;
      commissionAmount?: number;
      resellerName?: string;
      resellerCode?: string;
      status?: 'approved' | 'paid';
    },
    actorUser: PublicUser,
  ): Promise<CommissionRecord> {
    await this.init();
    if (actorUser.role !== 'super_admin') {
      throw new Error('Hanya Super Admin yang dapat mengubah data komisi.');
    }
    const record = this.state.commissions.find((c) => c.id === commissionId);
    if (!record) throw new Error('Data komisi tidak ditemukan.');

    if (patch.orderTotal !== undefined) {
      const nextOrderTotal = Math.max(0, Math.round(Number(patch.orderTotal) || 0));
      record.orderTotal = nextOrderTotal;
    }
    if (patch.commissionPct !== undefined) {
      const nextPct = Math.max(0, Math.min(100, Number(patch.commissionPct) || 0));
      record.commissionPct = Math.round(nextPct * 100) / 100;
    }
    if (patch.commissionAmount !== undefined) {
      const nextAmount = Math.max(0, Math.round(Number(patch.commissionAmount) || 0));
      record.commissionAmount = nextAmount;
    } else if (patch.orderTotal !== undefined || patch.commissionPct !== undefined) {
      record.commissionAmount = Math.round((record.orderTotal * record.commissionPct) / 100);
    }

    if (patch.resellerName !== undefined) {
      record.resellerName = patch.resellerName.trim() || undefined;
    }
    if (patch.resellerCode !== undefined) {
      record.resellerCode = patch.resellerCode.trim().toUpperCase() || undefined;
    }

    if (patch.status === 'approved' && record.status === 'paid') {
      record.status = 'approved';
      record.savingMode = 'saved';
      record.paidAt = undefined;
      record.payoutRequestId = undefined;
    } else if (patch.status === 'paid' && record.status !== 'paid') {
      record.status = 'paid';
      record.savingMode = 'paid';
      record.paidAt = new Date().toISOString();
    }

    // Keep linked pending payout request amount synced if commission amount changed
    if (record.payoutRequestId) {
      const linkedPayout = (this.state.commissionPayouts || []).find(
        (p) => p.id === record.payoutRequestId && p.status === 'pending',
      );
      if (linkedPayout) {
        const linkedItems = this.state.commissions.filter((c) =>
          linkedPayout.commissionIds.includes(c.id),
        );
        linkedPayout.amount = linkedItems.reduce((sum, c) => sum + c.commissionAmount, 0);
        linkedPayout.updatedAt = new Date().toISOString();
      }
    }

    await this.persist();
    return record;
  }

  public async deleteCommission(commissionId: string, actorUser: PublicUser): Promise<void> {
    await this.init();
    if (actorUser.role !== 'super_admin') {
      throw new Error('Hanya Super Admin yang dapat menghapus data komisi.');
    }
    const existing = this.state.commissions.find((c) => c.id === commissionId);
    if (!existing) throw new Error('Data komisi tidak ditemukan.');

    this.state.commissions = this.state.commissions.filter((c) => c.id !== commissionId);

    if (Array.isArray(this.state.commissionPayouts)) {
      const nextPayouts: CommissionPayoutRequest[] = [];
      for (const p of this.state.commissionPayouts) {
        if (!p.commissionIds.includes(commissionId)) {
          nextPayouts.push(p);
          continue;
        }
        const remainingIds = p.commissionIds.filter((id) => id !== commissionId);
        if (remainingIds.length === 0) {
          continue;
        }
        const remainingAmount = this.state.commissions
          .filter((c) => remainingIds.includes(c.id))
          .reduce((sum, c) => sum + c.commissionAmount, 0);
        nextPayouts.push({
          ...p,
          commissionIds: remainingIds,
          amount: p.status === 'pending' ? remainingAmount : p.amount,
          updatedAt: new Date().toISOString(),
        });
      }
      this.state.commissionPayouts = nextPayouts;
    }

    await this.persist();
  }

  private generateNextCommissionPayoutNumber(now = new Date()): string {
    const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const prefix = `WD${ym}`;
    let maxSeq = 0;
    const regex = new RegExp(`^WD${ym}(\\d{4,})$`, 'i');
    for (const req of this.state.commissionPayouts || []) {
      const m = regex.exec((req.requestNumber || '').trim());
      if (m) {
        const seq = Number.parseInt(m[1], 10);
        if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  public async listCommissionPayoutsForUser(user: PublicUser): Promise<CommissionPayoutRequest[]> {
    await this.init();
    if (!Array.isArray(this.state.commissionPayouts)) {
      this.state.commissionPayouts = [];
    }
    if (user.role === 'super_admin' || user.role === 'admin') {
      return this.state.commissionPayouts;
    }
    if (this.isPartnerLikeRole(user.role)) {
      return this.state.commissionPayouts.filter(
        (p) =>
          p.partnerId === user.id ||
          (user.partnerCode && p.partnerCode.toUpperCase() === user.partnerCode.toUpperCase()),
      );
    }
    return [];
  }

  public async setCommissionSavingMode(
    commissionId: string,
    mode: 'saved',
    actorUser: PublicUser,
  ): Promise<CommissionRecord> {
    await this.init();
    const record = this.state.commissions.find((c) => c.id === commissionId);
    if (!record) throw new Error('Data komisi tidak ditemukan.');

    if (actorUser.role !== 'super_admin' && actorUser.role !== 'admin') {
      const ownsRecord =
        record.partnerId === actorUser.id ||
        (actorUser.partnerCode &&
          record.partnerCode.toUpperCase() === actorUser.partnerCode.toUpperCase());
      if (!ownsRecord) {
        throw new Error('Anda tidak memiliki akses ke data komisi ini.');
      }
    }
    if (record.status === 'paid') {
      throw new Error('Komisi yang sudah dicairkan tidak dapat diubah statusnya.');
    }
    if (record.savingMode === 'withdraw_requested' && record.payoutRequestId) {
      const pendingReq = (this.state.commissionPayouts || []).find(
        (p) => p.id === record.payoutRequestId && p.status === 'pending',
      );
      if (pendingReq) {
        throw new Error(
          `Komisi ini sedang dalam pengajuan pencairan (${pendingReq.requestNumber}) dan menunggu persetujuan Super Admin.`,
        );
      }
    }
    record.savingMode = mode;
    record.payoutRequestId = undefined;
    await this.persist();
    return record;
  }

  public async createCommissionPayoutRequest(input: {
    commissionIds: string[];
    bankAccountInfo?: string;
    notes?: string;
    actorUser: PublicUser;
  }): Promise<CommissionPayoutRequest> {
    await this.init();
    if (!Array.isArray(this.state.commissionPayouts)) {
      this.state.commissionPayouts = [];
    }
    const cleanIds = Array.from(
      new Set((input.commissionIds || []).map((id) => String(id).trim()).filter(Boolean)),
    );
    if (cleanIds.length === 0) {
      throw new Error('Pilih minimal satu komisi untuk diajukan pencairannya.');
    }

    const targets = cleanIds
      .map((id) => this.state.commissions.find((c) => c.id === id))
      .filter((c): c is CommissionRecord => Boolean(c));
    if (targets.length !== cleanIds.length) {
      throw new Error('Sebagian data komisi yang dipilih tidak ditemukan.');
    }

    const firstPartnerId = targets[0].partnerId;
    const firstPartnerCode = targets[0].partnerCode;
    const firstPartnerName = targets[0].partnerName;
    for (const cm of targets) {
      if (
        cm.partnerId !== firstPartnerId &&
        cm.partnerCode.toUpperCase() !== firstPartnerCode.toUpperCase()
      ) {
        throw new Error('Semua komisi dalam satu pengajuan pencairan harus berasal dari Partner yang sama.');
      }
      if (cm.status === 'paid') {
        throw new Error(`Komisi invoice ${cm.invoiceNumber} sudah dicairkan sebelumnya.`);
      }
      if (cm.savingMode === 'withdraw_requested' && cm.payoutRequestId) {
        const activeReq = this.state.commissionPayouts.find(
          (p) => p.id === cm.payoutRequestId && p.status === 'pending',
        );
        if (activeReq) {
          throw new Error(
            `Komisi invoice ${cm.invoiceNumber} sedang menunggu persetujuan pada pengajuan ${activeReq.requestNumber}.`,
          );
        }
      }
    }

    if (input.actorUser.role !== 'super_admin' && input.actorUser.role !== 'admin') {
      const ownsAll = targets.every(
        (cm) =>
          cm.partnerId === input.actorUser.id ||
          (input.actorUser.partnerCode &&
            cm.partnerCode.toUpperCase() === input.actorUser.partnerCode.toUpperCase()),
      );
      if (!ownsAll) {
        throw new Error('Anda hanya diperbolehkan mengajukan pencairan untuk komisi milik akun sendiri.');
      }
    }

    const amount = targets.reduce((sum, cm) => sum + cm.commissionAmount, 0);
    if (amount <= 0) {
      throw new Error('Total nominal komisi yang diajukan harus lebih dari Rp 0.');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const created: CommissionPayoutRequest = {
      id: `cwd-${crypto.randomUUID().slice(0, 8)}`,
      requestNumber: this.generateNextCommissionPayoutNumber(now),
      partnerId: firstPartnerId,
      partnerName: firstPartnerName,
      partnerCode: firstPartnerCode,
      commissionIds: targets.map((c) => c.id),
      amount,
      payoutType: 'withdraw',
      bankAccountInfo: input.bankAccountInfo?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    for (const cm of targets) {
      cm.savingMode = 'withdraw_requested';
      cm.payoutRequestId = created.id;
    }

    this.state.commissionPayouts.unshift(created);
    await this.persist();
    return created;
  }

  public async approveCommissionPayoutRequest(
    payoutId: string,
    input: {
      cashBankAccountId: string;
      notes?: string;
      transferProofUrl?: string;
      actorUser: PublicUser;
    },
  ): Promise<{
    payout: CommissionPayoutRequest;
    commissions: CommissionRecord[];
    expenseTransaction: ExpenseTransaction;
  }> {
    await this.init();
    if (input.actorUser.role !== 'super_admin') {
      throw new Error('Hanya Super Admin yang dapat menyetujui pencairan komisi dan mengeluarkan saldo.');
    }
    const payout = (this.state.commissionPayouts || []).find((p) => p.id === payoutId);
    if (!payout) throw new Error('Data pengajuan pencairan komisi tidak ditemukan.');
    if (payout.status !== 'pending') {
      throw new Error('Pengajuan pencairan ini sudah diproses sebelumnya.');
    }

    const cashAccount = this.state.cashBankAccounts.find(
      (acc) => acc.id === input.cashBankAccountId.trim(),
    );
    if (!cashAccount) {
      throw new Error('Pilih Akun Kas & Bank sumber dana pencairan terlebih dahulu.');
    }
    if (typeof cashAccount.balance !== 'number') {
      cashAccount.balance = 0;
    }
    if (cashAccount.balance < payout.amount) {
      throw new Error(
        `Saldo pada ${cashAccount.name} (${cashAccount.balance.toLocaleString('id-ID')}) tidak mencukupi untuk mencairkan ${payout.amount.toLocaleString('id-ID')}.`,
      );
    }

    cashAccount.balance -= payout.amount;
    const nowIso = new Date().toISOString();
    const txDate = nowIso.slice(0, 10);
    const cleanProofUrl = input.transferProofUrl?.trim() || undefined;
    payout.status = 'approved';
    payout.cashBankAccountId = cashAccount.id;
    payout.cashBankAccountName = cashAccount.name;
    payout.transferProofUrl = cleanProofUrl;
    if (input.notes?.trim()) {
      payout.notes = payout.notes
        ? `${payout.notes} · Catatan Approval: ${input.notes.trim()}`
        : input.notes.trim();
    }
    payout.approvedBy = input.actorUser.name;
    payout.approvedAt = nowIso;
    payout.updatedAt = nowIso;

    const updatedCommissions: CommissionRecord[] = [];
    const targetIds = new Set(payout.commissionIds);
    for (const cm of this.state.commissions) {
      if (targetIds.has(cm.id)) {
        cm.status = 'paid';
        cm.savingMode = 'paid';
        cm.payoutRequestId = payout.id;
        cm.paidAt = nowIso;
        updatedCommissions.push(cm);
      }
    }

    // Automatically record into /portal/expenses (ExpenseTransactions) with transfer proof
    if (!Array.isArray(this.state.expenseTransactions)) {
      this.state.expenseTransactions = [];
    }
    const blByName = new Map(
      this.state.businessLines.map((bl) => [bl.name.trim().toLowerCase(), bl]),
    );
    const groupedByLine = new Map<
      string,
      { key: BusinessLineKey | 'holding'; name: string; amount: number; invoices: string[] }
    >();
    for (const cm of updatedCommissions) {
      const matchedBl = blByName.get((cm.businessLineName || '').trim().toLowerCase());
      const blKey: BusinessLineKey | 'holding' = matchedBl ? matchedBl.key : 'holding';
      const blName = matchedBl ? matchedBl.name : 'Holding (Media Creative Digital)';
      const cur = groupedByLine.get(blKey) ?? {
        key: blKey,
        name: blName,
        amount: 0,
        invoices: [],
      };
      cur.amount += cm.commissionAmount;
      if (cm.invoiceNumber) cur.invoices.push(cm.invoiceNumber);
      groupedByLine.set(blKey, cur);
    }

    const cashDisplayName = `${cashAccount.name} (${cashAccount.bankName})`;
    const baseNoteParts: string[] = [];
    if (payout.bankAccountInfo) baseNoteParts.push(`Rek: ${payout.bankAccountInfo}`);
    if (payout.notes) baseNoteParts.push(payout.notes);

    const expenseItems: ExpenseItem[] =
      groupedByLine.size > 0
        ? Array.from(groupedByLine.values()).map((grp, idx) => ({
            id: `item-${Date.now()}-${idx}-${crypto.randomBytes(3).toString('hex')}`,
            userName: payout.partnerName,
            category: 'operasional',
            activity: `Pencairan Komisi Partner Grup (${payout.requestNumber})`,
            businessLineKey: grp.key,
            businessLineName: grp.name,
            cashBankAccountId: cashAccount.id,
            cashBankAccountName: cashDisplayName,
            amount: grp.amount,
            notes: [
              grp.invoices.length > 0 ? `Invoice: ${grp.invoices.join(', ')}` : '',
              ...baseNoteParts,
            ]
              .filter(Boolean)
              .join(' · '),
            purchaseDate: txDate,
            proofUrl: cleanProofUrl,
          }))
        : [
            {
              id: `item-${Date.now()}-0-${crypto.randomBytes(3).toString('hex')}`,
              userName: payout.partnerName,
              category: 'operasional',
              activity: `Pencairan Komisi Partner Grup (${payout.requestNumber})`,
              businessLineKey: 'holding',
              businessLineName: 'Holding (Media Creative Digital)',
              cashBankAccountId: cashAccount.id,
              cashBankAccountName: cashDisplayName,
              amount: payout.amount,
              notes: baseNoteParts.join(' · '),
              purchaseDate: txDate,
              proofUrl: cleanProofUrl,
            },
          ];

    const expenseTx: ExpenseTransaction = {
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      code: this.generateNextExpenseCode(txDate),
      transactionDate: txDate,
      status: 'approved',
      totalAmount: payout.amount,
      items: expenseItems,
      notes: `Pencairan Komisi Partner Grup ${payout.requestNumber} · ${payout.partnerName}${
        payout.bankAccountInfo ? ` (${payout.bankAccountInfo})` : ''
      }`,
      recordedBy: input.actorUser.name,
      approvedBy: input.actorUser.name,
      approvedAt: nowIso,
      sourceCommissionPayoutId: payout.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.state.expenseTransactions.unshift(expenseTx);
    payout.expenseTransactionId = expenseTx.id;

    await this.persist();
    return { payout, commissions: updatedCommissions, expenseTransaction: expenseTx };
  }

  public async rejectCommissionPayoutRequest(
    payoutId: string,
    input: { reason?: string; actorUser: PublicUser },
  ): Promise<{ payout: CommissionPayoutRequest; commissions: CommissionRecord[] }> {
    await this.init();
    if (input.actorUser.role !== 'super_admin') {
      throw new Error('Hanya Super Admin yang dapat menolak pengajuan pencairan komisi.');
    }
    const payout = (this.state.commissionPayouts || []).find((p) => p.id === payoutId);
    if (!payout) throw new Error('Data pengajuan pencairan komisi tidak ditemukan.');
    if (payout.status !== 'pending') {
      throw new Error('Pengajuan pencairan ini sudah diproses sebelumnya.');
    }

    const nowIso = new Date().toISOString();
    payout.status = 'rejected';
    payout.rejectionReason =
      input.reason?.trim() || 'Ditolak oleh Super Admin; komisi dikembalikan ke tabungan.';
    payout.approvedBy = input.actorUser.name;
    payout.approvedAt = nowIso;
    payout.updatedAt = nowIso;

    const revertedCommissions: CommissionRecord[] = [];
    const targetIds = new Set(payout.commissionIds);
    for (const cm of this.state.commissions) {
      if (targetIds.has(cm.id) && cm.status !== 'paid') {
        cm.savingMode = 'saved';
        cm.payoutRequestId = undefined;
        revertedCommissions.push(cm);
      }
    }

    await this.persist();
    return { payout, commissions: revertedCommissions };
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
      if (inv && (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded')) continue;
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
      if (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded') continue;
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
      if (tx.status !== 'approved' || tx.sourceCommissionPayoutId) continue;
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
    for (const inv of salesInvoices) {
      if (inv.invoiceDate && inv.paymentStatus !== 'void') {
        monthsSet.add(inv.invoiceDate.slice(0, 7));
      }
    }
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
    if (this.isPartnerLikeRole(user.role)) {
      return this.state.salesOrders.filter(
        (so) =>
          so.partnerId === user.id ||
          so.resellerId === user.id ||
          (user.partnerCode &&
            (so.partnerCode?.toUpperCase() === user.partnerCode.toUpperCase() ||
              so.resellerCode?.toUpperCase() === user.partnerCode.toUpperCase())),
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
    voucherCode?: string;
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

    const isPartnerActor = this.isPartnerLikeRole(input.actorUser.role);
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

    let initialPartner: StoredUser | undefined = this.findActivePartnerLikeByEmail(
      input.customerEmail,
    );
    const cleanCode = input.partnerCode?.trim().toUpperCase();
    if (!initialPartner && isPartnerActor) {
      initialPartner = this.state.users.find((u) => u.id === input.actorUser.id);
    } else if (!initialPartner && cleanCode) {
      initialPartner = this.state.users.find(
        (u) =>
          this.isPartnerLikeRole(u.role) &&
          u.isActive &&
          u.partnerCode?.toUpperCase() === cleanCode,
      );
    }
    const { assignedPartner: partner, reseller } = this.resolvePartnerGroupAndReseller(
      initialPartner,
      isPartnerActor ? input.actorUser : undefined,
    );

    let appliedVoucher: VoucherRecord | undefined;
    let voucherDiscountAmount = 0;
    const cleanVoucherCode = input.voucherCode ? normalizeVoucherCode(input.voucherCode) : '';
    if (cleanVoucherCode) {
      const candidate = (this.state.vouchers || []).find(
        (v) => v.code.toUpperCase() === cleanVoucherCode,
      );
      const evalResult = evaluateVoucherDiscount(
        candidate,
        builtItems.map((it) => ({
          businessLineKey: it.businessLineKey,
          subtotal: it.subtotal,
        })),
      );
      if (!evalResult.valid) {
        throw new Error(evalResult.error);
      }
      appliedVoucher = evalResult.voucher;
      voucherDiscountAmount = evalResult.discountAmount;
    }

    const baseDiscount = isPartnerActor
      ? calculateUserDiscountForLines(partner ?? initialPartner ?? input.actorUser, builtItems)
      : Math.max(0, Math.round(input.discountAmount || 0));
    const discountAmount = appliedVoucher
      ? Math.min(subtotalAmount, baseDiscount > 0 && isPartnerActor ? baseDiscount + voucherDiscountAmount : voucherDiscountAmount || baseDiscount)
      : Math.min(subtotalAmount, baseDiscount);
    const totalAmount = Math.max(0, subtotalAmount - discountAmount);

    const nowIso = new Date().toISOString();
    if (appliedVoucher) {
      appliedVoucher.usedCount = Math.max(0, appliedVoucher.usedCount || 0) + 1;
      appliedVoucher.updatedAt = nowIso;
    }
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
      resellerId: reseller?.id,
      resellerCode: reseller?.partnerCode,
      resellerName: reseller?.name,
      items: builtItems,
      subtotalAmount,
      discountAmount,
      voucherCode: appliedVoucher?.code,
      voucherDiscountAmount: appliedVoucher ? voucherDiscountAmount : undefined,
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
    postCategories?: string[];
    displayCategories?: string[];
  }): Promise<{
    salesOrder: SalesOrder;
    salesInvoice?: SalesInvoice;
    order?: OrderRecord;
    duplicate: boolean;
  }> {
    await this.init();

    const wpPostId = input.wpPostId.trim();
    const postTitle = input.postTitle.trim();
    if (!wpPostId) {
      throw new Error('Field wpPostId / post_id wajib diisi.');
    }
    if (!postTitle) {
      throw new Error('Field postTitle / post_title (Nama Mempelai) wajib diisi.');
    }

    // Idempotent deduplication: skip creating duplicate SO/Invoice for same WP post
    const existing = this.state.salesOrders.find(
      (s) => s.status !== 'cancelled' && s.wpPostId && s.wpPostId === wpPostId,
    );
    if (existing) {
      const existingInvoice = existing.linkedInvoiceNumber
        ? (this.state.salesInvoices || []).find(
            (inv) => inv.invoiceNumber === existing.linkedInvoiceNumber,
          )
        : undefined;
      return {
        salesOrder: existing,
        salesInvoice: existingInvoice,
        duplicate: true,
      };
    }

    // Match active Partner / Partner Grup user first; fall back to active Admin / Super Admin
    const activePartners = this.state.users.filter(
      (u) => this.isPartnerLikeRole(u.role) && u.isActive,
    );
    const activeAdmins = this.state.users.filter(
      (u) => (u.role === 'super_admin' || u.role === 'admin') && u.isActive,
    );
    const cleanPartnerCode = input.partnerCode?.trim().toUpperCase() || '';
    const cleanEmail = input.authorEmail?.trim().toLowerCase() || '';
    const cleanUsername = input.authorUsername?.trim() || '';
    const normUsername = cleanUsername.toLowerCase().replace(/[^a-z0-9]/g, '');

    const findMatchingUser = (candidates: StoredUser[]): StoredUser | undefined => {
      let found: StoredUser | undefined;
      if (cleanPartnerCode) {
        found = candidates.find(
          (u) => u.partnerCode?.trim().toUpperCase() === cleanPartnerCode,
        );
      }
      if (!found && cleanEmail) {
        found = candidates.find((u) => u.email.trim().toLowerCase() === cleanEmail);
      }
      if (!found && cleanUsername) {
        const upperUser = cleanUsername.toUpperCase();
        found = candidates.find((u) => {
          if (u.partnerCode?.trim().toUpperCase() === upperUser) return true;
          const emailLocal = u.email.split('@')[0]?.toLowerCase() || '';
          if (emailLocal && emailLocal === cleanUsername.toLowerCase()) return true;
          const normName = u.name.toLowerCase().replace(/[^a-z0-9]/g, '');
          return Boolean(normUsername && normName && normName === normUsername);
        });
      }
      return found;
    };

    const matchedUser = findMatchingUser(activePartners) || findMatchingUser(activeAdmins);

    if (!matchedUser) {
      throw new Error(
        `Akun aktif (Partner/Admin/Super Admin) tidak ditemukan untuk data pengirim WordPress (kode: "${cleanPartnerCode || '-'}", email: "${cleanEmail || '-'}", username: "${cleanUsername || '-'}").`,
      );
    }

    const isPartnerRole = this.isPartnerLikeRole(matchedUser.role);
    const { assignedPartner: groupPartner, reseller: wpReseller } = isPartnerRole
      ? this.resolvePartnerGroupAndReseller(matchedUser)
      : { assignedPartner: undefined, reseller: undefined };
    const billingUser = groupPartner ?? matchedUser;

    // Match product by WordPress post category (e.g. "Non Foto", "Video", "Premium") first,
    // falling back to the default "Queinvite Partner Service" product when no specific match exists.
    const normalizeToken = (val: string) =>
      val
        .toLowerCase()
        .replace(/[-_]+/g, ' ')
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    const GENERIC_CATEGORIES = new Set(['uncategorized', 'tak berkategori', 'umum', 'default']);
    const incomingCategories = (input.postCategories || [])
      .map((c) => normalizeToken(c))
      .filter((c) => c.length >= 2 && !GENERIC_CATEGORIES.has(c));

    let product: Product | undefined;
    if (incomingCategories.length > 0) {
      let bestScore = 0;
      let bestLen = 0;
      for (const candidate of this.state.products) {
        if (!candidate.isActive) continue;
        const pSku = candidate.sku ? normalizeToken(candidate.sku) : '';
        const pSlug = normalizeToken(candidate.slug);
        const pName = normalizeToken(candidate.name);
        const pCat = normalizeToken(candidate.category || '');
        const lineBonus = candidate.businessLineKey === 'queinvite' ? 5 : 0;

        for (const cat of incomingCategories) {
          let score = 0;
          if (pSku && pSku === cat) {
            score = 100 + lineBonus;
          } else if (pSlug && pSlug === cat) {
            score = 95 + lineBonus;
          } else if (pName === cat) {
            score = 90 + lineBonus;
          } else if (pCat && pCat === cat) {
            score = 80 + lineBonus;
          } else if (
            candidate.businessLineKey === 'queinvite' &&
            cat.length >= 4 &&
            (pName.includes(cat) || pCat.includes(cat))
          ) {
            score = 60 + lineBonus;
          }

          if (score > bestScore || (score > 0 && score === bestScore && cat.length > bestLen)) {
            bestScore = score;
            bestLen = cat.length;
            product = candidate;
          }
        }
      }
    }

    if (!product) {
      product = this.state.products.find(
        (p) => p.isActive && p.name.trim().toLowerCase() === 'queinvite partner service',
      );
    }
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
    const discountAmount = calculateUserDiscountForLines(billingUser, [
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
      customerCode: billingUser.userCode,
      customerName: billingUser.name,
      customerEmail: billingUser.email.trim().toLowerCase(),
      customerPhone: billingUser.phone.trim(),
      partnerCode: isPartnerRole ? billingUser.partnerCode : undefined,
      partnerId: isPartnerRole ? billingUser.id : undefined,
      partnerName: isPartnerRole ? billingUser.name : undefined,
      resellerId: wpReseller?.id,
      resellerCode: wpReseller?.partnerCode,
      resellerName: wpReseller?.name,
      source: 'wordpress',
      clientName: postTitle,
      wpPostId,
      wpPostUrl: safePostUrl,
      wpAuthorUsername: cleanUsername || undefined,
      items: [item],
      subtotalAmount,
      discountAmount,
      totalAmount,
      notes: `Order otomatis dari WordPress · Mempelai: ${postTitle}${
        wpReseller ? ` · Reseller: ${wpReseller.name}` : ''
      }${
        input.displayCategories && input.displayCategories.length > 0
          ? ` · Kategori: ${input.displayCategories.join(', ')}`
          : ''
      } · Post #${wpPostId}`,
      status: 'confirmed',
      createdBy: 'WordPress Webhook',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const wpSystemActor: PublicUser = {
      id: 'system-wp-webhook',
      userCode: 'SYS-WP',
      name: 'WordPress Auto-Invoice',
      email: billingUser.email.trim().toLowerCase(),
      phone: billingUser.phone.trim(),
      role: 'super_admin',
      isActive: true,
      createdAt: nowIso,
    };

    this.state.salesOrders.unshift(so);
    try {
      const invoiced = await this.createSalesInvoiceFromSalesOrder({
        soId: so.id,
        invoiceDate: effectiveSoDate,
        actorUser: wpSystemActor,
      });
      return {
        salesOrder: invoiced.salesOrder,
        salesInvoice: invoiced.salesInvoice,
        order: invoiced.order,
        duplicate: false,
      };
    } catch (err) {
      this.state.salesOrders = this.state.salesOrders.filter((s) => s.id !== so.id);
      throw err;
    }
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
      this.isPartnerLikeRole(actorUser.role) &&
      so.partnerId !== actorUser.id &&
      so.resellerId !== actorUser.id &&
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

    const isPartnerActor = this.isPartnerLikeRole(actorUser.role);
    const partnerByEmail = !isPartnerActor
      ? this.findActivePartnerLikeByEmail(so.customerEmail)
      : undefined;
    if (partnerByEmail) {
      const { assignedPartner, reseller } = this.resolvePartnerGroupAndReseller(partnerByEmail);
      const target = assignedPartner ?? partnerByEmail;
      so.partnerCode = target.partnerCode;
      so.partnerId = target.id;
      so.partnerName = target.name;
      so.resellerId = reseller?.id;
      so.resellerCode = reseller?.partnerCode;
      so.resellerName = reseller?.name;
    } else if (!isPartnerActor && input.partnerCode !== undefined) {
      const cleanCode = input.partnerCode.trim().toUpperCase();
      if (!cleanCode) {
        so.partnerCode = undefined;
        so.partnerId = undefined;
        so.partnerName = undefined;
        so.resellerId = undefined;
        so.resellerCode = undefined;
        so.resellerName = undefined;
      } else {
        const initialPartner = this.state.users.find(
          (u) =>
            this.isPartnerLikeRole(u.role) &&
            u.isActive &&
            u.partnerCode?.toUpperCase() === cleanCode,
        );
        if (initialPartner) {
          const { assignedPartner, reseller } = this.resolvePartnerGroupAndReseller(initialPartner);
          so.partnerCode = (assignedPartner ?? initialPartner).partnerCode;
          so.partnerId = (assignedPartner ?? initialPartner).id;
          so.partnerName = (assignedPartner ?? initialPartner).name;
          so.resellerId = reseller?.id;
          so.resellerCode = reseller?.partnerCode;
          so.resellerName = reseller?.name;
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
      this.isPartnerLikeRole(actorUser.role) &&
      so.partnerId !== actorUser.id &&
      so.resellerId !== actorUser.id &&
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
    if (this.isPartnerLikeRole(user.role)) {
      return this.state.salesInvoices.filter(
        (inv) =>
          inv.partnerId === user.id ||
          inv.resellerId === user.id ||
          (user.partnerCode &&
            (inv.partnerCode?.toUpperCase() === user.partnerCode.toUpperCase() ||
              inv.resellerCode?.toUpperCase() === user.partnerCode.toUpperCase())),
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
      this.isPartnerLikeRole(input.actorUser.role) &&
      so.partnerId !== input.actorUser.id &&
      so.resellerId !== input.actorUser.id &&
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

    const invoiceNumber = this.generateUniqueSalesInvoiceNumber(safeInvDate);

    const totalCost = so.items.reduce((sum, it) => {
      const prod = this.state.products.find((p) => p.id === it.productId);
      return sum + (prod ? prod.baseCost * it.qty : 0);
    }, 0);

    // Validate & deduct SKU stock for stock-tracked products
    for (const it of so.items) {
      const prod = this.state.products.find((p) => p.id === it.productId);
      if (prod && prod.trackStock) {
        const available = Math.max(0, prod.stock ?? 0);
        if (available < it.qty) {
          throw new Error(
            `Stok produk "${prod.name}"${prod.sku ? ` (${prod.sku})` : ''} tidak mencukupi (tersisa ${available}, dibutuhkan ${it.qty}).`,
          );
        }
      }
    }
    for (const it of so.items) {
      const prod = this.state.products.find((p) => p.id === it.productId);
      if (prod && prod.trackStock) {
        prod.stock = Math.max(0, (prod.stock ?? 0) - it.qty);
      }
    }

    const partner = so.partnerId
      ? this.state.users.find((u) => u.id === so.partnerId)
      : undefined;
    const firstProd = this.state.products.find((p) => p.id === firstItem.productId);
    const hasSubReseller = Boolean(so.resellerId || so.resellerCode);
    const cashbackPct = hasSubReseller ? Math.max(0, partner?.resellerCashbackPct ?? 0) : 0;
    const commPct =
      so.source === 'wordpress'
        ? cashbackPct
        : partner
          ? (partner.commissionRatePct ?? firstProd?.partnerCommissionPct ?? 15) + cashbackPct
          : 0;
    const commissionAmount =
      !partner || commPct <= 0 ? 0 : Math.round((so.totalAmount * commPct) / 100);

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
      resellerId: so.resellerId,
      resellerCode: so.resellerCode,
      resellerName: so.resellerName,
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
      resellerId: so.resellerId,
      resellerCode: so.resellerCode,
      resellerName: so.resellerName,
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
    if (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded') {
      throw new Error(`Faktur ${inv.invoiceNumber} sudah dibatalkan (Void) atau di-refund.`);
    }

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

  public async voidSalesInvoice(input: {
    invoiceId: string;
    reason: string;
    actorUser: PublicUser;
  }): Promise<{ salesInvoice: SalesInvoice; restockedItems: SalesInvoiceRestockItem[] }> {
    await this.init();
    if (input.actorUser.role !== 'super_admin' && input.actorUser.role !== 'admin') {
      throw new Error('Hanya Super Admin atau Admin yang diperbolehkan membatalkan invoice.');
    }

    const inv = (this.state.salesInvoices || []).find((i) => i.id === input.invoiceId);
    if (!inv) throw new Error('Faktur & Invoice tidak ditemukan.');
    if (inv.paymentStatus === 'void') {
      throw new Error(`Invoice ${inv.invoiceNumber} sudah berstatus Dibatalkan (Void).`);
    }
    if (inv.paymentStatus === 'refunded') {
      throw new Error(`Invoice ${inv.invoiceNumber} sudah berstatus Refund dan tidak dapat dibatalkan.`);
    }

    const cleanReason = (input.reason || '').trim();
    if (cleanReason.length < 3) {
      throw new Error('Alasan pembatalan invoice wajib diisi (minimal 3 karakter).');
    }

    const invoiceDateStr = /^\d{4}-\d{2}-\d{2}$/.test((inv.invoiceDate || '').trim())
      ? inv.invoiceDate.trim()
      : (inv.createdAt || new Date().toISOString()).slice(0, 10);
    const jakartaTodayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const invUtcMs = new Date(`${invoiceDateStr}T00:00:00Z`).getTime();
    const todayUtcMs = new Date(`${jakartaTodayStr}T00:00:00Z`).getTime();
    const ageDays =
      Number.isFinite(invUtcMs) && Number.isFinite(todayUtcMs)
        ? Math.floor((todayUtcMs - invUtcMs) / 86400000)
        : 0;
    if (ageDays > 7) {
      throw new Error(
        `Pembatalan ditolak: Invoice ${inv.invoiceNumber} diterbitkan ${ageDays} hari lalu (${invoiceDateStr}), melebihi batas maksimal 7 hari.`,
      );
    }

    const restockedItems: SalesInvoiceRestockItem[] = [];
    for (const item of inv.items || []) {
      const prod = this.state.products.find((p) => p.id === item.productId);
      if (prod && prod.trackStock) {
        const qty = Math.max(0, Math.round(item.qty || 0));
        if (qty > 0) {
          prod.stock = Math.max(0, (prod.stock ?? 0) + qty);
          restockedItems.push({
            productId: prod.id,
            productName: prod.name,
            sku: prod.sku,
            qty,
          });
        }
      }
    }

    const nowIso = new Date().toISOString();
    inv.paymentStatus = 'void';
    inv.remainingAmount = 0;
    inv.canceledAt = nowIso;
    inv.canceledBy = input.actorUser.name;
    inv.cancelReason = cleanReason;
    inv.restockedItems = restockedItems.length > 0 ? restockedItems : undefined;
    inv.updatedAt = nowIso;

    const linkedOrd = inv.linkedOrderId
      ? this.state.orders.find((o) => o.id === inv.linkedOrderId)
      : this.state.orders.find((o) => o.invoiceNumber === inv.invoiceNumber);
    if (linkedOrd) {
      linkedOrd.orderStatus = 'dibatalkan';
      linkedOrd.paymentStatus = 'void';
    }

    const linkedSo = this.state.salesOrders.find((s) => s.id === inv.soId);
    if (linkedSo) {
      linkedSo.status = 'cancelled';
      linkedSo.updatedAt = nowIso;
    }

    const targetOrderId = linkedOrd?.id || inv.linkedOrderId;
    this.state.commissions = this.state.commissions.filter((c) => {
      const matches =
        c.invoiceNumber === inv.invoiceNumber || (targetOrderId && c.orderId === targetOrderId);
      if (!matches) return true;
      return c.status === 'paid';
    });

    this.state.costs = this.state.costs.filter((c) => {
      const isAutoHpp =
        c.category === 'produksi_vendor' &&
        ((targetOrderId && c.orderId === targetOrderId) || c.invoiceNumber === inv.invoiceNumber) &&
        (c.notes || '').includes('verifikasi');
      return !isAutoHpp;
    });

    await this.persist();
    return { salesInvoice: inv, restockedItems };
  }

  public async deleteSalesInvoice(id: string, actorUser: PublicUser): Promise<void> {
    await this.init();
    const inv = (this.state.salesInvoices || []).find((i) => i.id === id);
    if (!inv) throw new Error('Faktur & Invoice tidak ditemukan.');

    if (
      this.isPartnerLikeRole(actorUser.role) &&
      inv.partnerId !== actorUser.id &&
      inv.resellerId !== actorUser.id &&
      inv.partnerCode !== actorUser.partnerCode
    ) {
      throw new Error('Anda tidak memiliki akses untuk menghapus faktur ini.');
    }

    if (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded') {
      throw new Error(
        'Faktur yang sudah dibatalkan (Void) atau Refund disimpan sebagai arsip audit dan tidak dapat dihapus.',
      );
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

    // Restore tracked stock when deleting an unpaid invoice
    for (const item of inv.items || []) {
      const prod = this.state.products.find((p) => p.id === item.productId);
      if (prod && prod.trackStock) {
        prod.stock = Math.max(0, (prod.stock ?? 0) + Math.max(0, Math.round(item.qty || 0)));
      }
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

  private isApprovedPayment(p: InvoicePaymentRecord): boolean {
    return (p.status ?? 'approved') === 'approved';
  }

  private recalculateInvoicePaymentState(inv: SalesInvoice): void {
    const allForInv = (this.state.invoicePayments || []).filter((p) => p.invoiceId === inv.id);
    const approved = allForInv.filter((p) => this.isApprovedPayment(p));
    const hasPending = allForInv.some((p) => p.status === 'pending');

    const recalculatedPaid = approved.reduce((s, r) => s + r.amount, 0);
    inv.paidAmount = recalculatedPaid;
    inv.remainingAmount = Math.max(0, inv.totalAmount - recalculatedPaid);
    inv.updatedAt = new Date().toISOString();

    if (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded') {
      return;
    }

    if (inv.remainingAmount === 0 && recalculatedPaid > 0) {
      inv.paymentStatus = 'paid';
    } else if (hasPending) {
      inv.paymentStatus = 'submitted';
      inv.paidAt = undefined;
    } else if (recalculatedPaid === 0) {
      inv.paymentStatus = 'unpaid';
      inv.paidAt = undefined;
    } else {
      const hasDp = approved.some((r) => r.paymentType === 'dp');
      const latestType = approved[0]?.paymentType;
      inv.paymentStatus =
        latestType === 'dp' || (hasDp && approved.length === 1) ? 'dp' : 'cicil';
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

  public async listInvoicePayments(): Promise<InvoicePaymentRecord[]> {
    await this.init();
    if (!Array.isArray(this.state.invoicePayments)) {
      this.state.invoicePayments = [];
    }
    return this.state.invoicePayments;
  }

  public async listPublicPaymentsForInvoice(invoiceNumber: string): Promise<
    Array<{
      id: string;
      paymentNumber: string;
      paymentDate: string;
      paymentType: PaymentSchemeType;
      paymentMethod: string;
      amount: number;
      status: 'pending' | 'approved' | 'rejected';
      proofUrl?: string;
      notes: string;
      rejectionReason?: string;
      createdAt: string;
      approvedAt?: string;
    }>
  > {
    await this.init();
    const target = invoiceNumber.trim().toLowerCase();
    return (this.state.invoicePayments || [])
      .filter((p) => p.invoiceNumber.trim().toLowerCase() === target)
      .map((p) => ({
        id: p.id,
        paymentNumber: p.paymentNumber,
        paymentDate: p.paymentDate,
        paymentType: p.paymentType,
        paymentMethod: p.paymentMethod,
        amount: p.amount,
        status: p.status ?? 'approved',
        proofUrl: p.proofUrl,
        notes: p.notes,
        rejectionReason: p.rejectionReason,
        createdAt: p.createdAt,
        approvedAt: p.approvedAt,
      }));
  }

  public async submitPendingInvoicePayment(input: {
    invoiceNumber: string;
    paymentDate?: string;
    paymentType?: PaymentSchemeType;
    paymentMethod: string;
    amount?: number;
    proofUrl: string;
    notes?: string;
    submittedBy: string;
  }): Promise<{ payment: InvoicePaymentRecord; salesInvoice: SalesInvoice; order?: OrderRecord }> {
    await this.init();
    if (!Array.isArray(this.state.invoicePayments)) {
      this.state.invoicePayments = [];
    }
    const targetInv = input.invoiceNumber.trim().toLowerCase();
    const inv = (this.state.salesInvoices || []).find(
      (i) => i.invoiceNumber.trim().toLowerCase() === targetInv,
    );
    if (!inv) {
      throw new Error('Faktur & Invoice tidak ditemukan.');
    }
    if (
      inv.paymentStatus === 'paid' ||
      inv.paymentStatus === 'refunded' ||
      inv.paymentStatus === 'void'
    ) {
      throw new Error(`Faktur ${inv.invoiceNumber} sudah berstatus Lunas, Void, atau tidak aktif.`);
    }

    const approvedPaid = this.state.invoicePayments
      .filter((p) => p.invoiceId === inv.id && this.isApprovedPayment(p))
      .reduce((s, r) => s + r.amount, 0);
    const currentRemaining = Math.max(0, inv.totalAmount - approvedPaid);
    if (currentRemaining <= 0) {
      throw new Error(`Faktur ${inv.invoiceNumber} tidak memiliki sisa tagihan.`);
    }

    const rawAmount = Math.round(Number(input.amount) || 0);
    const amount = rawAmount > 0 ? rawAmount : currentRemaining;
    if (amount > currentRemaining) {
      throw new Error(
        `Nominal pembayaran melebihi sisa tagihan (${currentRemaining.toLocaleString('id-ID')}).`,
      );
    }

    const totalPaidAfter = approvedPaid + amount;
    const remainingAfter = Math.max(0, inv.totalAmount - totalPaidAfter);
    const resolvedPaymentType: PaymentSchemeType =
      remainingAfter === 0 ? 'lunas' : input.paymentType === 'dp' ? 'dp' : 'cicil';

    const now = new Date();
    const todayDate = now.toISOString().slice(0, 10);
    const payDate = input.paymentDate?.trim() || todayDate;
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
      previousPaidAmount: approvedPaid,
      totalPaidAfter,
      remainingAfter,
      notes: (input.notes || '').trim(),
      receivedBy: 'Menunggu Verifikasi',
      status: 'pending',
      proofUrl: input.proofUrl,
      submittedBy: input.submittedBy.trim() || inv.customerName,
      createdAt: nowIso,
    };

    this.state.invoicePayments.unshift(payment);
    inv.paymentStatus = 'submitted';
    inv.updatedAt = nowIso;

    let linkedOrder: OrderRecord | undefined;
    if (inv.linkedOrderId) {
      const ord = this.state.orders.find((o) => o.id === inv.linkedOrderId);
      if (ord) {
        ord.paymentProofUrl = input.proofUrl;
        if (ord.paymentStatus !== 'paid') {
          ord.paymentStatus = 'submitted';
        }
        linkedOrder = ord;
      }
    }

    await this.persist();
    return { payment, salesInvoice: inv, order: linkedOrder };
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
    if (
      inv.paymentStatus === 'paid' ||
      inv.paymentStatus === 'refunded' ||
      inv.paymentStatus === 'void'
    ) {
      throw new Error(`Faktur ${inv.invoiceNumber} sudah berstatus Lunas, Void, atau tidak aktif.`);
    }

    const previousPaid = this.state.invoicePayments
      .filter((p) => p.invoiceId === inv.id && this.isApprovedPayment(p))
      .reduce((s, r) => s + r.amount, 0);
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
      status: 'approved',
      approvedBy: input.actorUser.name,
      approvedAt: nowIso,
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

  public async updatePendingInvoicePayment(
    paymentId: string,
    input: {
      paymentDate?: string;
      paymentType?: PaymentSchemeType;
      paymentMethod?: string;
      amount?: number;
      notes?: string;
      actorUser: PublicUser;
    },
  ): Promise<{ payment: InvoicePaymentRecord; salesInvoice: SalesInvoice }> {
    await this.init();
    const payment = (this.state.invoicePayments || []).find((p) => p.id === paymentId);
    if (!payment) throw new Error('Data pembayaran tidak ditemukan.');
    if ((payment.status ?? 'approved') !== 'pending') {
      throw new Error('Hanya pembayaran berstatus Pending yang dapat diubah sebelum Approval.');
    }

    const inv = (this.state.salesInvoices || []).find((i) => i.id === payment.invoiceId);
    if (!inv) throw new Error('Faktur & Invoice terkait tidak ditemukan.');

    const approvedPaid = (this.state.invoicePayments || [])
      .filter((p) => p.invoiceId === inv.id && p.id !== payment.id && this.isApprovedPayment(p))
      .reduce((s, r) => s + r.amount, 0);
    const currentRemaining = Math.max(0, inv.totalAmount - approvedPaid);

    const nextAmount =
      input.amount !== undefined ? Math.round(Number(input.amount) || 0) : payment.amount;
    if (nextAmount <= 0) {
      throw new Error('Nominal pembayaran harus lebih dari Rp 0.');
    }
    if (nextAmount > currentRemaining) {
      throw new Error(
        `Nominal pembayaran melebihi sisa tagihan (${currentRemaining.toLocaleString('id-ID')}).`,
      );
    }

    const totalPaidAfter = approvedPaid + nextAmount;
    const remainingAfter = Math.max(0, inv.totalAmount - totalPaidAfter);
    const requestedType = input.paymentType ?? payment.paymentType;
    payment.amount = nextAmount;
    payment.previousPaidAmount = approvedPaid;
    payment.totalPaidAfter = totalPaidAfter;
    payment.remainingAfter = remainingAfter;
    payment.paymentType =
      remainingAfter === 0 ? 'lunas' : requestedType === 'dp' ? 'dp' : 'cicil';
    if (input.paymentDate?.trim()) payment.paymentDate = input.paymentDate.trim();
    if (input.paymentMethod?.trim()) payment.paymentMethod = input.paymentMethod.trim();
    if (input.notes !== undefined) payment.notes = input.notes.trim();

    await this.persist();
    return { payment, salesInvoice: inv };
  }

  public async approveInvoicePayment(
    paymentId: string,
    actorUser: PublicUser,
  ): Promise<{ payment: InvoicePaymentRecord; salesInvoice: SalesInvoice; order?: OrderRecord }> {
    await this.init();
    const payment = (this.state.invoicePayments || []).find((p) => p.id === paymentId);
    if (!payment) throw new Error('Data pembayaran tidak ditemukan.');
    if ((payment.status ?? 'approved') !== 'pending') {
      throw new Error('Hanya pembayaran berstatus Pending yang dapat disetujui.');
    }

    const inv = (this.state.salesInvoices || []).find((i) => i.id === payment.invoiceId);
    if (!inv) throw new Error('Faktur & Invoice terkait tidak ditemukan.');
    if (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded') {
      throw new Error(`Faktur ${inv.invoiceNumber} sudah berstatus Void/Refund.`);
    }

    const approvedPaid = (this.state.invoicePayments || [])
      .filter((p) => p.invoiceId === inv.id && p.id !== payment.id && this.isApprovedPayment(p))
      .reduce((s, r) => s + r.amount, 0);
    const currentRemaining = Math.max(0, inv.totalAmount - approvedPaid);
    if (currentRemaining <= 0) {
      throw new Error(`Faktur ${inv.invoiceNumber} sudah lunas.`);
    }
    if (payment.amount > currentRemaining) {
      throw new Error(
        `Nominal (${payment.amount.toLocaleString('id-ID')}) melebihi sisa tagihan (${currentRemaining.toLocaleString('id-ID')}). Silakan Edit nominal terlebih dahulu sebelum Approval.`,
      );
    }

    const nowIso = new Date().toISOString();
    const totalPaidAfter = approvedPaid + payment.amount;
    const remainingAfter = Math.max(0, inv.totalAmount - totalPaidAfter);
    payment.status = 'approved';
    payment.previousPaidAmount = approvedPaid;
    payment.totalPaidAfter = totalPaidAfter;
    payment.remainingAfter = remainingAfter;
    payment.paymentType =
      remainingAfter === 0 ? 'lunas' : payment.paymentType === 'dp' ? 'dp' : 'cicil';
    payment.receivedBy = actorUser.name;
    payment.approvedBy = actorUser.name;
    payment.approvedAt = nowIso;
    payment.rejectionReason = undefined;

    inv.paidAmount = totalPaidAfter;
    inv.remainingAmount = remainingAfter;
    inv.updatedAt = nowIso;

    let updatedOrder: OrderRecord | undefined;
    if (remainingAfter === 0) {
      inv.paymentStatus = 'paid';
      inv.paidAt = nowIso;
      if (inv.linkedOrderId) {
        updatedOrder = await this.verifyOrderPayment(inv.linkedOrderId, actorUser.name);
      }
    } else {
      const otherPending = (this.state.invoicePayments || []).some(
        (p) => p.invoiceId === inv.id && p.id !== payment.id && p.status === 'pending',
      );
      inv.paymentStatus = otherPending
        ? 'submitted'
        : payment.paymentType === 'dp'
          ? 'dp'
          : 'cicil';
      if (inv.linkedOrderId) {
        const ord = this.state.orders.find((o) => o.id === inv.linkedOrderId);
        if (ord && ord.paymentStatus !== 'paid') {
          ord.paymentStatus = inv.paymentStatus;
          updatedOrder = ord;
        }
      }
    }

    await this.persist();
    return { payment, salesInvoice: inv, order: updatedOrder };
  }

  public async rejectInvoicePayment(
    paymentId: string,
    reason: string,
    actorUser: PublicUser,
  ): Promise<{ payment: InvoicePaymentRecord; salesInvoice?: SalesInvoice }> {
    await this.init();
    const payment = (this.state.invoicePayments || []).find((p) => p.id === paymentId);
    if (!payment) throw new Error('Data pembayaran tidak ditemukan.');
    if ((payment.status ?? 'approved') !== 'pending') {
      throw new Error('Hanya pembayaran berstatus Pending yang dapat ditolak.');
    }

    payment.status = 'rejected';
    payment.rejectionReason = reason.trim() || 'Bukti pembayaran tidak sesuai atau belum masuk mutasi.';
    payment.approvedBy = actorUser.name;
    payment.approvedAt = new Date().toISOString();

    const inv = (this.state.salesInvoices || []).find((i) => i.id === payment.invoiceId);
    if (inv) {
      this.recalculateInvoicePaymentState(inv);
    }

    await this.persist();
    return { payment, salesInvoice: inv };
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
      this.recalculateInvoicePaymentState(inv);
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

  // ── Vouchers (Diskon Promo Penjualan & Checkout) ─────────────────────────
  public async listVouchers(): Promise<VoucherRecord[]> {
    await this.init();
    if (!Array.isArray(this.state.vouchers)) {
      this.state.vouchers = [];
    }
    return [...this.state.vouchers].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || ''),
    );
  }

  public async validateVoucherPublic(input: {
    code: string;
    items: Array<{ productId: string; quantity: number; unitPrice?: number }>;
  }): Promise<{
    valid: true;
    code: string;
    name: string;
    description: string;
    discountType: VoucherDiscountType;
    discountValue: number;
    maxDiscountAmount?: number;
    minPurchaseAmount: number;
    discountAmount: number;
    subtotalAmount: number;
    finalAmount: number;
  }> {
    await this.init();
    const cleanCode = normalizeVoucherCode(input.code || '');
    if (!cleanCode) {
      throw new Error('Masukkan kode voucher terlebih dahulu.');
    }

    const voucher = (this.state.vouchers || []).find(
      (v) => v.code.toUpperCase() === cleanCode,
    );

    const lines: Array<{ businessLineKey: BusinessLineKey; subtotal: number }> = [];
    for (const raw of input.items || []) {
      const pid = String(raw.productId || '').trim();
      const qty = Math.max(1, Math.min(100, Math.round(Number(raw.quantity) || 1)));
      const product = this.state.products.find((p) => p.id === pid && p.isActive);
      if (!product) continue;
      const unitPrice =
        typeof raw.unitPrice === 'number' && raw.unitPrice > 0
          ? Math.round(raw.unitPrice)
          : product.price;
      lines.push({
        businessLineKey: product.businessLineKey,
        subtotal: unitPrice * qty,
      });
    }

    if (lines.length === 0) {
      throw new Error('Pilih minimal satu produk aktif untuk mengecek voucher.');
    }

    const result = evaluateVoucherDiscount(voucher, lines);
    if (!result.valid) {
      throw new Error(result.error);
    }

    return {
      valid: true,
      code: result.voucher.code,
      name: result.voucher.name,
      description: result.voucher.description,
      discountType: result.voucher.discountType,
      discountValue: result.voucher.discountValue,
      maxDiscountAmount: result.voucher.maxDiscountAmount,
      minPurchaseAmount: result.voucher.minPurchaseAmount,
      discountAmount: result.discountAmount,
      subtotalAmount: result.totalSubtotal,
      finalAmount: result.finalAmount,
    };
  }

  public async createVoucher(input: {
    code: string;
    name: string;
    description?: string;
    discountType: VoucherDiscountType;
    discountValue: number;
    maxDiscountAmount?: number;
    minPurchaseAmount?: number;
    usageLimit?: number;
    businessLineKeys?: BusinessLineKey[];
    startDate?: string;
    endDate?: string;
    isActive?: boolean;
    actorUser: PublicUser;
  }): Promise<VoucherRecord> {
    await this.init();
    if (!Array.isArray(this.state.vouchers)) {
      this.state.vouchers = [];
    }

    const cleanCode = normalizeVoucherCode(input.code || '');
    if (!cleanCode || !/^[A-Z0-9_-]{3,32}$/.test(cleanCode)) {
      throw new Error('Kode voucher harus 3-32 karakter (huruf, angka, tanda - atau _).');
    }
    if (this.state.vouchers.some((v) => v.code.toUpperCase() === cleanCode)) {
      throw new Error(`Kode voucher "${cleanCode}" sudah terdaftar.`);
    }

    const cleanName = (input.name || '').trim();
    if (!cleanName) {
      throw new Error('Nama voucher wajib diisi.');
    }

    const discountType: VoucherDiscountType =
      input.discountType === 'nominal' ? 'nominal' : 'percent';
    const rawVal = Math.round(Number(input.discountValue) || 0);
    if (rawVal <= 0) {
      throw new Error('Nilai diskon voucher harus lebih dari 0.');
    }
    if (discountType === 'percent' && rawVal > 100) {
      throw new Error('Diskon persentase tidak boleh lebih dari 100%.');
    }

    const maxDiscountAmount =
      discountType === 'percent' && input.maxDiscountAmount && input.maxDiscountAmount > 0
        ? Math.round(input.maxDiscountAmount)
        : undefined;
    const minPurchaseAmount = Math.max(0, Math.round(Number(input.minPurchaseAmount) || 0));
    const usageLimit =
      input.usageLimit && input.usageLimit > 0 ? Math.round(input.usageLimit) : undefined;
    const startDate = input.startDate?.trim() || undefined;
    const endDate = input.endDate?.trim() || undefined;
    if (startDate && endDate && endDate < startDate) {
      throw new Error('Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.');
    }

    const validLineKeys = new Set(this.state.businessLines.map((b) => b.key));
    const businessLineKeys = Array.isArray(input.businessLineKeys)
      ? Array.from(new Set(input.businessLineKeys.filter((k) => validLineKeys.has(k))))
      : [];

    const nowIso = new Date().toISOString();
    const created: VoucherRecord = {
      id: `vch-${crypto.randomUUID().slice(0, 8)}`,
      code: cleanCode,
      name: cleanName,
      description: (input.description || '').trim(),
      discountType,
      discountValue: rawVal,
      maxDiscountAmount,
      minPurchaseAmount,
      usageLimit,
      usedCount: 0,
      businessLineKeys: businessLineKeys.length > 0 ? businessLineKeys : undefined,
      startDate,
      endDate,
      isActive: input.isActive ?? true,
      createdBy: input.actorUser.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.state.vouchers.unshift(created);
    await this.persist();
    return created;
  }

  public async updateVoucher(
    id: string,
    patch: {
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
    },
  ): Promise<VoucherRecord> {
    await this.init();
    if (!Array.isArray(this.state.vouchers)) {
      this.state.vouchers = [];
    }
    const voucher = this.state.vouchers.find((v) => v.id === id);
    if (!voucher) {
      throw new Error('Voucher tidak ditemukan.');
    }

    if (patch.code !== undefined) {
      const cleanCode = normalizeVoucherCode(patch.code);
      if (!cleanCode || !/^[A-Z0-9_-]{3,32}$/.test(cleanCode)) {
        throw new Error('Kode voucher harus 3-32 karakter (huruf, angka, tanda - atau _).');
      }
      if (this.state.vouchers.some((v) => v.id !== id && v.code.toUpperCase() === cleanCode)) {
        throw new Error(`Kode voucher "${cleanCode}" sudah dipakai voucher lain.`);
      }
      voucher.code = cleanCode;
    }

    if (patch.name !== undefined) {
      const cleanName = patch.name.trim();
      if (!cleanName) throw new Error('Nama voucher wajib diisi.');
      voucher.name = cleanName;
    }

    if (patch.description !== undefined) {
      voucher.description = patch.description.trim();
    }

    const nextType: VoucherDiscountType =
      patch.discountType !== undefined
        ? patch.discountType === 'nominal'
          ? 'nominal'
          : 'percent'
        : voucher.discountType;
    const nextValue =
      patch.discountValue !== undefined
        ? Math.round(Number(patch.discountValue) || 0)
        : voucher.discountValue;

    if (nextValue <= 0) {
      throw new Error('Nilai diskon voucher harus lebih dari 0.');
    }
    if (nextType === 'percent' && nextValue > 100) {
      throw new Error('Diskon persentase tidak boleh lebih dari 100%.');
    }
    voucher.discountType = nextType;
    voucher.discountValue = nextValue;

    if (nextType === 'nominal') {
      voucher.maxDiscountAmount = undefined;
    } else if (patch.maxDiscountAmount !== undefined) {
      voucher.maxDiscountAmount =
        patch.maxDiscountAmount && patch.maxDiscountAmount > 0
          ? Math.round(patch.maxDiscountAmount)
          : undefined;
    }

    if (patch.minPurchaseAmount !== undefined) {
      voucher.minPurchaseAmount = Math.max(0, Math.round(Number(patch.minPurchaseAmount) || 0));
    }

    if (patch.usageLimit !== undefined) {
      voucher.usageLimit =
        patch.usageLimit && patch.usageLimit > 0 ? Math.round(patch.usageLimit) : undefined;
    }

    if (patch.businessLineKeys !== undefined) {
      const validLineKeys = new Set(this.state.businessLines.map((b) => b.key));
      const cleanLines = Array.from(
        new Set(patch.businessLineKeys.filter((k) => validLineKeys.has(k))),
      );
      voucher.businessLineKeys = cleanLines.length > 0 ? cleanLines : undefined;
    }

    if (patch.startDate !== undefined) {
      voucher.startDate = patch.startDate?.trim() || undefined;
    }
    if (patch.endDate !== undefined) {
      voucher.endDate = patch.endDate?.trim() || undefined;
    }
    if (voucher.startDate && voucher.endDate && voucher.endDate < voucher.startDate) {
      throw new Error('Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.');
    }

    if (patch.isActive !== undefined) {
      voucher.isActive = Boolean(patch.isActive);
    }

    voucher.updatedAt = new Date().toISOString();
    await this.persist();
    return voucher;
  }

  public async deleteVoucher(id: string): Promise<void> {
    await this.init();
    if (!Array.isArray(this.state.vouchers)) {
      this.state.vouchers = [];
    }
    const existing = this.state.vouchers.find((v) => v.id === id);
    if (!existing) {
      throw new Error('Voucher tidak ditemukan.');
    }
    this.state.vouchers = this.state.vouchers.filter((v) => v.id !== id);
    await this.persist();
  }
}

export const store = new StoreRepository();
