import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountSettingsModal } from './components/AccountSettingsModal.tsx';
import { AuthPage } from './components/AuthPage.tsx';
import { BusinessSettingsSection } from './components/BusinessSettingsSection.tsx';
import { CashBankSection } from './components/CashBankSection.tsx';
import { CashTransactionsSection } from './components/CashTransactionsSection.tsx';
import { CatalogAdminAndOps, type ProductRouteState } from './components/CatalogAdminAndOps.tsx';
import { CheckoutPage } from './components/CheckoutPage.tsx';
import { ExpenseActivitiesSection } from './components/ExpenseActivitiesSection.tsx';
import { ExpenseCategoriesSection } from './components/ExpenseCategoriesSection.tsx';
import { ExpensesSection, type ExpenseRouteState } from './components/ExpensesSection.tsx';
import { FinancialReportSection } from './components/FinancialReportSection.tsx';
import { HomepageMediaSettingsSection } from './components/HomepageMediaSettingsSection.tsx';
import { InvoiceCancellationSection } from './components/InvoiceCancellationSection.tsx';
import { LottieSpinner } from './components/LottieSpinner.tsx';
import { MantisShell, type PortalSection } from './components/MantisShell.tsx';
import { OrdersAndCommissions } from './components/OrdersAndCommissions.tsx';
import { OverviewAndFinance } from './components/OverviewAndFinance.tsx';
import { PartnerClientDashboard } from './components/PartnerClientDashboard.tsx';
import { PartnerGroupCommissionsSection } from './components/PartnerGroupCommissionsSection.tsx';
import { PartnerSalesReportSection } from './components/PartnerSalesReportSection.tsx';
import { PaymentSection, type PaymentRouteState } from './components/PaymentSection.tsx';
import { PublicPayPage, type InitialOrderContext } from './components/PublicPayPage.tsx';
import {
  SalesInvoiceCrud,
  type SalesInvoiceRouteState,
} from './components/SalesInvoiceCrud.tsx';
import { SalesOrderCrud, type SalesOrderRouteState } from './components/SalesOrderCrud.tsx';
import {
  SalesByLineReportSection,
  type SalesByLineRouteState,
} from './components/SalesByLineReportSection.tsx';
import { SalesReportSection } from './components/SalesReportSection.tsx';
import { SoldProductsReportSection } from './components/SoldProductsReportSection.tsx';
import { StorefrontView } from './components/StorefrontView.tsx';
import { type UserRouteState } from './components/UsersManagementSection.tsx';
import { VoucherSection } from './components/VoucherSection.tsx';
import { apiFetch } from './lib/api.ts';
import {
  clearStoredCart,
  readStoredCart,
  saveStoredCart,
  type CartItem,
} from './lib/cart.ts';
import type {
  BusinessLine,
  CashBankAccount,
  CommissionPayoutRequest,
  CommissionRecord,
  CostEntry,
  ExpenseActivityRecord,
  ExpenseCategoryRecord,
  ExpenseTransaction,
  FinanceReport,
  HomepageMediaSettings,
  IntegrationStatus,
  InvoicePaymentRecord,
  MediaAsset,
  NotificationLog,
  OrderRecord,
  Product,
  ProductCategory,
  PublicBusinessSettings,
  PublicUser,
  SalesInvoice,
  SalesOrder,
  SalesTarget,
  VoucherRecord,
} from './types/domain.ts';

const AUTH_TOKEN_STORAGE_KEY = 'mcd_auth_token';

function readStoredAuthToken(): string | null {
  try {
    const persistent = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (persistent && persistent.trim()) return persistent.trim();
    const session = window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    return session && session.trim() ? session.trim() : null;
  } catch {
    return null;
  }
}

function saveStoredAuthToken(token: string, rememberMe = true): void {
  try {
    if (rememberMe) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
      window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function clearStoredAuthToken(): void {
  try {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface NavHistoryState {
  viewMode: 'storefront' | 'portal' | 'pay' | 'auth' | 'checkout';
  authTab?: 'login' | 'register';
  activeSection: PortalSection;
  salesOrderRoute: SalesOrderRouteState;
  salesInvoiceRoute?: SalesInvoiceRouteState;
  paymentRoute?: PaymentRouteState;
  productRoute?: ProductRouteState;
  expenseRoute?: ExpenseRouteState;
  salesByLineRoute?: SalesByLineRouteState;
  userRoute?: UserRouteState;
  publicInvoiceNumber?: string;
}

function getDefaultSectionForRole(_user: PublicUser): PortalSection {
  return 'overview';
}

function buildNavPath(state: NavHistoryState): string {
  if (state.viewMode === 'auth') {
    return state.authTab === 'register' ? '/auth/register' : '/auth/login';
  }
  if (state.viewMode === 'checkout') {
    return '/checkout';
  }
  if (state.viewMode === 'pay') {
    return state.publicInvoiceNumber
      ? `/pay/${encodeURIComponent(state.publicInvoiceNumber)}`
      : '/pay';
  }
  if (state.viewMode === 'storefront') {
    return state.publicInvoiceNumber
      ? `/pay/${encodeURIComponent(state.publicInvoiceNumber)}`
      : '/';
  }
  if (
    state.activeSection === 'sales_order_create' ||
    (state.activeSection === 'sales_orders' && state.salesOrderRoute.view === 'create')
  ) {
    return '/portal/sales-orders/create';
  }
  if (state.activeSection === 'sales_orders') {
    if (state.salesOrderRoute.view === 'detail' && state.salesOrderRoute.soId) {
      return `/portal/sales-orders/detail/${encodeURIComponent(state.salesOrderRoute.soId)}`;
    }
    if (state.salesOrderRoute.view === 'edit' && state.salesOrderRoute.soId) {
      return `/portal/sales-orders/edit/${encodeURIComponent(state.salesOrderRoute.soId)}`;
    }
    return '/portal/sales-orders';
  }
  if (state.activeSection === 'invoices') {
    const invRoute = state.salesInvoiceRoute ?? { view: 'list' };
    if (invRoute.view === 'create') {
      return '/portal/invoices/create';
    }
    if (invRoute.view === 'detail' && invRoute.invoiceId) {
      return `/portal/invoices/detail/${encodeURIComponent(invRoute.invoiceId)}`;
    }
    return '/portal/invoices';
  }
  if (state.activeSection === 'billing_list') {
    return '/portal/billing-list';
  }
  if (state.activeSection === 'invoice_cancellations') {
    return '/portal/invoice-cancellations';
  }
  if (state.activeSection === 'vouchers') {
    return '/portal/vouchers';
  }
  if (state.activeSection === 'receive_payment') {
    const payRoute = state.paymentRoute ?? { view: 'list' };
    if (payRoute.view === 'create') {
      return '/portal/payments/create';
    }
    if (payRoute.view === 'detail' && payRoute.paymentId) {
      return `/portal/payments/detail/${encodeURIComponent(payRoute.paymentId)}`;
    }
    return '/portal/payments';
  }
  if (state.activeSection === 'partner_group_commissions') {
    return '/portal/partner-commissions';
  }
  if (state.activeSection === 'cash_bank') {
    return '/portal/cash-bank';
  }
  if (state.activeSection === 'cash_transactions') {
    return '/portal/cash-transactions';
  }
  if (state.activeSection === 'sales_report') {
    return '/portal/sales-report';
  }
  if (state.activeSection === 'sales_by_line_report') {
    const sblRoute = state.salesByLineRoute ?? { view: 'report' };
    return sblRoute.view === 'targets'
      ? '/portal/sales-by-line-report/targets'
      : '/portal/sales-by-line-report';
  }
  if (state.activeSection === 'sold_products_report') {
    return '/portal/sold-products-report';
  }
  if (state.activeSection === 'partner_sales_report') {
    return '/portal/partner-sales-report';
  }
  if (state.activeSection === 'financial_report') {
    return '/portal/financial-report';
  }
  if (state.activeSection === 'products') {
    const prodRoute = state.productRoute ?? { view: 'list' };
    if (prodRoute.view === 'create') {
      return '/portal/products/create';
    }
    if (prodRoute.view === 'edit' && prodRoute.productId) {
      return `/portal/products/edit/${encodeURIComponent(prodRoute.productId)}`;
    }
    return '/portal/products';
  }
  if (state.activeSection === 'product_categories') {
    return '/portal/product-categories';
  }
  if (state.activeSection === 'expenses') {
    const expRoute = state.expenseRoute ?? { view: 'list' };
    if (expRoute.view === 'create') {
      return '/portal/expenses/create';
    }
    if (expRoute.view === 'edit' && expRoute.expenseId) {
      return `/portal/expenses/edit/${encodeURIComponent(expRoute.expenseId)}`;
    }
    return '/portal/expenses';
  }
  if (state.activeSection === 'expense_categories') {
    return '/portal/expense-categories';
  }
  if (state.activeSection === 'expense_activities') {
    return '/portal/expense-activities';
  }
  if (state.activeSection === 'business_settings') {
    return '/portal/business-settings';
  }
  if (state.activeSection === 'homepage_media') {
    return '/portal/homepage-media';
  }
  if (state.activeSection === 'users') {
    const uRoute = state.userRoute ?? { view: 'list' };
    if (uRoute.view === 'create') {
      return '/portal/users/create';
    }
    if (uRoute.view === 'edit' && uRoute.userId) {
      return `/portal/users/edit/${encodeURIComponent(uRoute.userId)}`;
    }
    return '/portal/users';
  }
  return `/portal/${state.activeSection}`;
}

function isSameNavState(a: NavHistoryState, b: NavHistoryState): boolean {
  const aInv = a.salesInvoiceRoute ?? { view: 'list' };
  const bInv = b.salesInvoiceRoute ?? { view: 'list' };
  const aPay = a.paymentRoute ?? { view: 'list' };
  const bPay = b.paymentRoute ?? { view: 'list' };
  const aProd = a.productRoute ?? { view: 'list' };
  const bProd = b.productRoute ?? { view: 'list' };
  const aExp = a.expenseRoute ?? { view: 'list' };
  const bExp = b.expenseRoute ?? { view: 'list' };
  const aSbl = a.salesByLineRoute ?? { view: 'report' };
  const bSbl = b.salesByLineRoute ?? { view: 'report' };
  const aUser = a.userRoute ?? { view: 'list' };
  const bUser = b.userRoute ?? { view: 'list' };
  return (
    a.viewMode === b.viewMode &&
    (a.authTab ?? 'login') === (b.authTab ?? 'login') &&
    a.activeSection === b.activeSection &&
    a.salesOrderRoute.view === b.salesOrderRoute.view &&
    (a.salesOrderRoute.soId ?? '') === (b.salesOrderRoute.soId ?? '') &&
    aInv.view === bInv.view &&
    (aInv.invoiceId ?? '') === (bInv.invoiceId ?? '') &&
    (aInv.preselectedSoId ?? '') === (bInv.preselectedSoId ?? '') &&
    aPay.view === bPay.view &&
    (aPay.paymentId ?? '') === (bPay.paymentId ?? '') &&
    aProd.view === bProd.view &&
    (aProd.view === 'edit' ? aProd.productId : '') ===
      (bProd.view === 'edit' ? bProd.productId : '') &&
    aExp.view === bExp.view &&
    (aExp.view === 'edit' ? aExp.expenseId : '') ===
      (bExp.view === 'edit' ? bExp.expenseId : '') &&
    aSbl.view === bSbl.view &&
    aUser.view === bUser.view &&
    (aUser.view === 'edit' ? aUser.userId : '') ===
      (bUser.view === 'edit' ? bUser.userId : '') &&
    (a.publicInvoiceNumber ?? '') === (b.publicInvoiceNumber ?? '')
  );
}

const VALID_PORTAL_SECTIONS = new Set<PortalSection>([
  'overview',
  'sales_order_create',
  'sales_orders',
  'invoices',
  'invoice_cancellations',
  'billing_list',
  'receive_payment',
  'partner_group_commissions',
  'vouchers',
  'orders',
  'products',
  'product_categories',
  'finance',
  'expenses',
  'expense_categories',
  'expense_activities',
  'cash_bank',
  'cash_transactions',
  'commissions',
  'sales_report',
  'sales_by_line_report',
  'sold_products_report',
  'partner_sales_report',
  'financial_report',
  'media',
  'notifications',
  'business_lines',
  'business_settings',
  'homepage_media',
  'users',
  'infrastructure',
]);

function parseNavFromPath(pathname: string): NavHistoryState {
  const cleaned = pathname.replace(/^\/+/, '');
  const topParts = cleaned.split('/').filter(Boolean);
  const first = (topParts[0] || '').toLowerCase();
  const second = (topParts[1] || '').toLowerCase();
  if (
    first === 'auth' ||
    first === 'login' ||
    first === 'register' ||
    first === 'daftar'
  ) {
    const isRegister =
      first === 'register' ||
      first === 'daftar' ||
      (first === 'auth' && (second === 'register' || second === 'daftar'));
    return {
      viewMode: 'auth',
      authTab: isRegister ? 'register' : 'login',
      activeSection: 'overview',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (first === 'checkout') {
    return {
      viewMode: 'checkout',
      activeSection: 'overview',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (first === 'pay' || first === 'cek-tagihan' || first === 'invoice') {
    let decodedInvoice: string | undefined;
    if (topParts[1]) {
      decodedInvoice = topParts.slice(1).join('/');
      try {
        decodedInvoice = decodeURIComponent(decodedInvoice);
      } catch {
        // keep raw segment if malformed encoding
      }
      decodedInvoice = decodedInvoice.trim() || undefined;
    }
    return {
      viewMode: 'pay',
      activeSection: 'overview',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
      publicInvoiceNumber: decodedInvoice,
    };
  }
  if (!cleaned || !cleaned.startsWith('portal/')) {
    return {
      viewMode: 'storefront',
      activeSection: 'overview',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  const parts = cleaned.slice('portal/'.length).split('/').filter(Boolean);
  const head = parts[0];
  if (head === 'sales-orders') {
    if (parts[1] === 'create') {
      return {
        viewMode: 'portal',
        activeSection: 'sales_order_create',
        salesOrderRoute: { view: 'create' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
      };
    }
    if (parts[1] === 'detail' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'sales_orders',
        salesOrderRoute: { view: 'detail', soId: decodeURIComponent(parts[2]) },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
      };
    }
    if (parts[1] === 'edit' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'sales_orders',
        salesOrderRoute: { view: 'edit', soId: decodeURIComponent(parts[2]) },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
      };
    }
    return {
      viewMode: 'portal',
      activeSection: 'sales_orders',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'invoices') {
    if (parts[1] === 'create') {
      return {
        viewMode: 'portal',
        activeSection: 'invoices',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'create' },
        paymentRoute: { view: 'list' },
      };
    }
    if (parts[1] === 'detail' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'invoices',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'detail', invoiceId: decodeURIComponent(parts[2]) },
        paymentRoute: { view: 'list' },
      };
    }
    return {
      viewMode: 'portal',
      activeSection: 'invoices',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'billing-list') {
    return {
      viewMode: 'portal',
      activeSection: 'billing_list',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'invoice-cancellations') {
    return {
      viewMode: 'portal',
      activeSection: 'invoice_cancellations',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'vouchers') {
    return {
      viewMode: 'portal',
      activeSection: 'vouchers',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'payments') {
    if (parts[1] === 'create') {
      return {
        viewMode: 'portal',
        activeSection: 'receive_payment',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'create' },
      };
    }
    if (parts[1] === 'detail' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'receive_payment',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'detail', paymentId: decodeURIComponent(parts[2]) },
      };
    }
    return {
      viewMode: 'portal',
      activeSection: 'receive_payment',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'partner-commissions') {
    return {
      viewMode: 'portal',
      activeSection: 'partner_group_commissions',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'cash-bank') {
    return {
      viewMode: 'portal',
      activeSection: 'cash_bank',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'cash-transactions') {
    return {
      viewMode: 'portal',
      activeSection: 'cash_transactions',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'sales-report') {
    return {
      viewMode: 'portal',
      activeSection: 'sales_report',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'sales-by-line-report') {
    return {
      viewMode: 'portal',
      activeSection: 'sales_by_line_report',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
      salesByLineRoute: { view: parts[1] === 'targets' ? 'targets' : 'report' },
    };
  }
  if (head === 'sold-products-report') {
    return {
      viewMode: 'portal',
      activeSection: 'sold_products_report',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'partner-sales-report') {
    return {
      viewMode: 'portal',
      activeSection: 'partner_sales_report',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'financial-report') {
    return {
      viewMode: 'portal',
      activeSection: 'financial_report',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'products') {
    if (parts[1] === 'create') {
      return {
        viewMode: 'portal',
        activeSection: 'products',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        productRoute: { view: 'create' },
      };
    }
    if (parts[1] === 'edit' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'products',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        productRoute: { view: 'edit', productId: decodeURIComponent(parts[2]) },
      };
    }
    return {
      viewMode: 'portal',
      activeSection: 'products',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
      productRoute: { view: 'list' },
    };
  }
  if (head === 'product-categories') {
    return {
      viewMode: 'portal',
      activeSection: 'product_categories',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'expenses') {
    if (parts[1] === 'create') {
      return {
        viewMode: 'portal',
        activeSection: 'expenses',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        expenseRoute: { view: 'create' },
      };
    }
    if (parts[1] === 'edit' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'expenses',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        expenseRoute: { view: 'edit', expenseId: decodeURIComponent(parts[2]) },
      };
    }
    return {
      viewMode: 'portal',
      activeSection: 'expenses',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
      expenseRoute: { view: 'list' },
    };
  }
  if (head === 'expense-categories') {
    return {
      viewMode: 'portal',
      activeSection: 'expense_categories',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'expense-activities') {
    return {
      viewMode: 'portal',
      activeSection: 'expense_activities',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'business-settings') {
    return {
      viewMode: 'portal',
      activeSection: 'business_settings',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'homepage-media') {
    return {
      viewMode: 'portal',
      activeSection: 'homepage_media',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
    };
  }
  if (head === 'users') {
    if (parts[1] === 'create') {
      return {
        viewMode: 'portal',
        activeSection: 'users',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        userRoute: { view: 'create' },
      };
    }
    if (parts[1] === 'edit' && parts[2]) {
      return {
        viewMode: 'portal',
        activeSection: 'users',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        userRoute: { view: 'edit', userId: decodeURIComponent(parts[2]) },
      };
    }
    return {
      viewMode: 'portal',
      activeSection: 'users',
      salesOrderRoute: { view: 'list' },
      salesInvoiceRoute: { view: 'list' },
      paymentRoute: { view: 'list' },
      userRoute: { view: 'list' },
    };
  }
  const section = VALID_PORTAL_SECTIONS.has(head as PortalSection)
    ? (head as PortalSection)
    : 'overview';
  return {
    viewMode: 'portal',
    activeSection: section,
    salesOrderRoute: { view: section === 'sales_order_create' ? 'create' : 'list' },
    salesInvoiceRoute: { view: 'list' },
    paymentRoute: { view: 'list' },
  };
}

export default function App() {
  const [viewMode, setViewMode] = useState<'storefront' | 'portal' | 'pay' | 'auth' | 'checkout'>('storefront');
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [authNotice, setAuthNotice] = useState<string>('');
  const [authChecking, setAuthChecking] = useState<boolean>(() => Boolean(readStoredAuthToken()));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => readStoredCart());
  const [directCheckoutItems, setDirectCheckoutItems] = useState<CartItem[] | null>(null);
  const [recentOrderContext, setRecentOrderContext] = useState<InitialOrderContext | null>(null);

  // Auth token persisted in localStorage and verified via /api/auth/me on reload
  const [authToken, setAuthToken] = useState<string | null>(() => readStoredAuthToken());
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const pendingPortalNavRef = useRef<NavHistoryState | null>(null);
  const [activeSection, setActiveSection] = useState<PortalSection>('overview');
  const [salesOrderRoute, setSalesOrderRoute] = useState<SalesOrderRouteState>({ view: 'list' });
  const [salesInvoiceRoute, setSalesInvoiceRoute] = useState<SalesInvoiceRouteState>({
    view: 'list',
  });
  const [paymentRoute, setPaymentRoute] = useState<PaymentRouteState>({ view: 'list' });
  const [productRoute, setProductRoute] = useState<ProductRouteState>({ view: 'list' });
  const [expenseRoute, setExpenseRoute] = useState<ExpenseRouteState>({ view: 'list' });
  const [salesByLineRoute, setSalesByLineRoute] = useState<SalesByLineRouteState>({
    view: 'report',
  });
  const [userRoute, setUserRoute] = useState<UserRouteState>({ view: 'list' });
  const [publicInvoiceNumber, setPublicInvoiceNumber] = useState<string | undefined>(undefined);

  // Public catalog state
  const [businessLines, setBusinessLines] = useState<BusinessLine[]>([]);
  const [publicProducts, setPublicProducts] = useState<Product[]>([]);
  const [partnerCodes, setPartnerCodes] = useState<Array<{ code: string; name: string }>>([]);
  const [publicPaymentMethods, setPublicPaymentMethods] = useState<CashBankAccount[]>([]);
  const [homepageMedia, setHomepageMedia] = useState<HomepageMediaSettings | null>(null);
  const [businessSettings, setBusinessSettings] = useState<PublicBusinessSettings | null>(null);

  // Portal operational state
  const [adminProducts, setAdminProducts] = useState<Product[]>([]);
  const [productCategories, setProductCategories] = useState<ProductCategory[]>([]);
  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [salesInvoices, setSalesInvoices] = useState<SalesInvoice[]>([]);
  const [salesTargets, setSalesTargets] = useState<SalesTarget[]>([]);
  const [invoicePayments, setInvoicePayments] = useState<InvoicePaymentRecord[]>([]);
  const [cashBankAccounts, setCashBankAccounts] = useState<CashBankAccount[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [financeReport, setFinanceReport] = useState<FinanceReport | null>(null);
  const [costs, setCosts] = useState<CostEntry[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategoryRecord[]>([]);
  const [expenseActivities, setExpenseActivities] = useState<ExpenseActivityRecord[]>([]);
  const [expenseTransactions, setExpenseTransactions] = useState<ExpenseTransaction[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [commissionPayouts, setCommissionPayouts] = useState<CommissionPayoutRequest[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [salesCustomers, setSalesCustomers] = useState<PublicUser[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);
  const [supabaseSchemaSql, setSupabaseSchemaSql] = useState<string | undefined>(undefined);
  const [monthFilter, setMonthFilter] = useState<string>('all');

  const authRef = useRef<{ token: string | null; user: PublicUser | null }>({
    token: authToken,
    user: currentUser,
  });
  authRef.current = { token: authToken, user: currentUser };

  const navStateRef = useRef<NavHistoryState>({
    viewMode,
    activeSection,
    salesOrderRoute,
    salesInvoiceRoute,
    paymentRoute,
    productRoute,
    expenseRoute,
    salesByLineRoute,
    userRoute,
    publicInvoiceNumber,
  });
  navStateRef.current = {
    viewMode,
    authTab,
    activeSection,
    salesOrderRoute,
    salesInvoiceRoute,
    paymentRoute,
    productRoute,
    expenseRoute,
    salesByLineRoute,
    userRoute,
    publicInvoiceNumber,
  };

  const navigateApp = useCallback((next: NavHistoryState, replace = false) => {
    const prev = navStateRef.current;
    const resolvedInvoiceRoute = next.salesInvoiceRoute ?? { view: 'list' };
    const resolvedPaymentRoute = next.paymentRoute ?? { view: 'list' };
    const resolvedProductRoute = next.productRoute ?? { view: 'list' };
    const resolvedExpenseRoute = next.expenseRoute ?? { view: 'list' };
    const resolvedSalesByLineRoute = next.salesByLineRoute ?? { view: 'report' };
    const resolvedUserRoute = next.userRoute ?? { view: 'list' };
    const resolvedAuthTab = next.authTab ?? 'login';
    const normalizedNext: NavHistoryState = {
      ...next,
      authTab: next.viewMode === 'auth' ? resolvedAuthTab : undefined,
      salesInvoiceRoute: resolvedInvoiceRoute,
      paymentRoute: resolvedPaymentRoute,
      productRoute: resolvedProductRoute,
      expenseRoute: resolvedExpenseRoute,
      salesByLineRoute: resolvedSalesByLineRoute,
      userRoute: resolvedUserRoute,
      publicInvoiceNumber:
        next.viewMode === 'storefront' || next.viewMode === 'pay'
          ? next.publicInvoiceNumber?.trim() || undefined
          : undefined,
    };
    setViewMode(normalizedNext.viewMode);
    if (normalizedNext.viewMode === 'auth') {
      setAuthTab(resolvedAuthTab);
    }
    setActiveSection(normalizedNext.activeSection);
    setSalesOrderRoute(normalizedNext.salesOrderRoute);
    setSalesInvoiceRoute(resolvedInvoiceRoute);
    setPaymentRoute(resolvedPaymentRoute);
    setProductRoute(resolvedProductRoute);
    setExpenseRoute(resolvedExpenseRoute);
    setSalesByLineRoute(resolvedSalesByLineRoute);
    setUserRoute(resolvedUserRoute);
    setPublicInvoiceNumber(normalizedNext.publicInvoiceNumber);
    navStateRef.current = normalizedNext;

    const targetPath = buildNavPath(normalizedNext);
    if (replace) {
      window.history.replaceState(normalizedNext, '', targetPath);
    } else if (!isSameNavState(prev, normalizedNext)) {
      window.history.pushState(normalizedNext, '', targetPath);
    }
  }, []);

  const openAuthPage = useCallback(
    (tab: 'login' | 'register' = 'login', replace = false) => {
      setAuthNotice('');
      navigateApp(
        {
          viewMode: 'auth',
          authTab: tab,
          activeSection: 'overview',
          salesOrderRoute: { view: 'list' },
          salesInvoiceRoute: { view: 'list' },
          paymentRoute: { view: 'list' },
        },
        replace,
      );
    },
    [navigateApp],
  );

  useEffect(() => {
    const initialCandidate = parseNavFromPath(window.location.pathname);
    const storedToken = readStoredAuthToken();

    const initial: NavHistoryState =
      initialCandidate.viewMode === 'portal' ||
      initialCandidate.viewMode === 'pay' ||
      initialCandidate.viewMode === 'auth' ||
      initialCandidate.viewMode === 'checkout'
        ? {
            ...initialCandidate,
            salesInvoiceRoute: initialCandidate.salesInvoiceRoute ?? { view: 'list' },
            paymentRoute: initialCandidate.paymentRoute ?? { view: 'list' },
            productRoute: initialCandidate.productRoute ?? { view: 'list' },
            expenseRoute: initialCandidate.expenseRoute ?? { view: 'list' },
            salesByLineRoute: initialCandidate.salesByLineRoute ?? { view: 'report' },
            userRoute: initialCandidate.userRoute ?? { view: 'list' },
          }
        : {
            viewMode: 'storefront',
            activeSection: 'overview',
            salesOrderRoute: { view: 'list' },
            salesInvoiceRoute: { view: 'list' },
            paymentRoute: { view: 'list' },
            productRoute: { view: 'list' },
            expenseRoute: { view: 'list' },
            salesByLineRoute: { view: 'report' },
            userRoute: { view: 'list' },
            publicInvoiceNumber: initialCandidate.publicInvoiceNumber,
          };

    if (!storedToken && initial.viewMode === 'portal') {
      pendingPortalNavRef.current = initial;
      const loginState: NavHistoryState = {
        viewMode: 'auth',
        authTab: 'login',
        activeSection: 'overview',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
      };
      setViewMode('auth');
      setAuthTab('login');
      navStateRef.current = loginState;
      window.history.replaceState(loginState, '', buildNavPath(loginState));
      setAuthChecking(false);
    } else {
      setViewMode(initial.viewMode);
      if (initial.viewMode === 'auth') {
        setAuthTab(initial.authTab ?? 'login');
      }
      setActiveSection(initial.activeSection);
      setSalesOrderRoute(initial.salesOrderRoute);
      setSalesInvoiceRoute(initial.salesInvoiceRoute ?? { view: 'list' });
      setPaymentRoute(initial.paymentRoute ?? { view: 'list' });
      setProductRoute(initial.productRoute ?? { view: 'list' });
      setExpenseRoute(initial.expenseRoute ?? { view: 'list' });
      setSalesByLineRoute(initial.salesByLineRoute ?? { view: 'report' });
      setUserRoute(initial.userRoute ?? { view: 'list' });
      setPublicInvoiceNumber(initial.publicInvoiceNumber);
      navStateRef.current = initial;
      window.history.replaceState(initial, '', buildNavPath(initial));
    }

    const handlePopState = (event: PopStateEvent) => {
      const candidate =
        (event.state as NavHistoryState | null) ?? parseNavFromPath(window.location.pathname);

      if (
        candidate.viewMode === 'portal' &&
        (!authRef.current.token || !authRef.current.user)
      ) {
        pendingPortalNavRef.current = candidate;
        const loginState: NavHistoryState = {
          viewMode: 'auth',
          authTab: 'login',
          activeSection: 'overview',
          salesOrderRoute: { view: 'list' },
          salesInvoiceRoute: { view: 'list' },
          paymentRoute: { view: 'list' },
        };
        setViewMode('auth');
        setAuthTab('login');
        setActiveSection('overview');
        setSalesOrderRoute({ view: 'list' });
        setSalesInvoiceRoute({ view: 'list' });
        setPaymentRoute({ view: 'list' });
        setSalesByLineRoute({ view: 'report' });
        setUserRoute({ view: 'list' });
        setPublicInvoiceNumber(undefined);
        navStateRef.current = loginState;
        window.history.replaceState(loginState, '', buildNavPath(loginState));
        return;
      }

      setViewMode(candidate.viewMode);
      if (candidate.viewMode === 'auth') {
        setAuthTab(candidate.authTab ?? 'login');
      }
      setActiveSection(candidate.activeSection);
      setSalesOrderRoute(candidate.salesOrderRoute ?? { view: 'list' });
      setSalesInvoiceRoute(candidate.salesInvoiceRoute ?? { view: 'list' });
      setPaymentRoute(candidate.paymentRoute ?? { view: 'list' });
      setProductRoute(candidate.productRoute ?? { view: 'list' });
      setExpenseRoute(candidate.expenseRoute ?? { view: 'list' });
      setSalesByLineRoute(candidate.salesByLineRoute ?? { view: 'report' });
      setUserRoute(candidate.userRoute ?? { view: 'list' });
      setPublicInvoiceNumber(
        candidate.viewMode === 'storefront' || candidate.viewMode === 'pay'
          ? candidate.publicInvoiceNumber
          : undefined,
      );
      navStateRef.current = candidate;
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    saveStoredCart(cartItems);
  }, [cartItems]);

  const loadPublicCatalog = useCallback(async () => {
    try {
      const data = await apiFetch<{
        businessLines: BusinessLine[];
        products: Product[];
        partnerCodes: Array<{ code: string; name: string }>;
        paymentMethods?: CashBankAccount[];
        homepageMedia?: HomepageMediaSettings;
        businessSettings?: PublicBusinessSettings;
      }>('/api/public/catalog');
      setBusinessLines(data.businessLines);
      setPublicProducts(data.products);
      setPartnerCodes(data.partnerCodes);
      setPublicPaymentMethods(data.paymentMethods ?? []);
      setHomepageMedia(data.homepageMedia ?? null);
      setBusinessSettings(data.businessSettings ?? null);
    } catch {
      // ignore initial transient error
    }
  }, []);

  useEffect(() => {
    loadPublicCatalog();
  }, [loadPublicCatalog]);

  const refreshPortalData = useCallback(
    async (tokenOverride?: string, userOverride?: PublicUser, monthOverride?: string) => {
      const token = tokenOverride ?? authToken;
      const user = userOverride ?? currentUser;
      const month = monthOverride ?? monthFilter;
      if (!token || !user) return;

      const isStaff = user.role === 'super_admin' || user.role === 'admin';
      const requests: Array<Promise<void>> = [
        loadPublicCatalog(),
        apiFetch<{ orders: OrderRecord[] }>('/api/orders', { token }).then((r) =>
          setOrders(r.orders),
        ),
      ];

      if (user.role === 'client') {
        requests.push(
          apiFetch<{ salesInvoices: SalesInvoice[] }>('/api/sales-invoices', { token }).then((r) =>
            setSalesInvoices(r.salesInvoices),
          ),
        );
      }

      if (user.role === 'partner' || user.role === 'partner_group' || isStaff) {
        requests.push(
          apiFetch<{ commissions: CommissionRecord[] }>('/api/commissions', { token }).then((r) =>
            setCommissions(r.commissions),
          ),
          apiFetch<{ payouts: CommissionPayoutRequest[] }>('/api/commission-payouts', { token }).then(
            (r) => setCommissionPayouts(r.payouts || []),
          ),
          apiFetch<{ salesOrders: SalesOrder[] }>('/api/sales-orders', { token }).then((r) =>
            setSalesOrders(r.salesOrders),
          ),
          apiFetch<{ salesInvoices: SalesInvoice[] }>('/api/sales-invoices', { token }).then((r) =>
            setSalesInvoices(r.salesInvoices),
          ),
          apiFetch<{ targets?: SalesTarget[]; salesTargets?: SalesTarget[] }>(
            '/api/sales-targets',
            { token },
          ).then((r) => setSalesTargets(r.targets ?? r.salesTargets ?? [])),
          apiFetch<{ customers: PublicUser[] }>('/api/sales-orders/customers', { token }).then(
            (r) => setSalesCustomers(r.customers),
          ),
          apiFetch<{ accounts: CashBankAccount[] }>('/api/cash-banks', { token }).then((r) =>
            setCashBankAccounts(r.accounts),
          ),
        );
      }

      if (isStaff) {
        requests.push(
          apiFetch<{ payments: InvoicePaymentRecord[] }>('/api/payments', { token }).then((r) =>
            setInvoicePayments(r.payments),
          ),
          apiFetch<{ products: Product[] }>('/api/products', { token }).then((r) =>
            setAdminProducts(r.products),
          ),
          apiFetch<{ categories: ProductCategory[] }>('/api/product-categories', { token }).then(
            (r) => setProductCategories(r.categories),
          ),
          apiFetch<{ report: FinanceReport }>(
            `/api/finance/report?month=${encodeURIComponent(month)}`,
            { token },
          ).then((r) => setFinanceReport(r.report)),
          apiFetch<{ costs: CostEntry[] }>('/api/finance/costs', { token }).then((r) =>
            setCosts(r.costs),
          ),
          apiFetch<{ expenseCategories: ExpenseCategoryRecord[] }>(
            '/api/finance/expense-categories',
            { token },
          ).then((r) => setExpenseCategories(r.expenseCategories || [])),
          apiFetch<{ expenseActivities: ExpenseActivityRecord[] }>(
            '/api/finance/expense-activities',
            { token },
          ).then((r) => setExpenseActivities(r.expenseActivities || [])),
          apiFetch<{ expenseTransactions: ExpenseTransaction[] }>(
            '/api/finance/expense-transactions',
            { token },
          ).then((r) => setExpenseTransactions(r.expenseTransactions || [])),
          apiFetch<{ assets: MediaAsset[] }>('/api/media', { token }).then((r) =>
            setMediaAssets(r.assets),
          ),
          apiFetch<{ logs: NotificationLog[] }>('/api/notifications', { token }).then((r) =>
            setNotifications(r.logs),
          ),
          apiFetch<{ status: IntegrationStatus; supabaseSchemaSql?: string }>(
            '/api/integrations/status',
            { token },
          ).then((r) => {
            setIntegrationStatus(r.status);
            setSupabaseSchemaSql(r.supabaseSchemaSql);
          }),
          apiFetch<{ vouchers: VoucherRecord[] }>('/api/vouchers', { token }).then((r) =>
            setVouchers(r.vouchers || []),
          ),
        );
      }

      if (user.role === 'super_admin' || user.role === 'admin') {
        requests.push(
          apiFetch<{ users: PublicUser[] }>('/api/users', { token }).then((r) => setUsers(r.users)),
        );
      }

      await Promise.allSettled(requests);
    },
    [authToken, currentUser, monthFilter, loadPublicCatalog],
  );

  // Validate stored auth token on initial load / browser refresh
  useEffect(() => {
    const storedToken = readStoredAuthToken();
    if (!storedToken) {
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    apiFetch<{ user: PublicUser }>('/api/auth/me', { token: storedToken })
      .then((res) => {
        if (cancelled) return;
        setAuthToken(storedToken);
        setCurrentUser(res.user);
        setAuthNotice('');
        void refreshPortalData(storedToken, res.user);
        if (navStateRef.current.viewMode === 'auth') {
          const target = pendingPortalNavRef.current;
          pendingPortalNavRef.current = null;
          navigateApp(
            target ?? {
              viewMode: 'portal',
              activeSection: getDefaultSectionForRole(res.user),
              salesOrderRoute: { view: 'list' },
            },
            true,
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        clearStoredAuthToken();
        setAuthToken(null);
        setCurrentUser(null);
        if (navStateRef.current.viewMode === 'portal') {
          pendingPortalNavRef.current = navStateRef.current;
          setAuthNotice('Sesi login Anda telah berakhir. Silakan masuk kembali.');
          navigateApp(
            {
              viewMode: 'auth',
              authTab: 'login',
              activeSection: 'overview',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: { view: 'list' },
            },
            true,
          );
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleAuthenticated(token: string, user: PublicUser, rememberMe = true) {
    saveStoredAuthToken(token, rememberMe);
    setAuthToken(token);
    setCurrentUser(user);
    setAuthNotice('');
    const target = pendingPortalNavRef.current;
    pendingPortalNavRef.current = null;
    if (target && target.viewMode === 'portal') {
      navigateApp(target, true);
    } else {
      const defaultSection = getDefaultSectionForRole(user);
      navigateApp(
        {
          viewMode: 'portal',
          activeSection: defaultSection,
          salesOrderRoute: { view: 'list' },
        },
        true,
      );
    }
    void refreshPortalData(token, user);
  }

  function handleInlineAuthenticated(token: string, user: PublicUser, rememberMe = true) {
    saveStoredAuthToken(token, rememberMe);
    setAuthToken(token);
    setCurrentUser(user);
    setAuthNotice('');
    void refreshPortalData(token, user);
  }

  const handleAddToCart = useCallback(
    (productId: string, quantity: number) => {
      const targetProduct = publicProducts.find((p) => p.id === productId);
      const maxStock = targetProduct?.trackStock ? Math.max(1, targetProduct.stock ?? 0) : 999;
      const safeAdd = Math.max(1, Math.floor(quantity || 1));
      setCartItems((prev) => {
        const existing = prev.find((item) => item.productId === productId);
        if (existing) {
          const nextQty = Math.min(maxStock, existing.quantity + safeAdd);
          return prev.map((item) =>
            item.productId === productId ? { ...item, quantity: nextQty } : item,
          );
        }
        return [...prev, { productId, quantity: Math.min(maxStock, safeAdd) }];
      });
    },
    [publicProducts],
  );

  const handleUpdateCartQty = useCallback(
    (productId: string, quantity: number) => {
      if (quantity <= 0) {
        setCartItems((prev) => prev.filter((item) => item.productId !== productId));
        return;
      }
      const targetProduct = publicProducts.find((p) => p.id === productId);
      const maxStock = targetProduct?.trackStock ? Math.max(1, targetProduct.stock ?? 0) : 999;
      const nextQty = Math.min(maxStock, Math.max(1, Math.floor(quantity)));
      setCartItems((prev) =>
        prev.map((item) => (item.productId === productId ? { ...item, quantity: nextQty } : item)),
      );
    },
    [publicProducts],
  );

  const handleRemoveFromCart = useCallback((productId: string) => {
    setCartItems((prev) => prev.filter((item) => item.productId !== productId));
  }, []);

  const handleStartCheckout = useCallback(
    (directItem?: CartItem) => {
      if (directItem) {
        setDirectCheckoutItems([directItem]);
      } else {
        setDirectCheckoutItems(null);
      }
      void loadPublicCatalog();
      navigateApp(
        {
          viewMode: 'checkout',
          activeSection: 'overview',
          salesOrderRoute: { view: 'list' },
          salesInvoiceRoute: { view: 'list' },
          paymentRoute: { view: 'list' },
        },
        false,
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [loadPublicCatalog, navigateApp],
  );

  function handleLogout() {
    const tokenToRevoke = authToken || readStoredAuthToken();
    if (tokenToRevoke) {
      void apiFetch<{ ok: boolean }>('/api/auth/logout', {
        method: 'POST',
        token: tokenToRevoke,
      }).catch(() => {
        // ignore network errors during logout cleanup
      });
    }
    clearStoredAuthToken();
    pendingPortalNavRef.current = null;
    setAuthNotice('');
    setAuthToken(null);
    setCurrentUser(null);
    setSalesOrders([]);
    setSalesInvoices([]);
    setSalesTargets([]);
    setInvoicePayments([]);
    setCashBankAccounts([]);
    setProductCategories([]);
    setOrders([]);
    setFinanceReport(null);
    setCosts([]);
    setExpenseCategories([]);
    setExpenseActivities([]);
    setExpenseTransactions([]);
    setCommissions([]);
    setCommissionPayouts([]);
    setUsers([]);
    setSalesCustomers([]);
    setVouchers([]);
    navigateApp(
      {
        viewMode: 'storefront',
        activeSection: 'overview',
        salesOrderRoute: { view: 'list' },
        salesInvoiceRoute: { view: 'list' },
        paymentRoute: { view: 'list' },
        productRoute: { view: 'list' },
        expenseRoute: { view: 'list' },
        salesByLineRoute: { view: 'report' },
        userRoute: { view: 'list' },
      },
      true,
    );
  }

  async function handleChangeMonth(newMonth: string) {
    setMonthFilter(newMonth);
    await refreshPortalData(undefined, undefined, newMonth);
  }

  const navigateToSection = useCallback(
    (
      sec: PortalSection,
      soRouteOverride?: SalesOrderRouteState,
      invRouteOverride?: SalesInvoiceRouteState,
      payRouteOverride?: PaymentRouteState,
      prodRouteOverride?: ProductRouteState,
      expRouteOverride?: ExpenseRouteState,
      sblRouteOverride?: SalesByLineRouteState,
      userRouteOverride?: UserRouteState,
    ) => {
      const nextSoRoute: SalesOrderRouteState =
        soRouteOverride ?? { view: sec === 'sales_order_create' ? 'create' : 'list' };
      const nextInvRoute: SalesInvoiceRouteState = invRouteOverride ?? { view: 'list' };
      const nextPayRoute: PaymentRouteState = payRouteOverride ?? { view: 'list' };
      const nextProdRoute: ProductRouteState = prodRouteOverride ?? { view: 'list' };
      const nextExpRoute: ExpenseRouteState = expRouteOverride ?? { view: 'list' };
      const nextSblRoute: SalesByLineRouteState = sblRouteOverride ?? { view: 'report' };
      const nextUserRoute: UserRouteState = userRouteOverride ?? { view: 'list' };
      navigateApp({
        viewMode: 'portal',
        activeSection: sec,
        salesOrderRoute: nextSoRoute,
        salesInvoiceRoute: nextInvRoute,
        paymentRoute: nextPayRoute,
        productRoute: nextProdRoute,
        expenseRoute: nextExpRoute,
        salesByLineRoute: nextSblRoute,
        userRoute: nextUserRoute,
      });
      void refreshPortalData();
    },
    [navigateApp, refreshPortalData],
  );

  const activeBreadcrumbSubLabel = useMemo(() => {
    if (activeSection === 'sales_orders') {
      if (salesOrderRoute.view === 'detail') {
        const found = salesOrders.find((s) => s.id === salesOrderRoute.soId);
        return found?.soNumber || 'Detail SO';
      }
      if (salesOrderRoute.view === 'edit') {
        const found = salesOrders.find((s) => s.id === salesOrderRoute.soId);
        return found ? `Ubah ${found.soNumber}` : 'Ubah SO';
      }
    }
    if (activeSection === 'invoices') {
      if (salesInvoiceRoute.view === 'create') {
        return 'Tambah Invoice';
      }
      if (salesInvoiceRoute.view === 'detail') {
        const found = salesInvoices.find((inv) => inv.id === salesInvoiceRoute.invoiceId);
        return found?.invoiceNumber || 'Detail Invoice';
      }
    }
    if (activeSection === 'receive_payment') {
      if (paymentRoute.view === 'create') {
        return 'Tambah Penerimaan';
      }
      if (paymentRoute.view === 'detail') {
        const found = invoicePayments.find((pay) => pay.id === paymentRoute.paymentId);
        return found?.paymentNumber || 'Detail Kwitansi';
      }
    }
    if (activeSection === 'products') {
      if (productRoute.view === 'create') {
        return 'Tambah Produk Baru';
      }
      if (productRoute.view === 'edit') {
        const list = adminProducts.length > 0 ? adminProducts : publicProducts;
        const found = list.find((p) => p.id === productRoute.productId);
        return found ? `Ubah ${found.name}` : 'Ubah Produk';
      }
    }
    if (activeSection === 'expenses') {
      if (expenseRoute.view === 'create') {
        return 'Tambah Pengeluaran';
      }
      if (expenseRoute.view === 'edit') {
        const foundTx = expenseTransactions.find(
          (t) => t.id === expenseRoute.expenseId || t.code.toLowerCase() === expenseRoute.expenseId.toLowerCase(),
        );
        if (foundTx) return `Ubah ${foundTx.code}`;
        const found = costs.find((c) => c.id === expenseRoute.expenseId);
        return found ? `Ubah ${found.title}` : 'Ubah Pengeluaran';
      }
    }
    if (activeSection === 'sales_by_line_report' && salesByLineRoute.view === 'targets') {
      return 'Setting Target';
    }
    if (activeSection === 'users') {
      if (userRoute.view === 'create') {
        return 'Tambah Pengguna Baru';
      }
      if (userRoute.view === 'edit') {
        const found = users.find((u) => u.id === userRoute.userId);
        return found ? `Ubah ${found.userCode}` : 'Ubah Pengguna';
      }
    }
    return undefined;
  }, [
    activeSection,
    salesOrderRoute,
    salesOrders,
    salesInvoiceRoute,
    salesInvoices,
    paymentRoute,
    invoicePayments,
    productRoute,
    adminProducts,
    publicProducts,
    expenseRoute,
    expenseTransactions,
    costs,
    salesByLineRoute,
    userRoute,
    users,
  ]);

  if (authChecking && viewMode === 'portal') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA] text-[#1D2129] dark:bg-[#0B1220] dark:text-slate-100">
        <div className="flex flex-col items-center gap-2 text-center">
          <LottieSpinner sizeClass="h-20 w-20" fallbackIconClass="h-7 w-7" />
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Memulihkan sesi portal...
          </p>
        </div>
      </div>
    );
  }

  if (viewMode === 'auth' || (viewMode === 'portal' && (!currentUser || !authToken))) {
    return (
      <AuthPage
        initialTab={authTab}
        isDark={isDark}
        notice={authNotice || undefined}
        businessSettings={businessSettings}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onBackHome={() =>
          navigateApp(
            {
              viewMode: 'storefront',
              activeSection: 'overview',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: { view: 'list' },
            },
            false,
          )
        }
        onTabChange={(nextTab) => openAuthPage(nextTab, true)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (viewMode === 'checkout') {
    const isDirectMode = directCheckoutItems !== null;
    const checkoutItems = directCheckoutItems ?? cartItems;
    return (
      <CheckoutPage
        items={checkoutItems}
        products={publicProducts}
        partnerCodes={partnerCodes}
        paymentMethods={publicPaymentMethods}
        businessSettings={businessSettings}
        currentUser={currentUser}
        authToken={authToken}
        isDark={isDark}
        isDirectMode={isDirectMode}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onAddItem={(productId, qty = 1) => {
          const targetProduct = publicProducts.find((p) => p.id === productId);
          const maxStock = targetProduct?.trackStock ? Math.max(1, targetProduct.stock ?? 0) : 999;
          const safeAdd = Math.max(1, Math.floor(qty || 1));
          if (isDirectMode) {
            setDirectCheckoutItems((prev) => {
              const list = prev ?? [];
              const existing = list.find((item) => item.productId === productId);
              if (existing) {
                return list.map((item) =>
                  item.productId === productId
                    ? { ...item, quantity: Math.min(maxStock, item.quantity + safeAdd) }
                    : item,
                );
              }
              return [...list, { productId, quantity: Math.min(maxStock, safeAdd) }];
            });
            return;
          }
          handleAddToCart(productId, safeAdd);
        }}
        onUpdateItemQty={(productId, qty) => {
          if (isDirectMode) {
            if (qty <= 0) {
              setDirectCheckoutItems((prev) =>
                (prev ?? []).filter((item) => item.productId !== productId),
              );
            } else {
              const targetProduct = publicProducts.find((p) => p.id === productId);
              const maxStock = targetProduct?.trackStock
                ? Math.max(1, targetProduct.stock ?? 0)
                : 999;
              const safeQty = Math.min(maxStock, Math.max(1, Math.floor(qty)));
              setDirectCheckoutItems((prev) =>
                (prev ?? []).map((item) =>
                  item.productId === productId ? { ...item, quantity: safeQty } : item,
                ),
              );
            }
            return;
          }
          handleUpdateCartQty(productId, qty);
        }}
        onRemoveItem={(productId) => {
          if (isDirectMode) {
            setDirectCheckoutItems((prev) =>
              (prev ?? []).filter((item) => item.productId !== productId),
            );
            return;
          }
          handleRemoveFromCart(productId);
        }}
        onBackToCatalog={() => {
          setDirectCheckoutItems(null);
          navigateApp(
            {
              viewMode: 'storefront',
              activeSection: 'overview',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: { view: 'list' },
            },
            false,
          );
        }}
        onOpenLogin={() => openAuthPage('login')}
        onOrderCreated={(payload) => {
          setRecentOrderContext({
            order: payload.order,
            notificationLog: payload.notificationLog,
            hasAccount: payload.hasAccount,
            verifiedPhone: payload.verifiedPhone,
          });
          if (payload.clearedCart) {
            clearStoredCart();
            setCartItems([]);
          } else {
            setDirectCheckoutItems(null);
          }
          navigateApp(
            {
              viewMode: 'pay',
              activeSection: 'overview',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: { view: 'list' },
              publicInvoiceNumber: payload.order.invoiceNumber,
            },
            false,
          );
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    );
  }

  if (viewMode === 'pay') {
    const matchedInitialContext =
      recentOrderContext &&
      publicInvoiceNumber &&
      recentOrderContext.order.invoiceNumber.toUpperCase() === publicInvoiceNumber.toUpperCase()
        ? recentOrderContext
        : null;
    return (
      <PublicPayPage
        initialInvoiceNumber={publicInvoiceNumber}
        initialOrderContext={matchedInitialContext}
        paymentMethods={publicPaymentMethods.filter((m) => m.isActive && m.showInCatalog)}
        businessSettings={businessSettings}
        currentUser={currentUser}
        authToken={authToken}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onBackHome={() => {
          setRecentOrderContext(null);
          navigateApp(
            {
              viewMode: 'storefront',
              activeSection: 'overview',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: { view: 'list' },
            },
            false,
          );
        }}
        onOpenLogin={() => openAuthPage('login')}
        onEnterPortal={() => {
          if (currentUser) {
            navigateToSection(getDefaultSectionForRole(currentUser));
          } else {
            openAuthPage('login');
          }
        }}
        onAuthenticated={handleInlineAuthenticated}
        onInvoiceChange={(invNo) => {
          if (
            recentOrderContext &&
            invNo?.toUpperCase() !== recentOrderContext.order.invoiceNumber.toUpperCase()
          ) {
            setRecentOrderContext(null);
          }
          navigateApp(
            {
              viewMode: 'pay',
              activeSection: 'overview',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: { view: 'list' },
              publicInvoiceNumber: invNo,
            },
            true,
          );
        }}
      />
    );
  }

  if (viewMode === 'storefront' || !currentUser || !authToken) {
    return (
      <>
        <StorefrontView
          businessLines={businessLines}
          products={publicProducts}
          partnerCodes={partnerCodes}
          paymentMethods={publicPaymentMethods}
          homepageMedia={homepageMedia}
          businessSettings={businessSettings}
          currentUser={currentUser}
          authToken={authToken}
          isDark={isDark}
          cartItems={cartItems}
          onAddToCart={handleAddToCart}
          onUpdateCartQty={handleUpdateCartQty}
          onRemoveFromCart={handleRemoveFromCart}
          onStartCheckout={handleStartCheckout}
          onToggleTheme={() => setIsDark((prev) => !prev)}
          onOpenLogin={() => openAuthPage('login')}
          onEnterPortal={() => {
            if (currentUser) {
              navigateToSection(getDefaultSectionForRole(currentUser));
            } else {
              openAuthPage('login');
            }
          }}
          onOpenSetting={() => setSettingsOpen(true)}
          onLogout={handleLogout}
          initialInvoiceNumber={publicInvoiceNumber}
          onOpenPayPage={(invNo) =>
            navigateApp(
              {
                viewMode: 'pay',
                activeSection: 'overview',
                salesOrderRoute: { view: 'list' },
                salesInvoiceRoute: { view: 'list' },
                paymentRoute: { view: 'list' },
                publicInvoiceNumber: invNo,
              },
              false,
            )
          }
          onPublicInvoiceChange={(invNo) =>
            navigateApp(
              {
                viewMode: invNo ? 'pay' : 'storefront',
                activeSection: 'overview',
                salesOrderRoute: { view: 'list' },
                salesInvoiceRoute: { view: 'list' },
                paymentRoute: { view: 'list' },
                publicInvoiceNumber: invNo,
              },
              false,
            )
          }
        />
        {currentUser && authToken && (
          <AccountSettingsModal
            isOpen={settingsOpen}
            user={currentUser}
            authToken={authToken}
            onClose={() => setSettingsOpen(false)}
            onUpdated={(updated) => setCurrentUser(updated)}
            onOpenInfrastructure={() => navigateToSection('infrastructure')}
          />
        )}
      </>
    );
  }

  return (
    <>
      <MantisShell
        user={currentUser}
        activeSection={activeSection}
        breadcrumbSubLabel={activeBreadcrumbSubLabel}
        businessSettings={businessSettings}
        onSelectSection={(sec) => navigateToSection(sec)}
        onBackToStorefront={() =>
          navigateApp({
            viewMode: 'storefront',
            activeSection,
            salesOrderRoute,
            salesInvoiceRoute,
          })
        }
        onOpenSetting={() => setSettingsOpen(true)}
        onLogout={handleLogout}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      >
      {(activeSection === 'overview' || activeSection === 'finance') &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <OverviewAndFinance
            mode={activeSection}
            authToken={authToken}
            currentUser={currentUser}
            report={financeReport}
            costs={costs}
            expenseCategories={expenseCategories}
            orders={orders}
            monthFilter={monthFilter}
            onChangeMonthFilter={handleChangeMonth}
            onRefresh={() => refreshPortalData()}
          />
        )}

      {activeSection === 'overview' &&
        (currentUser.role === 'partner' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'client') && (
          <PartnerClientDashboard
            user={currentUser}
            orders={orders}
            salesOrders={
              currentUser.role === 'partner' || currentUser.role === 'partner_group'
                ? salesOrders
                : []
            }
            salesInvoices={salesInvoices}
            commissions={
              currentUser.role === 'partner' || currentUser.role === 'partner_group'
                ? commissions
                : []
            }
            onNavigate={(sec) => navigateToSection(sec)}
            onBackToStorefront={() =>
              navigateApp({
                viewMode: 'storefront',
                activeSection,
                salesOrderRoute,
                salesInvoiceRoute,
              })
            }
          />
        )}

      {(activeSection === 'sales_order_create' || activeSection === 'sales_orders') &&
        (currentUser.role === 'super_admin' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'partner') && (
          <SalesOrderCrud
            route={
              activeSection === 'sales_order_create' ? { view: 'create' } : salesOrderRoute
            }
            authToken={authToken}
            currentUser={currentUser}
            salesOrders={salesOrders}
            customers={salesCustomers}
            businessLines={businessLines}
            products={adminProducts.length > 0 ? adminProducts : publicProducts}
            partnerCodes={partnerCodes}
            onRefresh={() => refreshPortalData()}
            onNavigateRoute={(nextRoute) => {
              navigateApp({
                viewMode: 'portal',
                activeSection: nextRoute.view === 'create' ? 'sales_order_create' : 'sales_orders',
                salesOrderRoute: nextRoute,
              });
            }}
            onNavigateToOrders={() => navigateToSection('invoices')}
            onCreateInvoiceFromSo={(soId) =>
              navigateToSection('invoices', undefined, {
                view: 'create',
                preselectedSoId: soId,
              })
            }
          />
        )}

      {activeSection === 'invoices' && (
        <SalesInvoiceCrud
          route={
            currentUser.role === 'client' && salesInvoiceRoute.view === 'create'
              ? { view: 'list' }
              : salesInvoiceRoute
          }
          authToken={authToken}
          currentUser={currentUser}
          salesInvoices={salesInvoices}
          salesOrders={currentUser.role === 'client' ? [] : salesOrders}
          cashBankAccounts={
            currentUser.role === 'client' ? publicPaymentMethods : cashBankAccounts
          }
          customers={currentUser.role === 'client' ? [currentUser] : salesCustomers}
          businessLines={businessLines}
          onRefresh={() => refreshPortalData()}
          onNavigateRoute={(nextRoute) => {
            navigateApp({
              viewMode: 'portal',
              activeSection: 'invoices',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute:
                currentUser.role === 'client' && nextRoute.view === 'create'
                  ? { view: 'list' }
                  : nextRoute,
            });
          }}
          onOpenSalesOrderDetail={
            currentUser.role === 'client'
              ? undefined
              : (soId) => navigateToSection('sales_orders', { view: 'detail', soId })
          }
        />
      )}

      {activeSection === 'invoice_cancellations' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <InvoiceCancellationSection
            authToken={authToken}
            salesInvoices={salesInvoices}
            products={adminProducts.length > 0 ? adminProducts : publicProducts}
            businessLines={businessLines}
            onRefresh={() => refreshPortalData()}
            onOpenInvoiceDetail={(invoiceId) =>
              navigateToSection('invoices', undefined, { view: 'detail', invoiceId })
            }
          />
        )}

      {activeSection === 'vouchers' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <VoucherSection
            authToken={authToken}
            currentUser={currentUser}
            vouchers={vouchers}
            businessLines={businessLines}
            onRefresh={() => refreshPortalData()}
          />
        )}

      {activeSection === 'billing_list' && (
        <PaymentSection
          mode="billing_list"
          route={{ view: 'list' }}
          authToken={authToken}
          currentUser={currentUser}
          salesInvoices={salesInvoices}
          payments={currentUser.role === 'client' ? [] : invoicePayments}
          cashBankAccounts={currentUser.role === 'client' ? [] : cashBankAccounts}
          customers={currentUser.role === 'client' ? [currentUser] : salesCustomers}
          businessLines={businessLines}
          onRefresh={() => refreshPortalData()}
          onNavigateRoute={(nextRoute) => {
            navigateApp({
              viewMode: 'portal',
              activeSection: 'billing_list',
              salesOrderRoute: { view: 'list' },
              salesInvoiceRoute: { view: 'list' },
              paymentRoute: nextRoute,
            });
          }}
        />
      )}

      {activeSection === 'receive_payment' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <PaymentSection
            mode="receive_payment"
            route={paymentRoute}
            authToken={authToken}
            currentUser={currentUser}
            salesInvoices={salesInvoices}
            payments={invoicePayments}
            cashBankAccounts={cashBankAccounts}
            customers={salesCustomers}
            businessLines={businessLines}
            onRefresh={() => refreshPortalData()}
            onNavigateRoute={(nextRoute) => {
              navigateApp({
                viewMode: 'portal',
                activeSection: 'receive_payment',
                salesOrderRoute: { view: 'list' },
                salesInvoiceRoute: { view: 'list' },
                paymentRoute: nextRoute,
              });
            }}
          />
        )}

      {activeSection === 'partner_group_commissions' &&
        (currentUser.role === 'super_admin' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'partner') && (
          <PartnerGroupCommissionsSection
            authToken={authToken}
            currentUser={currentUser}
            commissions={commissions}
            commissionPayouts={commissionPayouts}
            cashBankAccounts={cashBankAccounts}
            users={users.length > 0 ? users : salesCustomers}
            onRefresh={() => refreshPortalData()}
          />
        )}

      {activeSection === 'expenses' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <ExpensesSection
            authToken={authToken}
            currentUser={currentUser}
            businessLines={businessLines}
            cashBankAccounts={cashBankAccounts}
            costs={costs}
            expenseCategories={expenseCategories}
            expenseActivities={expenseActivities}
            expenseTransactions={expenseTransactions}
            users={users}
            orders={orders}
            route={expenseRoute}
            onRouteChange={(next) =>
              navigateToSection('expenses', undefined, undefined, undefined, undefined, next)
            }
            onRefresh={() => refreshPortalData()}
          />
        )}

      {activeSection === 'expense_categories' && currentUser.role === 'super_admin' && (
        <ExpenseCategoriesSection
          authToken={authToken}
          currentUser={currentUser}
          expenseCategories={expenseCategories}
          expenseActivities={expenseActivities}
          costs={costs}
          expenseTransactions={expenseTransactions}
          onRefresh={() => refreshPortalData()}
        />
      )}

      {activeSection === 'expense_activities' && currentUser.role === 'super_admin' && (
        <ExpenseActivitiesSection
          authToken={authToken}
          currentUser={currentUser}
          expenseCategories={expenseCategories}
          expenseActivities={expenseActivities}
          onRefresh={() => refreshPortalData()}
        />
      )}

      {activeSection === 'cash_bank' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <CashBankSection
            authToken={authToken}
            currentUser={currentUser}
            accounts={cashBankAccounts}
            onRefresh={() => refreshPortalData()}
          />
        )}

      {activeSection === 'cash_transactions' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <CashTransactionsSection
            cashBankAccounts={cashBankAccounts}
            invoicePayments={invoicePayments}
            orders={orders}
            expenseTransactions={expenseTransactions}
            costs={costs}
            expenseCategories={expenseCategories}
          />
        )}

      {activeSection === 'sales_report' &&
        (currentUser.role === 'super_admin' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'partner') && (
          <SalesReportSection
            currentUser={currentUser}
            businessLines={businessLines}
            salesOrders={salesOrders}
            salesInvoices={salesInvoices}
            orders={orders}
          />
        )}

      {activeSection === 'sales_by_line_report' &&
        (currentUser.role === 'super_admin' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'partner') && (
          <SalesByLineReportSection
            route={salesByLineRoute}
            authToken={authToken}
            currentUser={currentUser}
            businessLines={businessLines}
            salesOrders={salesOrders}
            salesInvoices={salesInvoices}
            orders={orders}
            salesTargets={salesTargets}
            onRefresh={() => refreshPortalData()}
            onNavigateRoute={(nextRoute) => {
              navigateApp({
                viewMode: 'portal',
                activeSection: 'sales_by_line_report',
                salesOrderRoute: { view: 'list' },
                salesInvoiceRoute: { view: 'list' },
                salesByLineRoute: nextRoute,
              });
            }}
          />
        )}

      {activeSection === 'sold_products_report' &&
        (currentUser.role === 'super_admin' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'partner') && (
          <SoldProductsReportSection
            currentUser={currentUser}
            businessLines={businessLines}
            products={adminProducts.length > 0 ? adminProducts : publicProducts}
            salesOrders={salesOrders}
            salesInvoices={salesInvoices}
            orders={orders}
          />
        )}

      {activeSection === 'partner_sales_report' &&
        (currentUser.role === 'super_admin' ||
          currentUser.role === 'admin' ||
          currentUser.role === 'partner_group' ||
          currentUser.role === 'partner') && (
          <PartnerSalesReportSection
            currentUser={currentUser}
            businessLines={businessLines}
            customers={salesCustomers.length > 0 ? salesCustomers : users}
            partnerCodes={partnerCodes}
            salesOrders={salesOrders}
            salesInvoices={salesInvoices}
            orders={orders}
            commissions={commissions}
          />
        )}

      {activeSection === 'financial_report' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <FinancialReportSection
            businessLines={businessLines}
            products={adminProducts.length > 0 ? adminProducts : publicProducts}
            cashBankAccounts={cashBankAccounts}
            invoicePayments={invoicePayments}
            salesInvoices={salesInvoices}
            orders={orders}
            expenseTransactions={expenseTransactions}
            costs={costs}
            commissions={commissions}
            expenseCategories={expenseCategories}
          />
        )}

      {(activeSection === 'orders' || activeSection === 'commissions') && (
        <OrdersAndCommissions
          mode={activeSection}
          authToken={authToken}
          currentUser={currentUser}
          orders={orders}
          commissions={commissions}
          products={publicProducts}
          onRefresh={() => refreshPortalData()}
        />
      )}

      {activeSection === 'business_settings' &&
        (currentUser.role === 'super_admin' || currentUser.role === 'admin') && (
          <BusinessSettingsSection
            authToken={authToken}
            currentUser={currentUser}
            mediaAssets={mediaAssets}
            onUpdated={(next) => {
              const {
                waNotifyOnInvoice: _w1,
                waNotifyOnPaymentApproved: _w2,
                waNotifyOnWpPublish: _w3,
                waInvoiceTemplate: _w4,
                waPaymentApprovedTemplate: _w5,
                ...publicNext
              } = next;
              setBusinessSettings(publicNext);
            }}
            onRefresh={() => refreshPortalData()}
          />
        )}

      {activeSection === 'homepage_media' && currentUser.role === 'super_admin' && (
        <HomepageMediaSettingsSection
          authToken={authToken}
          homepageMedia={homepageMedia}
          mediaAssets={mediaAssets}
          onUpdated={(next) => setHomepageMedia(next)}
          onRefresh={() => refreshPortalData()}
        />
      )}

      {(activeSection === 'products' ||
        activeSection === 'product_categories' ||
        activeSection === 'media' ||
        activeSection === 'notifications' ||
        activeSection === 'business_lines' ||
        activeSection === 'users' ||
        activeSection === 'infrastructure') && (
        <CatalogAdminAndOps
          section={activeSection}
          authToken={authToken}
          currentUser={currentUser}
          businessLines={businessLines}
          productCategories={productCategories}
          products={adminProducts.length > 0 ? adminProducts : publicProducts}
          mediaAssets={mediaAssets}
          notifications={notifications}
          users={users}
          integrationStatus={integrationStatus}
          supabaseSchemaSql={supabaseSchemaSql}
          productRoute={productRoute}
          onProductRouteChange={(next) =>
            navigateToSection('products', undefined, undefined, undefined, next)
          }
          userRoute={userRoute}
          onUserRouteChange={(next) =>
            navigateToSection(
              'users',
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              next,
            )
          }
          onRefresh={() => refreshPortalData()}
        />
      )}
      </MantisShell>

      <AccountSettingsModal
        isOpen={settingsOpen}
        user={currentUser}
        authToken={authToken}
        onClose={() => setSettingsOpen(false)}
        onUpdated={(updated) => setCurrentUser(updated)}
        onOpenInfrastructure={() => navigateToSection('infrastructure')}
      />
    </>
  );
}
