import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  Briefcase,
  Building2,
  ChevronDown,
  ClipboardList,
  Coins,
  FileBarChart2,
  FilePlus2,
  FileSpreadsheet,
  FileX2,
  FolderOpen,
  Handshake,
  Image as ImageIcon,
  Landmark,
  Layers,
  LayoutDashboard,
  ListChecks,
  Menu,
  MessageSquare,
  Moon,
  Package,
  PieChart,
  Receipt,
  ReceiptText,
  Server,
  Settings,
  Sun,
  Tag,
  Tags,
  Ticket,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { isSafeMediaUrl } from '../lib/api.ts';
import type { PublicBusinessSettings, PublicUser, UserRole } from '../types/domain.ts';
import { NavbarAvatarMenu } from './NavbarAvatarMenu.tsx';

export type PortalSection =
  | 'overview'
  | 'sales_order_create'
  | 'sales_orders'
  | 'invoices'
  | 'invoice_cancellations'
  | 'vouchers'
  | 'billing_list'
  | 'receive_payment'
  | 'partner_group_commissions'
  | 'orders'
  | 'products'
  | 'product_categories'
  | 'finance'
  | 'expenses'
  | 'expense_categories'
  | 'expense_activities'
  | 'cash_bank'
  | 'cash_transactions'
  | 'commissions'
  | 'sales_report'
  | 'sales_by_line_report'
  | 'sold_products_report'
  | 'partner_sales_report'
  | 'financial_report'
  | 'media'
  | 'notifications'
  | 'business_lines'
  | 'business_settings'
  | 'homepage_media'
  | 'users'
  | 'infrastructure';

interface NavItem {
  id: PortalSection;
  label: string;
  roles: UserRole[];
  icon: typeof LayoutDashboard;
  hiddenInSidebar?: boolean;
}

const PENJUALAN_SUBITEMS: NavItem[] = [
  {
    id: 'sales_order_create',
    label: 'Buat Penjualan',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: FilePlus2,
    hiddenInSidebar: true,
  },
  {
    id: 'sales_orders',
    label: 'Penjualan (SO)',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: FileSpreadsheet,
  },
  {
    id: 'invoices',
    label: 'Faktur & Invoice',
    roles: ['super_admin', 'admin', 'partner_group', 'partner', 'client'],
    icon: Receipt,
  },
  {
    id: 'invoice_cancellations',
    label: 'Pembatalan Invoice',
    roles: ['super_admin', 'admin'],
    icon: FileX2,
  },
  {
    id: 'vouchers',
    label: 'Voucher',
    roles: ['super_admin', 'admin'],
    icon: Ticket,
  },
];

const PEMBAYARAN_SUBITEMS: NavItem[] = [
  {
    id: 'billing_list',
    label: 'List Tagihan',
    roles: ['super_admin', 'admin', 'partner_group', 'partner', 'client'],
    icon: ClipboardList,
  },
  {
    id: 'receive_payment',
    label: 'Terima Pembayaran',
    roles: ['super_admin', 'admin'],
    icon: Banknote,
  },
  {
    id: 'partner_group_commissions',
    label: 'Komisi Partner Grup',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: Wallet,
  },
];

const PRODUK_SUBITEMS: NavItem[] = [
  {
    id: 'products',
    label: 'Katalog Produk',
    roles: ['super_admin', 'admin'],
    icon: Package,
  },
  {
    id: 'product_categories',
    label: 'Kategori',
    roles: ['super_admin', 'admin'],
    icon: Tag,
  },
  {
    id: 'business_lines',
    label: 'Lini Bisnis',
    roles: ['super_admin', 'admin'],
    icon: Layers,
  },
];

const KEUANGAN_SUBITEMS: NavItem[] = [
  {
    id: 'expenses',
    label: 'Pengeluaran',
    roles: ['super_admin', 'admin'],
    icon: ReceiptText,
  },
  {
    id: 'expense_categories',
    label: 'Jenis Pengeluaran',
    roles: ['super_admin'],
    icon: Tags,
  },
  {
    id: 'expense_activities',
    label: 'Aktivitas',
    roles: ['super_admin'],
    icon: ListChecks,
  },
  {
    id: 'cash_transactions',
    label: 'Kas Transaksi',
    roles: ['super_admin', 'admin'],
    icon: ArrowLeftRight,
  },
  {
    id: 'cash_bank',
    label: 'Kas & Bank',
    roles: ['super_admin', 'admin'],
    icon: Landmark,
  },
  {
    id: 'commissions',
    label: 'Komisi Partner',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: Coins,
  },
  {
    id: 'finance',
    label: 'Keuangan & Cost',
    roles: ['super_admin', 'admin'],
    icon: TrendingUp,
  },
];

const LAPORAN_SUBITEMS: NavItem[] = [
  {
    id: 'sales_report',
    label: 'Laporan Penjualan',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: FileSpreadsheet,
  },
  {
    id: 'sales_by_line_report',
    label: 'Penjualan per Lini Bisnis',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: Layers,
  },
  {
    id: 'sold_products_report',
    label: 'Ringkasan Produk Terjual',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: Package,
  },
  {
    id: 'partner_sales_report',
    label: 'Penjualan Partner',
    roles: ['super_admin', 'admin', 'partner_group', 'partner'],
    icon: Handshake,
  },
  {
    id: 'financial_report',
    label: 'Laporan Keuangan',
    roles: ['super_admin', 'admin'],
    icon: PieChart,
  },
];

const PENGATURAN_SUBITEMS: NavItem[] = [
  {
    id: 'business_settings',
    label: 'Settingan Bisnis',
    roles: ['super_admin', 'admin'],
    icon: Building2,
  },
  {
    id: 'homepage_media',
    label: 'Foto Beranda',
    roles: ['super_admin'],
    icon: ImageIcon,
  },
  {
    id: 'notifications',
    label: 'Pesan WhatsApp (Fonnte)',
    roles: ['super_admin', 'admin'],
    icon: MessageSquare,
  },
  {
    id: 'media',
    label: 'Pustaka Media (R2)',
    roles: ['super_admin', 'admin'],
    icon: FolderOpen,
  },
  {
    id: 'users',
    label: 'Pengguna & Role',
    roles: ['super_admin'],
    icon: Users,
  },
  {
    id: 'infrastructure',
    label: 'Infrastruktur & DB',
    roles: ['super_admin', 'admin'],
    icon: Server,
  },
];

const PENJUALAN_IDS = new Set<PortalSection>([
  'sales_order_create',
  'sales_orders',
  'invoices',
  'invoice_cancellations',
  'vouchers',
]);

const PEMBAYARAN_IDS = new Set<PortalSection>([
  'billing_list',
  'receive_payment',
  'partner_group_commissions',
]);
const PRODUK_IDS = new Set<PortalSection>(['business_lines', 'products', 'product_categories']);
const KEUANGAN_IDS = new Set<PortalSection>([
  'finance',
  'expenses',
  'expense_categories',
  'expense_activities',
  'cash_bank',
  'cash_transactions',
  'commissions',
]);
const LAPORAN_IDS = new Set<PortalSection>([
  'sales_report',
  'sales_by_line_report',
  'sold_products_report',
  'partner_sales_report',
  'financial_report',
]);

const PENGATURAN_IDS = new Set<PortalSection>([
  'business_settings',
  'homepage_media',
  'notifications',
  'media',
  'users',
  'infrastructure',
]);

interface MantisShellProps {
  user: PublicUser;
  activeSection: PortalSection;
  breadcrumbSubLabel?: string;
  businessSettings?: PublicBusinessSettings | null;
  onSelectSection: (section: PortalSection) => void;
  onBackToStorefront: () => void;
  onOpenSetting: () => void;
  onLogout: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  children: ReactNode;
}

type SidebarGroupKey = 'sales' | 'payment' | 'product' | 'finance' | 'report' | 'settings';

function getGroupForSection(section: PortalSection): SidebarGroupKey | null {
  if (PENJUALAN_IDS.has(section)) return 'sales';
  if (PEMBAYARAN_IDS.has(section)) return 'payment';
  if (PRODUK_IDS.has(section)) return 'product';
  if (KEUANGAN_IDS.has(section)) return 'finance';
  if (LAPORAN_IDS.has(section)) return 'report';
  if (PENGATURAN_IDS.has(section)) return 'settings';
  return null;
}

export function MantisShell({
  user,
  activeSection,
  breadcrumbSubLabel,
  businessSettings,
  onSelectSection,
  onBackToStorefront: _onBackToStorefront,
  onOpenSetting,
  onLogout,
  isDark,
  onToggleTheme,
  children,
}: MantisShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<SidebarGroupKey | null>(null);

  const visibleSalesItems = PENJUALAN_SUBITEMS.filter((item) => item.roles.includes(user.role));
  const sidebarSalesItems = visibleSalesItems.filter((item) => !item.hiddenInSidebar);
  const visiblePaymentItems = PEMBAYARAN_SUBITEMS.filter((item) => item.roles.includes(user.role));
  const visibleProductItems = PRODUK_SUBITEMS.filter((item) => item.roles.includes(user.role));
  const visibleFinanceItems = KEUANGAN_SUBITEMS.filter((item) => item.roles.includes(user.role));
  const visibleReportItems = LAPORAN_SUBITEMS.filter((item) => item.roles.includes(user.role));
  const visibleSettingsItems = PENGATURAN_SUBITEMS.filter((item) => item.roles.includes(user.role));
  const allVisibleItems: NavItem[] = [
    {
      id: 'overview',
      label: 'Dashboard',
      roles: ['super_admin', 'admin', 'partner_group', 'partner', 'client'],
      icon: LayoutDashboard,
    },
    ...visibleSalesItems,
    ...visiblePaymentItems,
    ...visibleProductItems,
    ...visibleFinanceItems,
    ...visibleReportItems,
    ...visibleSettingsItems,
  ];
  const currentItem = allVisibleItems.find((i) => i.id === activeSection) || allVisibleItems[0];
  const isSalesChildActive = PENJUALAN_IDS.has(activeSection);
  const isPaymentChildActive = PEMBAYARAN_IDS.has(activeSection);
  const isProductChildActive = PRODUK_IDS.has(activeSection);
  const isFinanceChildActive = KEUANGAN_IDS.has(activeSection);
  const isReportChildActive = LAPORAN_IDS.has(activeSection);
  const isSettingsChildActive = PENGATURAN_IDS.has(activeSection);

  const salesGroupOpen = openGroup === 'sales';
  const paymentGroupOpen = openGroup === 'payment';
  const productGroupOpen = openGroup === 'product';
  const financeGroupOpen = openGroup === 'finance';
  const reportGroupOpen = openGroup === 'report';
  const settingsGroupOpen = openGroup === 'settings';

  useEffect(() => {
    setOpenGroup(getGroupForSection(activeSection));
  }, [activeSection]);

  function toggleGroup(group: SidebarGroupKey) {
    setOpenGroup((prev) => (prev === group ? null : group));
  }

  function handleNavClick(id: PortalSection) {
    setOpenGroup(getGroupForSection(id));
    onSelectSection(id);
    setMobileOpen(false);
  }

  return (
    <div className="dashboard-mantis flex min-h-screen bg-[#FAFAFB] text-[#1D2129] dark:bg-[#0F172A] dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mantis Left Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-[256px] flex-col border-r border-[#E6E8EC] bg-white transition-transform duration-150 lg:sticky lg:top-0 lg:h-screen lg:shrink-0 dark:border-slate-800 dark:bg-slate-900 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex h-16 items-center gap-2.5 border-b border-[#E6E8EC] px-4 dark:border-slate-800">
          {businessSettings?.logoUrl && isSafeMediaUrl(businessSettings.logoUrl) && (
            <img
              src={businessSettings.logoUrl}
              alt={businessSettings.businessName || 'Logo'}
              referrerPolicy="no-referrer"
              className="h-8 w-8 shrink-0 rounded-lg object-contain bg-white p-0.5 border border-[#E6E8EC] dark:border-slate-700"
            />
          )}
          <div className="min-w-0">
            <div className="truncate font-display text-sm font-bold text-[#1D2129] dark:text-white">
              {businessSettings?.businessName || 'Media Creative Digital'}
            </div>
            <div className="truncate text-[11px] text-slate-400">
              Portal Operasional Terpadu
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => handleNavClick('overview')}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                activeSection === 'overview'
                  ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <LayoutDashboard className="h-4 w-4 shrink-0" />
              <span className="truncate">Dashboard</span>
            </button>

            {/* Grup Menu Penjualan (Accordion Slow Motion) */}
            {sidebarSalesItems.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={salesGroupOpen}
                  onClick={() => toggleGroup('sales')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors duration-300 whitespace-nowrap ${
                    isSalesChildActive
                      ? 'bg-[#F0F7FF] text-[#1677FF] dark:bg-blue-950/30 dark:text-blue-400'
                      : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Briefcase className="h-4 w-4 shrink-0" />
                    <span className="truncate">Penjualan</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      salesGroupOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    salesGroupOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`mt-1 ml-3 space-y-1 border-l border-[#E6E8EC] pl-2.5 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-slate-800 ${
                        salesGroupOpen ? 'translate-y-0' : '-translate-y-2'
                      }`}
                    >
                      {sidebarSalesItems.map((item) => {
                        const Icon = item.icon;
                        const isActive =
                          item.id === activeSection ||
                          (item.id === 'sales_orders' && activeSection === 'sales_order_create');
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Grup Menu Pembayaran (Dropdown) */}
            {visiblePaymentItems.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={paymentGroupOpen}
                  onClick={() => toggleGroup('payment')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors duration-300 whitespace-nowrap ${
                    isPaymentChildActive
                      ? 'bg-[#F0F7FF] text-[#1677FF] dark:bg-blue-950/30 dark:text-blue-400'
                      : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Wallet className="h-4 w-4 shrink-0" />
                    <span className="truncate">Pembayaran</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      paymentGroupOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    paymentGroupOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`mt-1 ml-3 space-y-1 border-l border-[#E6E8EC] pl-2.5 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-slate-800 ${
                        paymentGroupOpen ? 'translate-y-0' : '-translate-y-2'
                      }`}
                    >
                      {visiblePaymentItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.id === activeSection;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Grup Menu Produk (Dropdown) */}
            {visibleProductItems.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={productGroupOpen}
                  onClick={() => toggleGroup('product')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors duration-300 whitespace-nowrap ${
                    isProductChildActive
                      ? 'bg-[#F0F7FF] text-[#1677FF] dark:bg-blue-950/30 dark:text-blue-400'
                      : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Package className="h-4 w-4 shrink-0" />
                    <span className="truncate">Produk</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      productGroupOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    productGroupOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`mt-1 ml-3 space-y-1 border-l border-[#E6E8EC] pl-2.5 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-slate-800 ${
                        productGroupOpen ? 'translate-y-0' : '-translate-y-2'
                      }`}
                    >
                      {visibleProductItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.id === activeSection;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Grup Menu Keuangan (Dropdown) */}
            {visibleFinanceItems.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={financeGroupOpen}
                  onClick={() => toggleGroup('finance')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors duration-300 whitespace-nowrap ${
                    isFinanceChildActive
                      ? 'bg-[#F0F7FF] text-[#1677FF] dark:bg-blue-950/30 dark:text-blue-400'
                      : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <BarChart3 className="h-4 w-4 shrink-0" />
                    <span className="truncate">Keuangan</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      financeGroupOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    financeGroupOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`mt-1 ml-3 space-y-1 border-l border-[#E6E8EC] pl-2.5 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-slate-800 ${
                        financeGroupOpen ? 'translate-y-0' : '-translate-y-2'
                      }`}
                    >
                      {visibleFinanceItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.id === activeSection;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Grup Menu Laporan (Dropdown) */}
            {visibleReportItems.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={reportGroupOpen}
                  onClick={() => toggleGroup('report')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors duration-300 whitespace-nowrap ${
                    isReportChildActive
                      ? 'bg-[#F0F7FF] text-[#1677FF] dark:bg-blue-950/30 dark:text-blue-400'
                      : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">Laporan</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      reportGroupOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    reportGroupOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`mt-1 ml-3 space-y-1 border-l border-[#E6E8EC] pl-2.5 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-slate-800 ${
                        reportGroupOpen ? 'translate-y-0' : '-translate-y-2'
                      }`}
                    >
                      {visibleReportItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.id === activeSection;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Grup Menu Pengaturan (Dropdown) */}
            {visibleSettingsItems.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={settingsGroupOpen}
                  onClick={() => toggleGroup('settings')}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors duration-300 whitespace-nowrap ${
                    isSettingsChildActive
                      ? 'bg-[#F0F7FF] text-[#1677FF] dark:bg-blue-950/30 dark:text-blue-400'
                      : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Settings className="h-4 w-4 shrink-0" />
                    <span className="truncate">Pengaturan</span>
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      settingsGroupOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </button>

                <div
                  className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    settingsGroupOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div
                      className={`mt-1 ml-3 space-y-1 border-l border-[#E6E8EC] pl-2.5 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-slate-800 ${
                        settingsGroupOpen ? 'translate-y-0' : '-translate-y-2'
                      }`}
                    >
                      {visibleSettingsItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.id === activeSection;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </nav>
      </aside>

      {/* Main Content Frame */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mantis Top Header */}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[#E6E8EC] bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-500 hover:bg-[#F5F6F8] lg:hidden dark:hover:bg-slate-800"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="rounded-lg border border-[#E6E8EC] p-2 text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Ganti mode terang atau gelap"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <NavbarAvatarMenu
              user={user}
              onOpenSetting={onOpenSetting}
              onLogout={onLogout}
            />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">
          <nav
            aria-label="Breadcrumb"
            className="no-print mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
          >
            {activeSection === 'overview' ? (
              <span className="font-semibold text-[#1D2129] dark:text-white">Dashboard</span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleNavClick('overview')}
                  className="transition-colors hover:text-[#1677FF]"
                >
                  Dashboard
                </button>
                <span aria-hidden="true">/</span>
                {isSalesChildActive && (
                  <>
                    {user.role !== 'client' ? (
                      <button
                        type="button"
                        onClick={() => handleNavClick('sales_orders')}
                        className="transition-colors hover:text-[#1677FF]"
                      >
                        Penjualan
                      </button>
                    ) : (
                      <span>Penjualan</span>
                    )}
                    <span aria-hidden="true">/</span>
                  </>
                )}
                {isPaymentChildActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('billing_list')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Pembayaran
                    </button>
                    <span aria-hidden="true">/</span>
                  </>
                )}
                {isProductChildActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('products')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Produk
                    </button>
                    <span aria-hidden="true">/</span>
                  </>
                )}
                {isFinanceChildActive && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        handleNavClick(
                          user.role === 'partner' || user.role === 'partner_group'
                            ? 'commissions'
                            : 'finance',
                        )
                      }
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Keuangan
                    </button>
                    <span aria-hidden="true">/</span>
                  </>
                )}
                {isReportChildActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('sales_report')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Laporan
                    </button>
                    <span aria-hidden="true">/</span>
                  </>
                )}
                {isSettingsChildActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('business_settings')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Pengaturan
                    </button>
                    <span aria-hidden="true">/</span>
                  </>
                )}
                {activeSection === 'sales_order_create' ||
                (activeSection === 'sales_orders' && breadcrumbSubLabel) ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('sales_orders')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Penjualan (SO)
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      {activeSection === 'sales_order_create'
                        ? 'Buat Penjualan'
                        : breadcrumbSubLabel}
                    </span>
                  </>
                ) : activeSection === 'invoices' && breadcrumbSubLabel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('invoices')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Faktur &amp; Invoice
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      {breadcrumbSubLabel}
                    </span>
                  </>
                ) : activeSection === 'receive_payment' && breadcrumbSubLabel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('receive_payment')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Terima Pembayaran
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      {breadcrumbSubLabel}
                    </span>
                  </>
                ) : activeSection === 'products' && breadcrumbSubLabel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('products')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Katalog Produk
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      {breadcrumbSubLabel}
                    </span>
                  </>
                ) : activeSection === 'expenses' && breadcrumbSubLabel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('expenses')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Pengeluaran
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      {breadcrumbSubLabel}
                    </span>
                  </>
                ) : activeSection === 'sales_by_line_report' && breadcrumbSubLabel ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleNavClick('sales_by_line_report')}
                      className="transition-colors hover:text-[#1677FF]"
                    >
                      Rekap Penjualan per Lini Bisnis
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      {breadcrumbSubLabel}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    {activeSection === 'orders'
                      ? 'Order & Invoice'
                      : activeSection === 'sales_by_line_report'
                        ? 'Rekap Penjualan per Lini Bisnis'
                        : currentItem?.label}
                  </span>
                )}
              </>
            )}
          </nav>
          {children}
        </main>
      </div>
    </div>
  );
}
