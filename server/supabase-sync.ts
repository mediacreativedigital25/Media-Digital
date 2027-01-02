import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BusinessLine,
  BusinessSettings,
  CashBankAccount,
  CashBankAccountType,
  CommissionPayoutRequest,
  CommissionRecord,
  CommissionSavingMode,
  CommissionStatus,
  CostCategory,
  CostEntry,
  ExpenseActivityRecord,
  ExpenseCategoryRecord,
  ExpenseItem,
  ExpenseStatus,
  ExpenseTransaction,
  HomepageMediaSettings,
  InvoicePaymentRecord,
  MediaAsset,
  NotificationLog,
  OrderRecord,
  OrderStatus,
  PaymentSchemeType,
  PaymentStatus,
  Product,
  ProductBillingScheme,
  ProductCategory,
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
  VoucherRecord,
} from '../src/types/domain.ts';

export interface StoredUser extends PublicUser {
  passwordHash: string;
}

export interface StoreState {
  businessLines: BusinessLine[];
  productCategories: ProductCategory[];
  products: Product[];
  users: StoredUser[];
  orders: OrderRecord[];
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  invoicePayments: InvoicePaymentRecord[];
  cashBankAccounts: CashBankAccount[];
  costs: CostEntry[];
  expenseCategories?: ExpenseCategoryRecord[];
  expenseActivities?: ExpenseActivityRecord[];
  expenseTransactions: ExpenseTransaction[];
  commissions: CommissionRecord[];
  commissionPayouts?: CommissionPayoutRequest[];
  salesTargets: SalesTarget[];
  media: MediaAsset[];
  notifications: NotificationLog[];
  vouchers?: VoucherRecord[];
  invoiceCounter: number;
  soCounter: number;
  salesInvoiceCounter: number;
  paymentCounter: number;
  cashBankCounter: number;
  productCategoryCounter: number;
  expenseCategoryCounter?: number;
  expenseActivityCounter?: number;
  homepageMedia?: HomepageMediaSettings;
  businessSettings?: BusinessSettings;
}

export const SCHEMA_SQL_PATH = path.resolve(process.cwd(), 'supabase', 'schema.sql');

const FALLBACK_SCHEMA_MESSAGE = `-- File supabase/schema.sql tidak ditemukan. Pastikan folder supabase/schema.sql tersedia di server.`;

export function getSupabaseSchemaSql(): string {
  try {
    if (fs.existsSync(SCHEMA_SQL_PATH)) {
      return fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
    }
  } catch {
    // Fallback message returned if file cannot be read
  }
  return FALLBACK_SCHEMA_MESSAGE;
}

const CHUNK_SIZE = 250;
const PAGE_SIZE = 1000;

function toNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toOptNum(v: unknown): number | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function toOptStr(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  return v.length > 0 ? v : undefined;
}

function toDateOnly(v: string): string {
  const clean = (v || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function hashSignature(rows: unknown): string {
  return crypto.createHash('sha1').update(JSON.stringify(rows)).digest('hex');
}

function assertNoError(
  error: { message: string; code?: string; details?: string } | null,
  context: string,
): void {
  if (!error) return;
  const detail = [error.code, error.message, error.details].filter(Boolean).join(' — ');
  throw new Error(`[Supabase ${context}] ${detail}`);
}

async function fetchAllRows<T = Record<string, unknown>>(
  supabase: SupabaseClient,
  table: string,
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .range(from, from + PAGE_SIZE - 1);
    assertNoError(error, `select ${table}`);
    const page = (data || []) as T[];
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
}

const MISSING_COLUMN_REGEX = /Could not find the '([^']+)' column of '[^']+' in the schema cache/i;

function omitColumns(
  rows: Record<string, unknown>[],
  columnsToOmit: Set<string>,
): Record<string, unknown>[] {
  if (columnsToOmit.size === 0) return rows;
  return rows.map((row) => {
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (!columnsToOmit.has(k)) {
        next[k] = v;
      }
    }
    return next;
  });
}

async function upsertInChunks(
  supabase: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  conflictColumn = 'id',
): Promise<void> {
  if (rows.length === 0) return;
  const skippedColumns = new Set<string>();

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    let chunk = omitColumns(rows.slice(i, i + CHUNK_SIZE), skippedColumns);

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const { error } = await supabase
        .from(table)
        .upsert(chunk, { onConflict: conflictColumn });

      if (!error) break;

      const match =
        error.code === 'PGRST204' ? error.message?.match(MISSING_COLUMN_REGEX) : null;
      const missingCol = match?.[1];

      if (missingCol && !skippedColumns.has(missingCol)) {
        skippedColumns.add(missingCol);
        console.warn(
          `[Supabase upsert ${table}] Kolom '${missingCol}' belum ada di schema cache Supabase (PGRST204). Dilewati sementara; jalankan ulang supabase/schema.sql di SQL Editor Supabase.`,
        );
        chunk = omitColumns(chunk, skippedColumns);
        if (chunk.length === 0 || Object.keys(chunk[0]).length === 0) {
          assertNoError(error, `upsert ${table}`);
        }
        continue;
      }

      if (table === 'mcd_users' && error.code === '23514') {
        const hasPartnerGroup = chunk.some((r) => r.role === 'partner_group');
        if (hasPartnerGroup) {
          console.warn(
            `[Supabase upsert mcd_users] Constraint role Supabase belum mendukung 'partner_group' (23514). Disimpan sementara sebagai 'partner' + metadata mcd_app_settings.`,
          );
          chunk = chunk.map((r) => (r.role === 'partner_group' ? { ...r, role: 'partner' } : r));
          continue;
        }
      }

      assertNoError(error, `upsert ${table}`);
    }
  }
}

async function deleteMissingIds(
  supabase: SupabaseClient,
  table: string,
  keepIds: Set<string>,
  knownIds?: Set<string>,
): Promise<void> {
  let staleIds: string[] = [];
  if (knownIds) {
    staleIds = Array.from(knownIds).filter((id) => !keepIds.has(id));
  } else {
    const { data, error } = await supabase.from(table).select('id');
    assertNoError(error, `select ids ${table}`);
    staleIds = (data || [])
      .map((row) => String((row as { id: string }).id))
      .filter((id) => !keepIds.has(id));
  }
  if (staleIds.length === 0) return;
  for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
    const chunk = staleIds.slice(i, i + CHUNK_SIZE);
    const { error } = await supabase.from(table).delete().in('id', chunk);
    assertNoError(error, `delete ${table}`);
  }
}

// ── Row Mappers (Domain -> PostgreSQL Row) ──────────────────────────────────

function mapBusinessLineToRow(b: BusinessLine): Record<string, unknown> {
  return {
    id: b.id,
    key: b.key,
    name: b.name,
    tagline: b.tagline ?? '',
    invoice_prefix: b.invoicePrefix ?? 'INV-MCD',
    target_margin_pct: toNum(b.targetMarginPct, 50),
    description: b.description ?? '',
    logo_url: b.logoUrl || null,
    updated_at: new Date().toISOString(),
  };
}

function mapCategoryToRow(c: ProductCategory): Record<string, unknown> {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    slug: c.slug,
    business_line_key: c.businessLineKey || null,
    description: c.description ?? '',
    is_active: Boolean(c.isActive),
    created_at: c.createdAt || new Date().toISOString(),
    updated_at: c.updatedAt || c.createdAt || new Date().toISOString(),
  };
}

function mapProductToRow(p: Product): Record<string, unknown> {
  return {
    id: p.id,
    business_line_id: p.businessLineId || null,
    business_line_key: p.businessLineKey,
    business_line_name: p.businessLineName,
    name: p.name,
    slug: p.slug,
    category: p.category ?? '',
    price: toNum(p.price, 0),
    base_cost: toNum(p.baseCost, 0),
    partner_commission_pct: toNum(p.partnerCommissionPct, 0),
    delivery_days: p.deliveryDays ?? '',
    summary: p.summary ?? '',
    features: Array.isArray(p.features) ? p.features : [],
    thumbnail_url: p.thumbnailUrl ?? '',
    gallery_urls: Array.isArray(p.galleryUrls) ? p.galleryUrls : [],
    demo_url: p.demoUrl || null,
    demo_username: p.demoUsername || null,
    demo_password: p.demoPassword || null,
    billing_scheme: p.billingScheme || 'one_time',
    sku: p.sku || null,
    track_stock: Boolean(p.trackStock),
    stock: p.trackStock ? Math.max(0, Math.round(toNum(p.stock, 0))) : null,
    is_active: Boolean(p.isActive),
    created_at: p.createdAt || new Date().toISOString(),
  };
}

function mapUserToRow(u: StoredUser): Record<string, unknown> {
  return {
    id: u.id,
    user_code: u.userCode ? u.userCode.trim() : null,
    name: u.name,
    email: u.email.toLowerCase(),
    phone: u.phone ?? '',
    role: u.role,
    birth_place: u.birthPlace || null,
    birth_date: u.birthDate || null,
    address: u.address ?? null,
    market_business_line_keys: u.marketBusinessLineKeys ?? null,
    discount_setting: u.discountSetting ?? null,
    market_discounts: u.marketDiscounts ?? null,
    partner_code: u.partnerCode || null,
    commission_rate_pct: u.commissionRatePct ?? null,
    is_group_leader: Boolean(u.isGroupLeader),
    parent_partner_code: u.parentPartnerCode || null,
    parent_partner_id: u.parentPartnerId || null,
    reseller_cashback_pct: toNum(u.resellerCashbackPct, 0),
    password_hash: u.passwordHash ?? '',
    is_active: Boolean(u.isActive),
    created_at: u.createdAt || new Date().toISOString(),
  };
}

function mapCashBankToRow(a: CashBankAccount): Record<string, unknown> {
  return {
    id: a.id,
    code: a.code,
    name: a.name,
    account_type: a.accountType,
    bank_name: a.bankName ?? '',
    bank_logo_slug: a.bankLogoSlug || null,
    account_number: a.accountNumber ?? '',
    account_holder: a.accountHolder ?? '',
    instructions: a.instructions || null,
    qris_image_url: a.qrisImageUrl || null,
    balance: toNum(a.balance, 0),
    show_in_dashboard: Boolean(a.showInDashboard),
    show_in_catalog: Boolean(a.showInCatalog),
    is_active: Boolean(a.isActive),
    created_at: a.createdAt || new Date().toISOString(),
    updated_at: a.updatedAt || a.createdAt || new Date().toISOString(),
  };
}

function mapOrderToRow(o: OrderRecord): Record<string, unknown> {
  return {
    id: o.id,
    invoice_number: o.invoiceNumber,
    business_line_id: o.businessLineId ?? '',
    business_line_key: o.businessLineKey,
    business_line_name: o.businessLineName,
    product_id: o.productId ?? '',
    product_name: o.productName ?? '',
    client_name: o.clientName,
    client_email: o.clientEmail ?? '',
    client_phone: o.clientPhone ?? '',
    client_user_id: o.clientUserId || null,
    partner_code: o.partnerCode || null,
    partner_id: o.partnerId || null,
    partner_name: o.partnerName || null,
    reseller_id: o.resellerId || null,
    reseller_code: o.resellerCode || null,
    reseller_name: o.resellerName || null,
    quantity: Math.max(1, Math.round(toNum(o.quantity, 1))),
    unit_price: toNum(o.unitPrice, 0),
    discount_amount: toNum(o.discountAmount, 0),
    total_amount: toNum(o.totalAmount, 0),
    estimated_cost: toNum(o.estimatedCost, 0),
    commission_amount: toNum(o.commissionAmount, 0),
    notes: o.notes ?? '',
    order_status: o.orderStatus || 'menunggu_bayar',
    payment_status: o.paymentStatus || 'unpaid',
    payment_method_id: o.paymentMethodId || null,
    payment_method_name: o.paymentMethodName || null,
    payment_account_info: o.paymentAccountInfo || null,
    payment_qris_url: o.paymentQrisUrl || null,
    payment_proof_url: o.paymentProofUrl || null,
    created_at: o.createdAt || new Date().toISOString(),
    paid_at: o.paidAt || null,
  };
}

function mapSalesOrderToRow(so: SalesOrder): Record<string, unknown> {
  return {
    id: so.id,
    so_number: so.soNumber,
    so_date: so.soDate,
    business_line_key: so.businessLineKey,
    business_line_name: so.businessLineName,
    customer_code: so.customerCode || null,
    customer_name: so.customerName,
    customer_email: so.customerEmail ?? '',
    customer_phone: so.customerPhone ?? '',
    partner_code: so.partnerCode || null,
    partner_id: so.partnerId || null,
    partner_name: so.partnerName || null,
    reseller_id: so.resellerId || null,
    reseller_code: so.resellerCode || null,
    reseller_name: so.resellerName || null,
    source: so.source || 'manual',
    client_name: so.clientName || null,
    wp_post_id: so.wpPostId || null,
    wp_post_url: so.wpPostUrl || null,
    wp_author_username: so.wpAuthorUsername || null,
    items: Array.isArray(so.items) ? so.items : [],
    subtotal_amount: toNum(so.subtotalAmount, 0),
    discount_amount: toNum(so.discountAmount, 0),
    total_amount: toNum(so.totalAmount, 0),
    notes: so.notes ?? '',
    status: so.status || 'pending',
    linked_invoice_number: so.linkedInvoiceNumber || null,
    created_by: so.createdBy ?? '',
    created_at: so.createdAt || new Date().toISOString(),
    updated_at: so.updatedAt || so.createdAt || new Date().toISOString(),
  };
}

function mapSalesInvoiceToRow(inv: SalesInvoice): Record<string, unknown> {
  return {
    id: inv.id,
    invoice_number: inv.invoiceNumber,
    invoice_date: inv.invoiceDate,
    due_date: inv.dueDate ?? '',
    so_id: inv.soId ?? '',
    so_number: inv.soNumber ?? '',
    so_date: inv.soDate ?? '',
    business_line_key: inv.businessLineKey,
    business_line_name: inv.businessLineName,
    customer_code: inv.customerCode || null,
    customer_name: inv.customerName,
    customer_email: inv.customerEmail ?? '',
    customer_phone: inv.customerPhone ?? '',
    customer_address: inv.customerAddress || null,
    partner_code: inv.partnerCode || null,
    partner_id: inv.partnerId || null,
    partner_name: inv.partnerName || null,
    reseller_id: inv.resellerId || null,
    reseller_code: inv.resellerCode || null,
    reseller_name: inv.resellerName || null,
    source: inv.source || 'manual',
    client_name: inv.clientName || null,
    wp_post_id: inv.wpPostId || null,
    wp_post_url: inv.wpPostUrl || null,
    wp_author_username: inv.wpAuthorUsername || null,
    items: Array.isArray(inv.items) ? inv.items : [],
    subtotal_amount: toNum(inv.subtotalAmount, 0),
    discount_amount: toNum(inv.discountAmount, 0),
    total_amount: toNum(inv.totalAmount, 0),
    notes: inv.notes ?? '',
    payment_status: inv.paymentStatus || 'unpaid',
    paid_amount: toNum(inv.paidAmount, 0),
    remaining_amount: toNum(inv.remainingAmount, 0),
    linked_order_id: inv.linkedOrderId || null,
    canceled_at: inv.canceledAt || null,
    canceled_by: inv.canceledBy || null,
    cancel_reason: inv.cancelReason || null,
    restocked_items: Array.isArray(inv.restockedItems) ? inv.restockedItems : null,
    created_by: inv.createdBy ?? '',
    created_at: inv.createdAt || new Date().toISOString(),
    updated_at: inv.updatedAt || inv.createdAt || new Date().toISOString(),
    paid_at: inv.paidAt || null,
  };
}

function mapInvoicePaymentToRow(p: InvoicePaymentRecord): Record<string, unknown> {
  return {
    id: p.id,
    payment_number: p.paymentNumber,
    payment_date: p.paymentDate,
    invoice_id: p.invoiceId ?? '',
    invoice_number: p.invoiceNumber ?? '',
    so_number: p.soNumber ?? '',
    customer_code: p.customerCode || null,
    customer_name: p.customerName ?? '',
    customer_email: p.customerEmail ?? '',
    customer_phone: p.customerPhone ?? '',
    business_line_name: p.businessLineName ?? '',
    payment_type: p.paymentType || 'lunas',
    payment_method: p.paymentMethod ?? '',
    amount: toNum(p.amount, 0),
    previous_paid_amount: toNum(p.previousPaidAmount, 0),
    total_paid_after: toNum(p.totalPaidAfter, 0),
    remaining_after: toNum(p.remainingAfter, 0),
    notes: p.notes ?? '',
    received_by: p.receivedBy ?? '',
    status: p.status || 'approved',
    proof_url: p.proofUrl || null,
    submitted_by: p.submittedBy || null,
    approved_by: p.approvedBy || null,
    approved_at: p.approvedAt || null,
    rejection_reason: p.rejectionReason || null,
    created_at: p.createdAt || new Date().toISOString(),
  };
}

function mapCostToRow(c: CostEntry): Record<string, unknown> {
  return {
    id: c.id,
    business_line_id: c.businessLineId ?? '',
    business_line_key: c.businessLineKey,
    business_line_name: c.businessLineName,
    order_id: c.orderId || null,
    invoice_number: c.invoiceNumber || null,
    category: c.category,
    title: c.title,
    amount: toNum(c.amount, 0),
    expense_date: toDateOnly(c.expenseDate),
    notes: c.notes ?? '',
    cash_bank_account_id: c.cashBankAccountId || null,
    cash_bank_account_name: c.cashBankAccountName || null,
    proof_url: c.proofUrl || null,
    recorded_by: c.recordedBy ?? '',
    created_at: c.createdAt || new Date().toISOString(),
  };
}

function mapExpenseTxToRow(tx: ExpenseTransaction): Record<string, unknown> {
  return {
    id: tx.id,
    code: tx.code,
    transaction_date: tx.transactionDate,
    status: tx.status || 'pending',
    total_amount: toNum(tx.totalAmount, 0),
    items: Array.isArray(tx.items) ? tx.items : [],
    notes: tx.notes || null,
    recorded_by: tx.recordedBy ?? '',
    approved_by: tx.approvedBy || null,
    approved_at: tx.approvedAt || null,
    created_at: tx.createdAt || new Date().toISOString(),
    updated_at: tx.updatedAt || tx.createdAt || new Date().toISOString(),
  };
}

function mapCommissionToRow(cm: CommissionRecord): Record<string, unknown> {
  return {
    id: cm.id,
    partner_id: cm.partnerId,
    partner_name: cm.partnerName ?? '',
    partner_code: cm.partnerCode ?? '',
    reseller_id: cm.resellerId || null,
    reseller_code: cm.resellerCode || null,
    reseller_name: cm.resellerName || null,
    order_id: cm.orderId ?? '',
    invoice_number: cm.invoiceNumber ?? '',
    business_line_name: cm.businessLineName ?? '',
    product_name: cm.productName ?? '',
    order_total: toNum(cm.orderTotal, 0),
    commission_pct: toNum(cm.commissionPct, 0),
    commission_amount: toNum(cm.commissionAmount, 0),
    status: cm.status || 'pending',
    created_at: cm.createdAt || new Date().toISOString(),
    paid_at: cm.paidAt || null,
  };
}

function mapSalesTargetToRow(t: SalesTarget): Record<string, unknown> {
  return {
    id: t.id,
    period_month: t.periodMonth,
    business_line_key: t.businessLineKey,
    business_line_name: t.businessLineName,
    target_revenue: toNum(t.targetRevenue, 0),
    target_orders: Math.round(toNum(t.targetOrders, 0)),
    notes: t.notes || null,
    updated_by: t.updatedBy ?? '',
    updated_at: t.updatedAt || new Date().toISOString(),
  };
}

function mapMediaToRow(m: MediaAsset): Record<string, unknown> {
  return {
    id: m.id,
    file_name: m.fileName,
    original_name: m.originalName ?? '',
    mime_type: m.mimeType || 'application/octet-stream',
    size_bytes: Math.max(0, Math.round(toNum(m.sizeBytes, 0))),
    url: m.url,
    storage_provider: m.storageProvider,
    scope: m.scope || 'product',
    uploaded_by: m.uploadedBy ?? '',
    created_at: m.createdAt || new Date().toISOString(),
  };
}

function mapNotificationToRow(n: NotificationLog): Record<string, unknown> {
  return {
    id: n.id,
    recipient_phone: n.recipientPhone ?? '',
    recipient_name: n.recipientName ?? '',
    event_type: n.eventType,
    invoice_number: n.invoiceNumber || null,
    message: n.message ?? '',
    delivery_mode: n.deliveryMode || 'simulasi',
    status: n.status || 'simulated',
    provider_response: n.providerResponse ?? '',
    created_at: n.createdAt || new Date().toISOString(),
  };
}

// ── Row Mappers (PostgreSQL Row -> Domain) ──────────────────────────────────

function rowToBusinessLine(r: Record<string, unknown>): BusinessLine {
  return {
    id: String(r.id),
    key: String(r.key),
    name: String(r.name),
    tagline: String(r.tagline ?? ''),
    invoicePrefix: String(r.invoice_prefix ?? 'INV-MCD'),
    targetMarginPct: toNum(r.target_margin_pct, 50),
    description: String(r.description ?? ''),
    logoUrl: toOptStr(r.logo_url),
  };
}

function rowToCategory(r: Record<string, unknown>): ProductCategory {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    slug: String(r.slug),
    businessLineKey: toOptStr(r.business_line_key),
    description: String(r.description ?? ''),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at ?? r.created_at),
  };
}

function rowToProduct(r: Record<string, unknown>): Product {
  return {
    id: String(r.id),
    businessLineId: String(r.business_line_id ?? ''),
    businessLineKey: String(r.business_line_key),
    businessLineName: String(r.business_line_name),
    name: String(r.name),
    slug: String(r.slug),
    category: String(r.category ?? ''),
    price: toNum(r.price, 0),
    baseCost: toNum(r.base_cost, 0),
    partnerCommissionPct: toNum(r.partner_commission_pct, 0),
    deliveryDays: String(r.delivery_days ?? ''),
    summary: String(r.summary ?? ''),
    features: Array.isArray(r.features) ? (r.features as string[]) : [],
    thumbnailUrl: String(r.thumbnail_url ?? ''),
    galleryUrls: Array.isArray(r.gallery_urls) ? (r.gallery_urls as string[]) : undefined,
    demoUrl: toOptStr(r.demo_url),
    demoUsername: toOptStr(r.demo_username),
    demoPassword: toOptStr(r.demo_password),
    billingScheme: (toOptStr(r.billing_scheme) as ProductBillingScheme) || 'one_time',
    sku: toOptStr(r.sku),
    trackStock: Boolean(r.track_stock),
    stock: toOptNum(r.stock),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
  };
}

function rowToUser(r: Record<string, unknown>): StoredUser {
  return {
    id: String(r.id),
    userCode: String(r.user_code ?? ''),
    name: String(r.name),
    email: String(r.email),
    phone: String(r.phone ?? ''),
    role: String(r.role) as UserRole,
    birthPlace: toOptStr(r.birth_place),
    birthDate: toOptStr(r.birth_date),
    address: (r.address as UserAddress | null) ?? undefined,
    marketBusinessLineKeys: Array.isArray(r.market_business_line_keys)
      ? (r.market_business_line_keys as string[])
      : undefined,
    discountSetting: (r.discount_setting as UserDiscountRule | null) ?? undefined,
    marketDiscounts: (r.market_discounts as UserMarketDiscountMap | null) ?? undefined,
    partnerCode: toOptStr(r.partner_code),
    commissionRatePct: toOptNum(r.commission_rate_pct),
    isGroupLeader: Boolean(r.is_group_leader),
    parentPartnerCode: toOptStr(r.parent_partner_code),
    parentPartnerId: toOptStr(r.parent_partner_id),
    resellerCashbackPct: toOptNum(r.reseller_cashback_pct),
    passwordHash: String(r.password_hash ?? ''),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
  };
}

function rowToCashBank(r: Record<string, unknown>): CashBankAccount {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    accountType: String(r.account_type) as CashBankAccountType,
    bankName: String(r.bank_name ?? ''),
    bankLogoSlug: toOptStr(r.bank_logo_slug),
    accountNumber: String(r.account_number ?? ''),
    accountHolder: String(r.account_holder ?? ''),
    instructions: toOptStr(r.instructions),
    qrisImageUrl: toOptStr(r.qris_image_url),
    balance: toNum(r.balance, 0),
    showInDashboard: Boolean(r.show_in_dashboard),
    showInCatalog: Boolean(r.show_in_catalog),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at ?? r.created_at),
  };
}

function rowToOrder(r: Record<string, unknown>): OrderRecord {
  return {
    id: String(r.id),
    invoiceNumber: String(r.invoice_number),
    businessLineId: String(r.business_line_id ?? ''),
    businessLineKey: String(r.business_line_key),
    businessLineName: String(r.business_line_name),
    productId: String(r.product_id ?? ''),
    productName: String(r.product_name ?? ''),
    clientName: String(r.client_name),
    clientEmail: String(r.client_email ?? ''),
    clientPhone: String(r.client_phone ?? ''),
    clientUserId: toOptStr(r.client_user_id),
    partnerCode: toOptStr(r.partner_code),
    partnerId: toOptStr(r.partner_id),
    partnerName: toOptStr(r.partner_name),
    resellerId: toOptStr(r.reseller_id),
    resellerCode: toOptStr(r.reseller_code),
    resellerName: toOptStr(r.reseller_name),
    quantity: toNum(r.quantity, 1),
    unitPrice: toNum(r.unit_price, 0),
    discountAmount: toNum(r.discount_amount, 0),
    totalAmount: toNum(r.total_amount, 0),
    estimatedCost: toNum(r.estimated_cost, 0),
    commissionAmount: toNum(r.commission_amount, 0),
    notes: String(r.notes ?? ''),
    orderStatus: String(r.order_status) as OrderStatus,
    paymentStatus: String(r.payment_status) as PaymentStatus,
    paymentMethodId: toOptStr(r.payment_method_id),
    paymentMethodName: toOptStr(r.payment_method_name),
    paymentAccountInfo: toOptStr(r.payment_account_info),
    paymentQrisUrl: toOptStr(r.payment_qris_url),
    paymentProofUrl: toOptStr(r.payment_proof_url),
    createdAt: String(r.created_at),
    paidAt: toOptStr(r.paid_at),
  };
}

function rowToSalesOrder(r: Record<string, unknown>): SalesOrder {
  return {
    id: String(r.id),
    soNumber: String(r.so_number),
    soDate: String(r.so_date),
    businessLineKey: String(r.business_line_key),
    businessLineName: String(r.business_line_name),
    customerCode: toOptStr(r.customer_code),
    customerName: String(r.customer_name),
    customerEmail: String(r.customer_email ?? ''),
    customerPhone: String(r.customer_phone ?? ''),
    partnerCode: toOptStr(r.partner_code),
    partnerId: toOptStr(r.partner_id),
    partnerName: toOptStr(r.partner_name),
    resellerId: toOptStr(r.reseller_id),
    resellerCode: toOptStr(r.reseller_code),
    resellerName: toOptStr(r.reseller_name),
    source: (toOptStr(r.source) as 'manual' | 'wordpress' | 'checkout') || 'manual',
    clientName: toOptStr(r.client_name),
    wpPostId: toOptStr(r.wp_post_id),
    wpPostUrl: toOptStr(r.wp_post_url),
    wpAuthorUsername: toOptStr(r.wp_author_username),
    items: Array.isArray(r.items) ? (r.items as SalesOrderItem[]) : [],
    subtotalAmount: toNum(r.subtotal_amount, 0),
    discountAmount: toNum(r.discount_amount, 0),
    totalAmount: toNum(r.total_amount, 0),
    notes: String(r.notes ?? ''),
    status: String(r.status) as SalesOrderStatus,
    linkedInvoiceNumber: toOptStr(r.linked_invoice_number),
    createdBy: String(r.created_by ?? ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at ?? r.created_at),
  };
}

function rowToSalesInvoice(r: Record<string, unknown>): SalesInvoice {
  return {
    id: String(r.id),
    invoiceNumber: String(r.invoice_number),
    invoiceDate: String(r.invoice_date),
    dueDate: String(r.due_date ?? ''),
    soId: String(r.so_id ?? ''),
    soNumber: String(r.so_number ?? ''),
    soDate: String(r.so_date ?? ''),
    businessLineKey: String(r.business_line_key),
    businessLineName: String(r.business_line_name),
    customerCode: toOptStr(r.customer_code),
    customerName: String(r.customer_name),
    customerEmail: String(r.customer_email ?? ''),
    customerPhone: String(r.customer_phone ?? ''),
    customerAddress: toOptStr(r.customer_address),
    partnerCode: toOptStr(r.partner_code),
    partnerId: toOptStr(r.partner_id),
    partnerName: toOptStr(r.partner_name),
    resellerId: toOptStr(r.reseller_id),
    resellerCode: toOptStr(r.reseller_code),
    resellerName: toOptStr(r.reseller_name),
    source: (toOptStr(r.source) as 'manual' | 'wordpress' | 'checkout') || 'manual',
    clientName: toOptStr(r.client_name),
    wpPostId: toOptStr(r.wp_post_id),
    wpPostUrl: toOptStr(r.wp_post_url),
    wpAuthorUsername: toOptStr(r.wp_author_username),
    items: Array.isArray(r.items) ? (r.items as SalesOrderItem[]) : [],
    subtotalAmount: toNum(r.subtotal_amount, 0),
    discountAmount: toNum(r.discount_amount, 0),
    totalAmount: toNum(r.total_amount, 0),
    notes: String(r.notes ?? ''),
    paymentStatus: String(r.payment_status) as PaymentStatus,
    paidAmount: toNum(r.paid_amount, 0),
    remainingAmount: toNum(r.remaining_amount, 0),
    linkedOrderId: toOptStr(r.linked_order_id),
    canceledAt: toOptStr(r.canceled_at),
    canceledBy: toOptStr(r.canceled_by),
    cancelReason: toOptStr(r.cancel_reason),
    restockedItems: Array.isArray(r.restocked_items)
      ? (r.restocked_items as SalesInvoiceRestockItem[])
      : undefined,
    createdBy: String(r.created_by ?? ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at ?? r.created_at),
    paidAt: toOptStr(r.paid_at),
  };
}

function rowToInvoicePayment(r: Record<string, unknown>): InvoicePaymentRecord {
  return {
    id: String(r.id),
    paymentNumber: String(r.payment_number),
    paymentDate: String(r.payment_date),
    invoiceId: String(r.invoice_id ?? ''),
    invoiceNumber: String(r.invoice_number ?? ''),
    soNumber: String(r.so_number ?? ''),
    customerCode: toOptStr(r.customer_code),
    customerName: String(r.customer_name ?? ''),
    customerEmail: String(r.customer_email ?? ''),
    customerPhone: String(r.customer_phone ?? ''),
    businessLineName: String(r.business_line_name ?? ''),
    paymentType: (toOptStr(r.payment_type) as PaymentSchemeType) || 'lunas',
    paymentMethod: String(r.payment_method ?? ''),
    amount: toNum(r.amount, 0),
    previousPaidAmount: toNum(r.previous_paid_amount, 0),
    totalPaidAfter: toNum(r.total_paid_after, 0),
    remainingAfter: toNum(r.remaining_after, 0),
    notes: String(r.notes ?? ''),
    receivedBy: String(r.received_by ?? ''),
    status:
      r.status === 'pending' || r.status === 'rejected' || r.status === 'approved'
        ? r.status
        : 'approved',
    proofUrl: toOptStr(r.proof_url),
    submittedBy: toOptStr(r.submitted_by),
    approvedBy: toOptStr(r.approved_by),
    approvedAt: toOptStr(r.approved_at),
    rejectionReason: toOptStr(r.rejection_reason),
    createdAt: String(r.created_at),
  };
}

function rowToCost(r: Record<string, unknown>): CostEntry {
  return {
    id: String(r.id),
    businessLineId: String(r.business_line_id ?? ''),
    businessLineKey: String(r.business_line_key),
    businessLineName: String(r.business_line_name),
    orderId: toOptStr(r.order_id),
    invoiceNumber: toOptStr(r.invoice_number),
    category: String(r.category) as CostCategory,
    title: String(r.title),
    amount: toNum(r.amount, 0),
    expenseDate: String(r.expense_date),
    notes: String(r.notes ?? ''),
    cashBankAccountId: toOptStr(r.cash_bank_account_id),
    cashBankAccountName: toOptStr(r.cash_bank_account_name),
    proofUrl: toOptStr(r.proof_url),
    recordedBy: String(r.recorded_by ?? ''),
    createdAt: String(r.created_at),
  };
}

function rowToExpenseTx(r: Record<string, unknown>): ExpenseTransaction {
  return {
    id: String(r.id),
    code: String(r.code),
    transactionDate: String(r.transaction_date),
    status: (toOptStr(r.status) as ExpenseStatus) || 'pending',
    totalAmount: toNum(r.total_amount, 0),
    items: Array.isArray(r.items) ? (r.items as ExpenseItem[]) : [],
    notes: toOptStr(r.notes),
    recordedBy: String(r.recorded_by ?? ''),
    approvedBy: toOptStr(r.approved_by),
    approvedAt: toOptStr(r.approved_at),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at ?? r.created_at),
  };
}

function rowToCommission(r: Record<string, unknown>): CommissionRecord {
  return {
    id: String(r.id),
    partnerId: String(r.partner_id),
    partnerName: String(r.partner_name ?? ''),
    partnerCode: String(r.partner_code ?? ''),
    resellerId: toOptStr(r.reseller_id),
    resellerCode: toOptStr(r.reseller_code),
    resellerName: toOptStr(r.reseller_name),
    orderId: String(r.order_id ?? ''),
    invoiceNumber: String(r.invoice_number ?? ''),
    businessLineName: String(r.business_line_name ?? ''),
    productName: String(r.product_name ?? ''),
    orderTotal: toNum(r.order_total, 0),
    commissionPct: toNum(r.commission_pct, 0),
    commissionAmount: toNum(r.commission_amount, 0),
    status: (toOptStr(r.status) as CommissionStatus) || 'pending',
    createdAt: String(r.created_at),
    paidAt: toOptStr(r.paid_at),
  };
}

function rowToSalesTarget(r: Record<string, unknown>): SalesTarget {
  return {
    id: String(r.id),
    periodMonth: String(r.period_month),
    businessLineKey: String(r.business_line_key),
    businessLineName: String(r.business_line_name),
    targetRevenue: toNum(r.target_revenue, 0),
    targetOrders: toNum(r.target_orders, 0),
    notes: toOptStr(r.notes),
    updatedBy: String(r.updated_by ?? ''),
    updatedAt: String(r.updated_at ?? new Date().toISOString()),
  };
}

function rowToMedia(r: Record<string, unknown>): MediaAsset {
  const provider = String(r.storage_provider);
  return {
    id: String(r.id),
    fileName: String(r.file_name),
    originalName: String(r.original_name ?? ''),
    mimeType: String(r.mime_type ?? 'application/octet-stream'),
    sizeBytes: toNum(r.size_bytes, 0),
    url: String(r.url),
    storageProvider:
      provider === 'r2' || provider === 'supabase_storage' ? provider : 'local',
    scope: (toOptStr(r.scope) as MediaAsset['scope']) || 'product',
    uploadedBy: String(r.uploaded_by ?? ''),
    createdAt: String(r.created_at),
  };
}

function rowToNotification(r: Record<string, unknown>): NotificationLog {
  return {
    id: String(r.id),
    recipientPhone: String(r.recipient_phone ?? ''),
    recipientName: String(r.recipient_name ?? ''),
    eventType: String(r.event_type) as NotificationLog['eventType'],
    invoiceNumber: toOptStr(r.invoice_number),
    message: String(r.message ?? ''),
    deliveryMode:
      r.delivery_mode === 'fonnte_live' ? 'fonnte_live' : 'simulasi',
    status:
      r.status === 'sent' || r.status === 'failed' ? r.status : 'simulated',
    providerResponse: String(r.provider_response ?? ''),
    createdAt: String(r.created_at),
  };
}

// ── Public Sync API ─────────────────────────────────────────────────────────

export interface SyncCache {
  signatures: Map<string, string>;
  ids: Map<string, Set<string>>;
}

export function createSyncCache(): SyncCache {
  return {
    signatures: new Map<string, string>(),
    ids: new Map<string, Set<string>>(),
  };
}

interface TableSpec {
  table: string;
  conflictColumn: string;
  rows: Record<string, unknown>[];
  trackIds: boolean;
}

function buildTableSpecs(state: StoreState): TableSpec[] {
  const settingsRows: Record<string, unknown>[] = [
    {
      key: 'counters',
      value: {
        invoiceCounter: state.invoiceCounter,
        soCounter: state.soCounter,
        salesInvoiceCounter: state.salesInvoiceCounter,
        paymentCounter: state.paymentCounter,
        cashBankCounter: state.cashBankCounter,
        productCategoryCounter: state.productCategoryCounter,
        expenseCategoryCounter: state.expenseCategoryCounter ?? 1,
        expenseActivityCounter: state.expenseActivityCounter ?? 1,
      },
      updated_at: new Date().toISOString(),
    },
  ];
  if (Array.isArray(state.expenseCategories)) {
    settingsRows.push({
      key: 'expense_categories',
      value: state.expenseCategories,
      updated_at: new Date().toISOString(),
    });
  }
  if (Array.isArray(state.expenseActivities)) {
    settingsRows.push({
      key: 'expense_activities',
      value: state.expenseActivities,
      updated_at: new Date().toISOString(),
    });
  }
  if (Array.isArray(state.vouchers)) {
    settingsRows.push({
      key: 'vouchers',
      value: state.vouchers,
      updated_at: new Date().toISOString(),
    });
  }
  if (Array.isArray(state.commissionPayouts)) {
    settingsRows.push({
      key: 'commission_payouts',
      value: state.commissionPayouts,
      updated_at: new Date().toISOString(),
    });
  }
  if (state.homepageMedia) {
    settingsRows.push({
      key: 'homepage_media',
      value: state.homepageMedia,
      updated_at: state.homepageMedia.updatedAt || new Date().toISOString(),
    });
  }
  if (state.businessSettings) {
    settingsRows.push({
      key: 'business_settings',
      value: state.businessSettings,
      updated_at: state.businessSettings.updatedAt || new Date().toISOString(),
    });
  }
  const userGroupMeta: Record<
    string,
    {
      role: UserRole;
      isGroupLeader?: boolean;
      parentPartnerCode?: string;
      parentPartnerId?: string;
      resellerCashbackPct?: number;
    }
  > = {};
  for (const u of state.users || []) {
    if (
      u.role === 'partner_group' ||
      u.isGroupLeader ||
      u.parentPartnerCode ||
      u.parentPartnerId ||
      (typeof u.resellerCashbackPct === 'number' && u.resellerCashbackPct > 0)
    ) {
      userGroupMeta[u.id] = {
        role: u.role,
        isGroupLeader: u.isGroupLeader,
        parentPartnerCode: u.parentPartnerCode,
        parentPartnerId: u.parentPartnerId,
        resellerCashbackPct: u.resellerCashbackPct,
      };
    }
  }
  const resellerOrderMeta: Record<
    string,
    {
      resellerId?: string;
      resellerCode?: string;
      resellerName?: string;
      savingMode?: CommissionSavingMode;
      payoutRequestId?: string;
      sourceCommissionPayoutId?: string;
    }
  > = {};
  for (const o of state.orders || []) {
    if (o.resellerId || o.resellerCode || o.resellerName) {
      resellerOrderMeta[o.id] = {
        resellerId: o.resellerId,
        resellerCode: o.resellerCode,
        resellerName: o.resellerName,
      };
    }
  }
  for (const so of state.salesOrders || []) {
    if (so.resellerId || so.resellerCode || so.resellerName) {
      resellerOrderMeta[so.id] = {
        resellerId: so.resellerId,
        resellerCode: so.resellerCode,
        resellerName: so.resellerName,
      };
    }
  }
  for (const inv of state.salesInvoices || []) {
    if (inv.resellerId || inv.resellerCode || inv.resellerName) {
      resellerOrderMeta[inv.id] = {
        resellerId: inv.resellerId,
        resellerCode: inv.resellerCode,
        resellerName: inv.resellerName,
      };
    }
  }
  for (const cm of state.commissions || []) {
    if (cm.resellerId || cm.resellerCode || cm.resellerName || cm.savingMode || cm.payoutRequestId) {
      resellerOrderMeta[cm.id] = {
        resellerId: cm.resellerId,
        resellerCode: cm.resellerCode,
        resellerName: cm.resellerName,
        savingMode: cm.savingMode,
        payoutRequestId: cm.payoutRequestId,
      };
    }
  }
  for (const tx of state.expenseTransactions || []) {
    if (tx.sourceCommissionPayoutId) {
      resellerOrderMeta[tx.id] = {
        sourceCommissionPayoutId: tx.sourceCommissionPayoutId,
      };
    }
  }
  settingsRows.push({
    key: 'partner_group_meta',
    value: { users: userGroupMeta, records: resellerOrderMeta },
    updated_at: new Date().toISOString(),
  });

  return [
    {
      table: 'mcd_business_lines',
      conflictColumn: 'id',
      rows: (state.businessLines || []).map(mapBusinessLineToRow),
      trackIds: true,
    },
    {
      table: 'mcd_product_categories',
      conflictColumn: 'id',
      rows: (state.productCategories || []).map(mapCategoryToRow),
      trackIds: true,
    },
    {
      table: 'mcd_products',
      conflictColumn: 'id',
      rows: (state.products || []).map(mapProductToRow),
      trackIds: true,
    },
    {
      table: 'mcd_users',
      conflictColumn: 'id',
      rows: (state.users || []).map(mapUserToRow),
      trackIds: true,
    },
    {
      table: 'mcd_cash_bank_accounts',
      conflictColumn: 'id',
      rows: (state.cashBankAccounts || []).map(mapCashBankToRow),
      trackIds: true,
    },
    {
      table: 'mcd_orders',
      conflictColumn: 'id',
      rows: (state.orders || []).map(mapOrderToRow),
      trackIds: true,
    },
    {
      table: 'mcd_sales_orders',
      conflictColumn: 'id',
      rows: (state.salesOrders || []).map(mapSalesOrderToRow),
      trackIds: true,
    },
    {
      table: 'mcd_sales_invoices',
      conflictColumn: 'id',
      rows: (state.salesInvoices || []).map(mapSalesInvoiceToRow),
      trackIds: true,
    },
    {
      table: 'mcd_invoice_payments',
      conflictColumn: 'id',
      rows: (state.invoicePayments || []).map(mapInvoicePaymentToRow),
      trackIds: true,
    },
    {
      table: 'mcd_costs',
      conflictColumn: 'id',
      rows: (state.costs || []).map(mapCostToRow),
      trackIds: true,
    },
    {
      table: 'mcd_expense_transactions',
      conflictColumn: 'id',
      rows: (state.expenseTransactions || []).map(mapExpenseTxToRow),
      trackIds: true,
    },
    {
      table: 'mcd_commissions',
      conflictColumn: 'id',
      rows: (state.commissions || []).map(mapCommissionToRow),
      trackIds: true,
    },
    {
      table: 'mcd_sales_targets',
      conflictColumn: 'id',
      rows: (state.salesTargets || []).map(mapSalesTargetToRow),
      trackIds: true,
    },
    {
      table: 'mcd_media_assets',
      conflictColumn: 'id',
      rows: (state.media || []).map(mapMediaToRow),
      trackIds: true,
    },
    {
      table: 'mcd_notifications',
      conflictColumn: 'id',
      rows: (state.notifications || []).map(mapNotificationToRow),
      trackIds: true,
    },
    {
      table: 'mcd_app_settings',
      conflictColumn: 'key',
      rows: settingsRows,
      trackIds: false,
    },
  ];
}

export function primeSyncCacheFromState(cache: SyncCache, state: StoreState): void {
  const specs = buildTableSpecs(state);
  for (const spec of specs) {
    const signatureRows =
      spec.table === 'mcd_business_lines' || spec.table === 'mcd_app_settings'
        ? spec.rows.map(({ updated_at: _u, ...rest }) => rest)
        : spec.rows;
    cache.signatures.set(spec.table, hashSignature(signatureRows));
    if (spec.trackIds) {
      cache.ids.set(
        spec.table,
        new Set(spec.rows.map((r) => String(r.id))),
      );
    }
  }
}

export async function syncStateToSupabaseTables(
  supabase: SupabaseClient,
  state: StoreState,
  cache?: SyncCache,
  options?: { force?: boolean; alsoWriteSnapshot?: boolean },
): Promise<{ syncedTables: string[]; totalRows: number }> {
  const force = Boolean(options?.force);
  const alsoWriteSnapshot = options?.alsoWriteSnapshot !== false;
  const specs = buildTableSpecs(state);
  const syncedTables: string[] = [];
  let totalRows = 0;

  // Delete children referencing business_lines before deleting lines only when needed
  for (const spec of specs) {
    const signatureRows =
      spec.table === 'mcd_business_lines' || spec.table === 'mcd_app_settings'
        ? spec.rows.map(({ updated_at: _u, ...rest }) => rest)
        : spec.rows;
    const nextSig = hashSignature(signatureRows);
    const prevSig = cache?.signatures.get(spec.table);
    if (!force && prevSig === nextSig) {
      continue;
    }

    await upsertInChunks(supabase, spec.table, spec.rows, spec.conflictColumn);

    if (spec.trackIds) {
      const keepIds = new Set(spec.rows.map((r) => String(r.id)));
      const knownIds = force ? undefined : cache?.ids.get(spec.table);
      await deleteMissingIds(supabase, spec.table, keepIds, knownIds);
      cache?.ids.set(spec.table, keepIds);
    }

    cache?.signatures.set(spec.table, nextSig);
    syncedTables.push(spec.table);
    totalRows += spec.rows.length;
  }

  if (alsoWriteSnapshot && (force || syncedTables.length > 0)) {
    const { error } = await supabase
      .from('mcd_state_snapshot')
      .upsert(
        {
          id: 'primary',
          payload: state,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
    assertNoError(error, 'upsert mcd_state_snapshot');
  }

  return { syncedTables, totalRows };
}

export async function loadStateFromSupabaseTables(
  supabase: SupabaseClient,
): Promise<{ hasData: boolean; state: StoreState | null; missingSchema: boolean }> {
  try {
    const [
      businessLines,
      productCategories,
      products,
      users,
      cashBankAccounts,
      orders,
      salesOrders,
      salesInvoices,
      invoicePayments,
      costs,
      expenseTransactions,
      commissions,
      salesTargets,
      media,
      notifications,
      appSettings,
    ] = await Promise.all([
      fetchAllRows(supabase, 'mcd_business_lines'),
      fetchAllRows(supabase, 'mcd_product_categories'),
      fetchAllRows(supabase, 'mcd_products'),
      fetchAllRows(supabase, 'mcd_users'),
      fetchAllRows(supabase, 'mcd_cash_bank_accounts'),
      fetchAllRows(supabase, 'mcd_orders'),
      fetchAllRows(supabase, 'mcd_sales_orders'),
      fetchAllRows(supabase, 'mcd_sales_invoices'),
      fetchAllRows(supabase, 'mcd_invoice_payments'),
      fetchAllRows(supabase, 'mcd_costs'),
      fetchAllRows(supabase, 'mcd_expense_transactions'),
      fetchAllRows(supabase, 'mcd_commissions'),
      fetchAllRows(supabase, 'mcd_sales_targets'),
      fetchAllRows(supabase, 'mcd_media_assets'),
      fetchAllRows(supabase, 'mcd_notifications'),
      fetchAllRows(supabase, 'mcd_app_settings'),
    ]);

    const hasData =
      users.length > 0 || businessLines.length > 0 || products.length > 0;
    if (!hasData) {
      return { hasData: false, state: null, missingSchema: false };
    }

    const settingsMap = new Map<string, unknown>();
    for (const row of appSettings) {
      settingsMap.set(String(row.key), row.value);
    }
    const counters = (settingsMap.get('counters') as Record<string, unknown>) || {};
    const homepageMedia = settingsMap.get('homepage_media') as
      | HomepageMediaSettings
      | undefined;
    const businessSettings = settingsMap.get('business_settings') as
      | BusinessSettings
      | undefined;
    const rawExpenseCategories = settingsMap.get('expense_categories');
    const rawExpenseActivities = settingsMap.get('expense_activities');
    const rawVouchers = settingsMap.get('vouchers');
    const expenseCategories = Array.isArray(rawExpenseCategories)
      ? (rawExpenseCategories as ExpenseCategoryRecord[])
      : undefined;
    const expenseActivities = Array.isArray(rawExpenseActivities)
      ? (rawExpenseActivities as ExpenseActivityRecord[])
      : undefined;
    const vouchers = Array.isArray(rawVouchers)
      ? (rawVouchers as VoucherRecord[])
      : [];

    const rawCommissionPayouts = settingsMap.get('commission_payouts');
    const commissionPayouts = Array.isArray(rawCommissionPayouts)
      ? (rawCommissionPayouts as CommissionPayoutRequest[])
      : [];

    const rawPartnerGroupMeta = settingsMap.get('partner_group_meta') as
      | {
          users?: Record<
            string,
            {
              role?: UserRole;
              isGroupLeader?: boolean;
              parentPartnerCode?: string;
              parentPartnerId?: string;
              resellerCashbackPct?: number;
            }
          >;
          records?: Record<
            string,
            {
              resellerId?: string;
              resellerCode?: string;
              resellerName?: string;
              savingMode?: CommissionSavingMode;
              payoutRequestId?: string;
              sourceCommissionPayoutId?: string;
            }
          >;
        }
      | undefined;

    const mappedUsers = users.map(rowToUser).map((u) => {
      const meta = rawPartnerGroupMeta?.users?.[u.id];
      if (!meta) return u;
      return {
        ...u,
        role: meta.role === 'partner_group' ? 'partner_group' : u.role,
        isGroupLeader: meta.isGroupLeader ?? u.isGroupLeader,
        parentPartnerCode: u.parentPartnerCode || meta.parentPartnerCode,
        parentPartnerId: u.parentPartnerId || meta.parentPartnerId,
        resellerCashbackPct:
          typeof u.resellerCashbackPct === 'number' && u.resellerCashbackPct > 0
            ? u.resellerCashbackPct
            : meta.resellerCashbackPct ?? u.resellerCashbackPct,
      };
    });

    const mergeResellerMeta = <
      T extends { id: string; resellerId?: string; resellerCode?: string; resellerName?: string },
    >(
      item: T,
    ): T => {
      const meta = rawPartnerGroupMeta?.records?.[item.id];
      if (!meta) return item;
      return {
        ...item,
        resellerId: item.resellerId || meta.resellerId,
        resellerCode: item.resellerCode || meta.resellerCode,
        resellerName: item.resellerName || meta.resellerName,
        ...(meta.savingMode ? { savingMode: meta.savingMode } : {}),
        ...(meta.payoutRequestId ? { payoutRequestId: meta.payoutRequestId } : {}),
      };
    };

    const loadedState: StoreState = {
      businessLines: businessLines.map(rowToBusinessLine),
      productCategories: productCategories.map(rowToCategory),
      products: products.map(rowToProduct),
      users: mappedUsers,
      orders: orders.map(rowToOrder).map(mergeResellerMeta),
      salesOrders: salesOrders.map(rowToSalesOrder).map(mergeResellerMeta),
      salesInvoices: salesInvoices.map(rowToSalesInvoice).map(mergeResellerMeta),
      invoicePayments: invoicePayments.map(rowToInvoicePayment),
      cashBankAccounts: cashBankAccounts.map(rowToCashBank),
      costs: costs.map(rowToCost),
      expenseCategories,
      expenseActivities,
      vouchers,
      expenseTransactions: expenseTransactions.map(rowToExpenseTx).map((tx) => {
        const meta = rawPartnerGroupMeta?.records?.[tx.id];
        return meta?.sourceCommissionPayoutId
          ? { ...tx, sourceCommissionPayoutId: meta.sourceCommissionPayoutId }
          : tx;
      }),
      commissions: commissions.map(rowToCommission).map(mergeResellerMeta),
      commissionPayouts,
      salesTargets: salesTargets.map(rowToSalesTarget),
      media: media.map(rowToMedia),
      notifications: notifications.map(rowToNotification),
      invoiceCounter: Math.max(1, toNum(counters.invoiceCounter, orders.length + 1)),
      soCounter: Math.max(1, toNum(counters.soCounter, salesOrders.length + 1)),
      salesInvoiceCounter: Math.max(
        1,
        toNum(counters.salesInvoiceCounter, salesInvoices.length + 1),
      ),
      paymentCounter: Math.max(
        1,
        toNum(counters.paymentCounter, invoicePayments.length + 1),
      ),
      cashBankCounter: Math.max(
        1,
        toNum(counters.cashBankCounter, cashBankAccounts.length + 1),
      ),
      productCategoryCounter: Math.max(
        1,
        toNum(counters.productCategoryCounter, productCategories.length + 1),
      ),
      expenseCategoryCounter: toOptNum(counters.expenseCategoryCounter),
      expenseActivityCounter: toOptNum(counters.expenseActivityCounter),
      homepageMedia,
      businessSettings,
    };

    return { hasData: true, state: loadedState, missingSchema: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const missingSchema =
      msg.includes('PGRST205') ||
      msg.includes('42P01') ||
      msg.toLowerCase().includes('could not find the table') ||
      msg.toLowerCase().includes('does not exist');
    if (missingSchema) {
      return { hasData: false, state: null, missingSchema: true };
    }
    throw err;
  }
}

export async function loadSnapshotFallback(
  supabase: SupabaseClient,
): Promise<StoreState | null> {
  const { data, error } = await supabase
    .from('mcd_state_snapshot')
    .select('payload')
    .eq('id', 'primary')
    .maybeSingle();
  assertNoError(error, 'select mcd_state_snapshot');
  if (!data || !data.payload) return null;
  return data.payload as StoreState;
}
