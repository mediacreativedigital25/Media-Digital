export type UserRole = 'super_admin' | 'admin' | 'partner_group' | 'partner' | 'client';

export type BusinessLineKey = string;

export interface UserAddress {
  provinceId: string;
  provinceName: string;
  regencyId: string;
  regencyName: string;
  districtId: string;
  districtName: string;
  villageId: string;
  villageName: string;
  postalCode: string;
  streetAddress: string;
}

export type DiscountType = 'none' | 'percentage' | 'fixed' | 'tiered_percentage';

export interface UserDiscountRule {
  type: DiscountType;
  value: number;
  minOrderAmount?: number;
  maxDiscountAmount?: number;
}

export type UserMarketDiscountMap = Record<string, UserDiscountRule>;

export type OrderStatus =
  | 'menunggu_bayar'
  | 'verifikasi_bayar'
  | 'diproses'
  | 'selesai'
  | 'dibatalkan';

export type PaymentStatus = 'unpaid' | 'submitted' | 'dp' | 'cicil' | 'paid' | 'refunded' | 'void';

export type PaymentSchemeType = 'dp' | 'cicil' | 'lunas';

export type CashBankAccountType = 'bank' | 'ewallet' | 'qris' | 'cash' | 'virtual_account';

export interface CashBankAccount {
  id: string;
  code: string;
  name: string;
  accountType: CashBankAccountType;
  bankName: string;
  bankLogoSlug?: string;
  accountNumber: string;
  accountHolder: string;
  instructions?: string;
  qrisImageUrl?: string;
  balance?: number;
  showInDashboard: boolean;
  showInCatalog: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CommissionStatus = 'pending' | 'approved' | 'paid';

export type CommissionSavingMode = 'saved' | 'withdraw_requested' | 'paid';

export type CommissionPayoutStatus = 'pending' | 'approved' | 'rejected';

export type CostCategory = string;

export interface ExpenseCategoryRecord {
  id: string;
  code: string;
  key: string;
  name: string;
  description: string;
  requiresVehicleDetails?: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseActivityRecord {
  id: string;
  code: string;
  title: string;
  categoryKey: string;
  categoryName: string;
  hint: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessLine {
  id: string;
  key: BusinessLineKey;
  name: string;
  tagline: string;
  invoicePrefix: string;
  targetMarginPct: number;
  description: string;
  logoUrl?: string;
}

export type ProductBillingScheme = 'one_time' | 'monthly' | 'yearly';

export interface Product {
  id: string;
  businessLineId: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  name: string;
  slug: string;
  category: string;
  price: number;
  baseCost: number;
  partnerCommissionPct: number;
  deliveryDays: string;
  summary: string;
  features: string[];
  thumbnailUrl: string;
  galleryUrls?: string[];
  demoUrl?: string;
  demoUsername?: string;
  demoPassword?: string;
  billingScheme?: ProductBillingScheme;
  sku?: string;
  trackStock?: boolean;
  stock?: number;
  isActive: boolean;
  createdAt: string;
}

export interface ProductCategory {
  id: string;
  code: string;
  name: string;
  slug: string;
  businessLineKey?: BusinessLineKey;
  description: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  userCode: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  birthPlace?: string;
  birthDate?: string;
  address?: UserAddress;
  marketBusinessLineKeys?: BusinessLineKey[];
  discountSetting?: UserDiscountRule;
  marketDiscounts?: UserMarketDiscountMap;
  partnerCode?: string;
  commissionRatePct?: number;
  isGroupLeader?: boolean;
  parentPartnerCode?: string;
  parentPartnerId?: string;
  resellerCashbackPct?: number;
  isActive: boolean;
  createdAt: string;
}

export interface OrderLineItem {
  productId: string;
  productName: string;
  businessLineId: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
  baseCost?: number;
}

export interface OrderRecord {
  id: string;
  invoiceNumber: string;
  businessLineId: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  productId: string;
  productName: string;
  items?: OrderLineItem[];
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  clientUserId?: string;
  partnerCode?: string;
  partnerId?: string;
  partnerName?: string;
  resellerId?: string;
  resellerCode?: string;
  resellerName?: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  voucherCode?: string;
  voucherDiscountAmount?: number;
  totalAmount: number;
  estimatedCost: number;
  commissionAmount: number;
  notes: string;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethodId?: string;
  paymentMethodName?: string;
  paymentAccountInfo?: string;
  paymentQrisUrl?: string;
  paymentProofUrl?: string;
  createdAt: string;
  paidAt?: string;
}

export interface CostEntry {
  id: string;
  businessLineId: string;
  businessLineKey: BusinessLineKey | 'holding';
  businessLineName: string;
  orderId?: string;
  invoiceNumber?: string;
  category: CostCategory;
  title: string;
  amount: number;
  expenseDate: string;
  notes: string;
  cashBankAccountId?: string;
  cashBankAccountName?: string;
  proofUrl?: string;
  recordedBy: string;
  createdAt: string;
}

export type ExpenseStatus = 'pending' | 'approved' | 'rejected';

export interface ExpenseItem {
  id: string;
  userName: string;
  category: CostCategory;
  activity: string;
  businessLineKey: BusinessLineKey | 'holding';
  businessLineName: string;
  cashBankAccountId?: string;
  cashBankAccountName?: string;
  amount: number;
  notes: string;
  purchaseDate?: string;
  vehiclePlate?: string;
  fuelLiters?: number;
  proofUrl?: string;
}

export interface ExpenseTransaction {
  id: string;
  code: string;
  transactionDate: string;
  status: ExpenseStatus;
  totalAmount: number;
  items: ExpenseItem[];
  notes?: string;
  recordedBy: string;
  approvedBy?: string;
  approvedAt?: string;
  sourceCommissionPayoutId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommissionRecord {
  id: string;
  partnerId: string;
  partnerName: string;
  partnerCode: string;
  resellerId?: string;
  resellerCode?: string;
  resellerName?: string;
  orderId: string;
  invoiceNumber: string;
  businessLineName: string;
  productName: string;
  orderTotal: number;
  commissionPct: number;
  commissionAmount: number;
  status: CommissionStatus;
  savingMode?: CommissionSavingMode;
  payoutRequestId?: string;
  createdAt: string;
  paidAt?: string;
}

export interface CommissionPayoutRequest {
  id: string;
  requestNumber: string;
  partnerId: string;
  partnerName: string;
  partnerCode: string;
  commissionIds: string[];
  amount: number;
  payoutType: 'withdraw' | 'save';
  bankAccountInfo?: string;
  notes?: string;
  status: CommissionPayoutStatus;
  cashBankAccountId?: string;
  cashBankAccountName?: string;
  transferProofUrl?: string;
  expenseTransactionId?: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  fileName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  storageProvider: 'r2' | 'supabase_storage' | 'local';
  scope: 'product' | 'payment_proof' | 'brand';
  uploadedBy: string;
  createdAt: string;
}

export interface NotificationLog {
  id: string;
  recipientPhone: string;
  recipientName: string;
  eventType: 'order_created' | 'payment_submitted' | 'payment_verified' | 'order_completed' | 'manual_test';
  invoiceNumber?: string;
  message: string;
  deliveryMode: 'fonnte_live' | 'simulasi';
  status: 'sent' | 'failed' | 'simulated';
  providerResponse: string;
  createdAt: string;
}

export interface BusinessLineFinanceSummary {
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  totalOrders: number;
  paidOrders: number;
  grossRevenue: number;
  pendingRevenue: number;
  directCost: number;
  operationalCost: number;
  partnerCommission: number;
  netProfit: number;
  marginPct: number;
}

export interface FinanceReport {
  monthFilter: string;
  holdingSummary: {
    grossRevenue: number;
    pendingRevenue: number;
    totalCosts: number;
    totalCommissions: number;
    holdingOverhead: number;
    netProfit: number;
    marginPct: number;
  };
  byBusinessLine: BusinessLineFinanceSummary[];
  monthlySeries: Array<{
    month: string;
    label: string;
    revenue: number;
    cost: number;
    profit: number;
  }>;
}

export interface IntegrationStatus {
  supabaseConfigured: boolean;
  supabaseStorageConfigured?: boolean;
  supabaseStorageBucket?: string;
  supabaseSyncMode?: 'relational' | 'snapshot' | 'local_store';
  requireSupabase?: boolean;
  sessionSecretConfigured?: boolean;
  localMediaCount?: number;
  r2Configured: boolean;
  fonnteConfigured: boolean;
  wordpressWebhookConfigured?: boolean;
  activeDatabaseMode: 'supabase' | 'local_store';
  activeMediaMode: 'cloudflare_r2' | 'supabase_storage' | 'local_uploads';
  activeNotificationMode: 'fonnte_live' | 'simulasi';
}

export type SalesOrderStatus = 'pending' | 'confirmed' | 'invoiced' | 'completed' | 'cancelled';

export interface SalesOrderItem {
  productId: string;
  productName: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  qty: number;
  unitPrice: number;
  subtotal: number;
}

export interface SalesOrder {
  id: string;
  soNumber: string;
  soDate: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  customerCode?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  partnerCode?: string;
  partnerId?: string;
  partnerName?: string;
  resellerId?: string;
  resellerCode?: string;
  resellerName?: string;
  source?: 'manual' | 'wordpress' | 'checkout';
  clientName?: string;
  wpPostId?: string;
  wpPostUrl?: string;
  wpAuthorUsername?: string;
  items: SalesOrderItem[];
  subtotalAmount: number;
  discountAmount: number;
  voucherCode?: string;
  voucherDiscountAmount?: number;
  totalAmount: number;
  notes: string;
  status: SalesOrderStatus;
  linkedInvoiceNumber?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalesInvoiceRestockItem {
  productId: string;
  productName: string;
  sku?: string;
  qty: number;
}

export interface SalesInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  soId: string;
  soNumber: string;
  soDate: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  customerCode?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress?: string;
  partnerCode?: string;
  partnerId?: string;
  partnerName?: string;
  resellerId?: string;
  resellerCode?: string;
  resellerName?: string;
  source?: 'manual' | 'wordpress' | 'checkout';
  clientName?: string;
  wpPostId?: string;
  wpPostUrl?: string;
  wpAuthorUsername?: string;
  items: SalesOrderItem[];
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  notes: string;
  paymentStatus: PaymentStatus;
  paidAmount?: number;
  remainingAmount?: number;
  linkedOrderId?: string;
  canceledAt?: string;
  canceledBy?: string;
  cancelReason?: string;
  restockedItems?: SalesInvoiceRestockItem[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
}

export type InvoicePaymentStatus = 'pending' | 'approved' | 'rejected';

export interface InvoicePaymentRecord {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  invoiceId: string;
  invoiceNumber: string;
  soNumber: string;
  customerCode?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  businessLineName: string;
  paymentType: PaymentSchemeType;
  paymentMethod: string;
  amount: number;
  previousPaidAmount: number;
  totalPaidAfter: number;
  remainingAfter: number;
  notes: string;
  receivedBy: string;
  status?: InvoicePaymentStatus;
  proofUrl?: string;
  submittedBy?: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface SalesTarget {
  id: string;
  periodMonth: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  targetRevenue: number;
  targetOrders: number;
  notes?: string;
  updatedBy: string;
  updatedAt: string;
}

export interface HomepageMediaSettings {
  heroImageUrl: string;
  queinviteImageUrl: string;
  guestlyImageUrl: string;
  webappImageUrl: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface BusinessSettings {
  businessName: string;
  tagline: string;
  logoUrl?: string;
  address: string;
  whatsapp: string;
  email: string;
  website: string;
  operatingHours: string;
  taxId?: string;
  invoiceFooterNote: string;
  paymentNote: string;
  waNotifyOnInvoice: boolean;
  waNotifyOnPaymentApproved: boolean;
  waNotifyOnWpPublish: boolean;
  waInvoiceTemplate: string;
  waPaymentApprovedTemplate: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type PublicBusinessSettings = Omit<
  BusinessSettings,
  | 'waNotifyOnInvoice'
  | 'waNotifyOnPaymentApproved'
  | 'waNotifyOnWpPublish'
  | 'waInvoiceTemplate'
  | 'waPaymentApprovedTemplate'
>;

export type VoucherDiscountType = 'percent' | 'nominal';

export interface VoucherRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  discountType: VoucherDiscountType;
  discountValue: number;
  maxDiscountAmount?: number;
  minPurchaseAmount: number;
  usageLimit?: number;
  usedCount: number;
  businessLineKeys?: BusinessLineKey[];
  startDate?: string;
  endDate?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}




