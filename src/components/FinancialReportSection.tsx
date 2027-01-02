import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateShort, formatRupiah } from '../lib/api.ts';
import {
  CHART_COLORS,
  TOOLTIP_CONTENT_STYLE,
  formatCompactRupiah,
  truncateChartLabel,
} from '../lib/chart.ts';
import {
  allocateAmountByWeights,
  escapeCsvCell,
  getJakartaToday,
} from '../lib/salesAnalytics.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  CashBankAccount,
  CommissionRecord,
  CostCategory,
  CostEntry,
  ExpenseCategoryRecord,
  ExpenseTransaction,
  InvoicePaymentRecord,
  OrderRecord,
  Product,
  SalesInvoice,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { COST_CATEGORY_LABELS } from './ExpensesSection.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface FinancialReportSectionProps {
  businessLines: BusinessLine[];
  products?: Product[];
  cashBankAccounts: CashBankAccount[];
  invoicePayments: InvoicePaymentRecord[];
  salesInvoices: SalesInvoice[];
  orders: OrderRecord[];
  expenseTransactions: ExpenseTransaction[];
  costs: CostEntry[];
  commissions: CommissionRecord[];
  expenseCategories?: ExpenseCategoryRecord[];
}

const ORDERED_COST_CATEGORIES: CostCategory[] = [
  'produksi_vendor',
  'operasional',
  'infrastruktur_r2',
  'marketing',
  'kendaraan',
];

export function FinancialReportSection({
  businessLines,
  products = [],
  cashBankAccounts,
  invoicePayments,
  salesInvoices,
  orders,
  expenseTransactions,
  costs,
  commissions,
  expenseCategories = [],
}: FinancialReportSectionProps) {
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey | 'holding'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const p of invoicePayments) {
      if ((p.status ?? 'approved') !== 'approved') continue;
      if (p.paymentDate) set.add(p.paymentDate.slice(0, 7));
    }
    for (const o of orders) if (o.createdAt) set.add((o.paidAt || o.createdAt).slice(0, 7));
    for (const tx of expenseTransactions) if (tx.transactionDate) set.add(tx.transactionDate.slice(0, 7));
    for (const c of costs) if (c.expenseDate) set.add(c.expenseDate.slice(0, 7));
    return Array.from(set).sort().reverse();
  }, [invoicePayments, orders, expenseTransactions, costs]);

  const invoiceById = useMemo(() => {
    const map = new Map<string, SalesInvoice>();
    for (const inv of salesInvoices) map.set(inv.id, inv);
    return map;
  }, [salesInvoices]);

  const invoiceByNumber = useMemo(() => {
    const map = new Map<string, SalesInvoice>();
    for (const inv of salesInvoices) {
      map.set(inv.invoiceNumber.trim().toUpperCase(), inv);
    }
    return map;
  }, [salesInvoices]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const accountById = useMemo(() => {
    const map = new Map<string, CashBankAccount>();
    for (const acc of cashBankAccounts) map.set(acc.id, acc);
    return map;
  }, [cashBankAccounts]);

  const accountByNameLower = useMemo(() => {
    const map = new Map<string, CashBankAccount>();
    for (const acc of cashBankAccounts) {
      map.set(acc.name.trim().toLowerCase(), acc);
      map.set(`${acc.name} (${acc.bankName})`.trim().toLowerCase(), acc);
    }
    return map;
  }, [cashBankAccounts]);

  const blNameByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const bl of businessLines) map.set(bl.key, bl.name);
    return map;
  }, [businessLines]);

  const matchesDateAndQuery = (dateStr: string, ...textFields: Array<string | undefined>): boolean => {
    if (monthFilter !== 'all' && !dateStr.startsWith(monthFilter)) return false;
    if (dateFrom && dateStr < dateFrom) return false;
    if (dateTo && dateStr > dateTo) return false;
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const hit = textFields.some((f) => (f || '').toLowerCase().includes(q));
      if (!hit) return false;
    }
    return true;
  };

  // Realized Cash Inflows (split accurately across multi-line invoice items)
  const inflowStats = useMemo(() => {
    const entries: Array<{
      date: string;
      businessLineKey: BusinessLineKey | 'holding';
      businessLineName: string;
      cashBankAccountId?: string;
      cashBankName: string;
      amount: number;
    }> = [];
    const uniquePaymentIds = new Set<string>();

    const coveredInvoices = new Set<string>();
    for (const p of invoicePayments) {
      if ((p.status ?? 'approved') !== 'approved') continue;
      coveredInvoices.add(p.invoiceNumber.trim().toUpperCase());
      const inv =
        invoiceById.get(p.invoiceId) ??
        invoiceByNumber.get(p.invoiceNumber.trim().toUpperCase());
      if (inv && (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded')) {
        continue;
      }
      const matchedAcc = accountByNameLower.get((p.paymentMethod || '').trim().toLowerCase());

      if (inv && inv.items.length > 0) {
        const grouped = new Map<
          BusinessLineKey,
          { key: BusinessLineKey; name: string; weight: number; productNames: string[] }
        >();
        for (const it of inv.items) {
          const itemKey = it.businessLineKey || inv.businessLineKey;
          const itemName = blNameByKey.get(itemKey) || it.businessLineName || inv.businessLineName;
          const cur = grouped.get(itemKey) ?? {
            key: itemKey,
            name: itemName,
            weight: 0,
            productNames: [],
          };
          cur.weight += Math.max(0, it.subtotal ?? it.qty * it.unitPrice);
          if (it.productName) cur.productNames.push(it.productName);
          grouped.set(itemKey, cur);
        }
        const groups = Array.from(grouped.values());
        const amounts = allocateAmountByWeights(
          p.amount,
          groups.map((g) => g.weight),
        );

        groups.forEach((g, idx) => {
          if (lineFilter !== 'all' && g.key !== lineFilter) return;
          if (
            !matchesDateAndQuery(
              p.paymentDate,
              p.paymentNumber,
              p.invoiceNumber,
              p.customerName,
              g.name,
              p.paymentMethod,
              ...g.productNames,
            )
          ) {
            return;
          }
          uniquePaymentIds.add(p.id);
          entries.push({
            date: p.paymentDate,
            businessLineKey: g.key,
            businessLineName: g.name,
            cashBankAccountId: matchedAcc?.id,
            cashBankName: matchedAcc ? matchedAcc.name : p.paymentMethod,
            amount: amounts[idx],
          });
        });
        continue;
      }

      const blKey =
        inv?.businessLineKey ||
        businessLines.find((b) => b.name === p.businessLineName)?.key ||
        'holding';
      if (lineFilter !== 'all' && blKey !== lineFilter) continue;
      if (
        !matchesDateAndQuery(
          p.paymentDate,
          p.paymentNumber,
          p.invoiceNumber,
          p.customerName,
          p.businessLineName,
          p.paymentMethod,
        )
      ) {
        continue;
      }
      uniquePaymentIds.add(p.id);
      entries.push({
        date: p.paymentDate,
        businessLineKey: blKey,
        businessLineName: p.businessLineName,
        cashBankAccountId: matchedAcc?.id,
        cashBankName: matchedAcc ? matchedAcc.name : p.paymentMethod,
        amount: p.amount,
      });
    }

    for (const ord of orders) {
      if (ord.paymentStatus !== 'paid' || ord.orderStatus === 'dibatalkan') continue;
      if (coveredInvoices.has(ord.invoiceNumber.trim().toUpperCase())) continue;
      if (lineFilter !== 'all' && ord.businessLineKey !== lineFilter) continue;
      const paidDate = (ord.paidAt || ord.createdAt).slice(0, 10);
      if (
        !matchesDateAndQuery(
          paidDate,
          ord.invoiceNumber,
          ord.clientName,
          ord.productName,
          ord.businessLineName,
        )
      ) {
        continue;
      }
      const matchedAcc = ord.paymentMethodId
        ? accountById.get(ord.paymentMethodId)
        : accountByNameLower.get((ord.paymentMethodName || '').trim().toLowerCase());
      uniquePaymentIds.add(`ord-${ord.id}`);
      entries.push({
        date: paidDate,
        businessLineKey: ord.businessLineKey,
        businessLineName: ord.businessLineName,
        cashBankAccountId: matchedAcc?.id || ord.paymentMethodId,
        cashBankName: matchedAcc?.name || ord.paymentMethodName || 'Transfer Bank',
        amount: ord.totalAmount,
      });
    }

    return { entries, paymentCount: uniquePaymentIds.size };
  }, [
    invoicePayments,
    orders,
    invoiceById,
    invoiceByNumber,
    blNameByKey,
    businessLines,
    lineFilter,
    monthFilter,
    dateFrom,
    dateTo,
    searchQuery,
    accountById,
    accountByNameLower,
  ]);
  const inflowEntries = inflowStats.entries;

  // Realized Outflows (Approved ExpenseTransactions + CostEntry) & Pending Expenses
  // Splits legacy combined multi-line HPP CostEntry accurately by product baseCost * qty
  const outflowStats = useMemo(() => {
    const approvedRows: Array<{
      date: string;
      category: CostCategory;
      businessLineKey: BusinessLineKey | 'holding';
      businessLineName: string;
      cashBankAccountId?: string;
      amount: number;
    }> = [];
    const uniqueApprovedIds = new Set<string>();
    let pendingExpenseAmount = 0;
    let pendingExpenseCount = 0;

    for (const tx of expenseTransactions) {
      if (tx.status === 'rejected' || tx.sourceCommissionPayoutId) continue;
      for (const item of tx.items) {
        if (lineFilter !== 'all' && item.businessLineKey !== lineFilter) continue;
        if (
          !matchesDateAndQuery(
            tx.transactionDate,
            tx.code,
            item.activity,
            item.userName,
            item.businessLineName,
            item.notes,
            tx.notes,
          )
        ) {
          continue;
        }
        if (tx.status === 'pending') {
          pendingExpenseAmount += item.amount;
          pendingExpenseCount += 1;
          continue;
        }
        uniqueApprovedIds.add(`tx-${tx.id}-${item.id}`);
        approvedRows.push({
          date: tx.transactionDate,
          category: item.category,
          businessLineKey: item.businessLineKey,
          businessLineName: item.businessLineName,
          cashBankAccountId: item.cashBankAccountId,
          amount: item.amount,
        });
      }
    }

    for (const c of costs) {
      const linkedInv = c.invoiceNumber
        ? invoiceByNumber.get(c.invoiceNumber.trim().toUpperCase())
        : undefined;
      const isCombinedHpp =
        c.category === 'produksi_vendor' &&
        linkedInv &&
        new Set(linkedInv.items.map((it) => it.businessLineKey)).size > 1 &&
        /\+\d+\s+item/i.test(c.title);

      if (isCombinedHpp && linkedInv) {
        const grouped = new Map<
          BusinessLineKey,
          { key: BusinessLineKey; name: string; costWeight: number; subWeight: number; productNames: string[] }
        >();
        for (const it of linkedInv.items) {
          const itemKey = it.businessLineKey || linkedInv.businessLineKey;
          const itemName =
            blNameByKey.get(itemKey) || it.businessLineName || linkedInv.businessLineName;
          const catalogProd = it.productId ? productById.get(it.productId) : undefined;
          const cur = grouped.get(itemKey) ?? {
            key: itemKey,
            name: itemName,
            costWeight: 0,
            subWeight: 0,
            productNames: [],
          };
          cur.costWeight += Math.max(0, (catalogProd?.baseCost ?? 0) * it.qty);
          cur.subWeight += Math.max(0, it.subtotal ?? it.qty * it.unitPrice);
          if (it.productName) cur.productNames.push(it.productName);
          grouped.set(itemKey, cur);
        }
        const groups = Array.from(grouped.values());
        const useCostWeights = groups.some((g) => g.costWeight > 0);
        const amounts = allocateAmountByWeights(
          c.amount,
          groups.map((g) => (useCostWeights ? g.costWeight : g.subWeight)),
        );

        groups.forEach((g, idx) => {
          if (lineFilter !== 'all' && g.key !== lineFilter) return;
          if (
            !matchesDateAndQuery(
              c.expenseDate,
              c.title,
              c.invoiceNumber,
              g.name,
              c.notes,
              ...g.productNames,
            )
          ) {
            return;
          }
          uniqueApprovedIds.add(`cost-${c.id}`);
          approvedRows.push({
            date: c.expenseDate,
            category: c.category,
            businessLineKey: g.key,
            businessLineName: g.name,
            cashBankAccountId: c.cashBankAccountId,
            amount: amounts[idx],
          });
        });
        continue;
      }

      if (lineFilter !== 'all' && c.businessLineKey !== lineFilter) continue;
      if (!matchesDateAndQuery(c.expenseDate, c.title, c.invoiceNumber, c.businessLineName, c.notes)) {
        continue;
      }
      uniqueApprovedIds.add(`cost-${c.id}`);
      approvedRows.push({
        date: c.expenseDate,
        category: c.category,
        businessLineKey: c.businessLineKey,
        businessLineName: c.businessLineName,
        cashBankAccountId: c.cashBankAccountId,
        amount: c.amount,
      });
    }

    return {
      approvedRows,
      approvedItemCount: uniqueApprovedIds.size,
      pendingExpenseAmount,
      pendingExpenseCount,
    };
  }, [
    expenseTransactions,
    costs,
    invoiceByNumber,
    productById,
    blNameByKey,
    lineFilter,
    monthFilter,
    dateFrom,
    dateTo,
    searchQuery,
  ]);

  // Partner Commissions in scope (tracked per business line too)
  const commissionSummary = useMemo(() => {
    let paid = 0;
    let pending = 0;
    const paidByLine = new Map<string, number>();
    for (const c of commissions) {
      const blKey = businessLines.find((b) => b.name === c.businessLineName)?.key || 'holding';
      if (lineFilter !== 'all' && blKey !== lineFilter) continue;
      const day = (c.paidAt || c.createdAt).slice(0, 10);
      if (!matchesDateAndQuery(day, c.invoiceNumber, c.partnerName, c.partnerCode, c.productName)) {
        continue;
      }
      if (c.status === 'paid') {
        paid += c.commissionAmount;
        paidByLine.set(blKey, (paidByLine.get(blKey) ?? 0) + c.commissionAmount);
      } else {
        pending += c.commissionAmount;
      }
    }
    return { paid, pending, total: paid + pending, paidByLine };
  }, [commissions, businessLines, lineFilter, monthFilter, dateFrom, dateTo, searchQuery]);

  // Accounts Receivable (Piutang belum lunas, split accurately by item business line)
  const outstandingReceivable = useMemo(() => {
    let total = 0;
    const invoiceIds = new Set<string>();
    for (const inv of salesInvoices) {
      if (
        inv.paymentStatus === 'paid' ||
        inv.paymentStatus === 'refunded' ||
        inv.paymentStatus === 'void'
      ) {
        continue;
      }
      const paid = Math.max(0, inv.paidAmount ?? 0);
      const remaining = Math.max(0, inv.remainingAmount ?? inv.totalAmount - paid);
      if (remaining <= 0) continue;

      if (inv.items.length > 0) {
        const grouped = new Map<
          BusinessLineKey,
          { key: BusinessLineKey; name: string; weight: number; productNames: string[] }
        >();
        for (const it of inv.items) {
          const itemKey = it.businessLineKey || inv.businessLineKey;
          const itemName = blNameByKey.get(itemKey) || it.businessLineName || inv.businessLineName;
          const cur = grouped.get(itemKey) ?? {
            key: itemKey,
            name: itemName,
            weight: 0,
            productNames: [],
          };
          cur.weight += Math.max(0, it.subtotal ?? it.qty * it.unitPrice);
          if (it.productName) cur.productNames.push(it.productName);
          grouped.set(itemKey, cur);
        }
        const groups = Array.from(grouped.values());
        const amounts = allocateAmountByWeights(
          remaining,
          groups.map((g) => g.weight),
        );
        groups.forEach((g, idx) => {
          if (lineFilter !== 'all' && g.key !== lineFilter) return;
          if (
            !matchesDateAndQuery(
              inv.invoiceDate,
              inv.invoiceNumber,
              inv.soNumber,
              inv.customerName,
              g.name,
              ...g.productNames,
            )
          ) {
            return;
          }
          total += amounts[idx];
          invoiceIds.add(inv.id);
        });
      } else {
        if (lineFilter !== 'all' && inv.businessLineKey !== lineFilter) continue;
        if (
          !matchesDateAndQuery(
            inv.invoiceDate,
            inv.invoiceNumber,
            inv.soNumber,
            inv.customerName,
            inv.businessLineName,
          )
        ) {
          continue;
        }
        total += remaining;
        invoiceIds.add(inv.id);
      }
    }
    return { total, invoiceCount: invoiceIds.size };
  }, [salesInvoices, blNameByKey, lineFilter, monthFilter, dateFrom, dateTo, searchQuery]);

  const totalCashBalance = useMemo(
    () => cashBankAccounts.filter((a) => a.isActive).reduce((s, a) => s + (a.balance ?? 0), 0),
    [cashBankAccounts],
  );

  const categoryLabelMap = useMemo(() => {
    const map: Record<string, string> = { ...COST_CATEGORY_LABELS };
    for (const c of expenseCategories) {
      map[c.key] = c.name;
    }
    return map;
  }, [expenseCategories]);

  // Category breakdown
  const byCategory = useMemo(() => {
    const map = new Map<CostCategory, { category: CostCategory; label: string; count: number; amount: number }>();
    const seedKeys =
      expenseCategories.length > 0
        ? expenseCategories.filter((c) => c.isActive).map((c) => c.key)
        : ORDERED_COST_CATEGORIES;
    for (const cat of seedKeys) {
      map.set(cat, {
        category: cat,
        label: categoryLabelMap[cat] || cat,
        count: 0,
        amount: 0,
      });
    }
    for (const row of outflowStats.approvedRows) {
      const item = map.get(row.category) ?? {
        category: row.category,
        label: categoryLabelMap[row.category] || row.category,
        count: 0,
        amount: 0,
      };
      item.count += 1;
      item.amount += row.amount;
      map.set(row.category, item);
    }
    return Array.from(map.values());
  }, [outflowStats.approvedRows, expenseCategories, categoryLabelMap]);

  const totals = useMemo(() => {
    const revenue = inflowEntries.reduce((s, r) => s + r.amount, 0);
    const expenses = outflowStats.approvedRows.reduce((s, r) => s + r.amount, 0);
    const netProfit = revenue - expenses - commissionSummary.paid;
    const marginPct = revenue > 0 ? Math.round((netProfit / revenue) * 100) : 0;
    return { revenue, expenses, netProfit, marginPct };
  }, [inflowEntries, outflowStats.approvedRows, commissionSummary.paid]);

  // Business Line Financial Table (including Holding)
  const byBusinessLine = useMemo(() => {
    const map = new Map<
      string,
      { key: string; name: string; revenue: number; expense: number; net: number }
    >();
    for (const bl of businessLines) {
      map.set(bl.key, { key: bl.key, name: bl.name, revenue: 0, expense: 0, net: 0 });
    }
    map.set('holding', {
      key: 'holding',
      name: 'Holding (Media Creative Digital)',
      revenue: 0,
      expense: 0,
      net: 0,
    });

    for (const r of inflowEntries) {
      const cur = map.get(r.businessLineKey) ?? {
        key: r.businessLineKey,
        name: r.businessLineName,
        revenue: 0,
        expense: 0,
        net: 0,
      };
      cur.revenue += r.amount;
      map.set(r.businessLineKey, cur);
    }

    for (const r of outflowStats.approvedRows) {
      const cur = map.get(r.businessLineKey) ?? {
        key: r.businessLineKey,
        name: r.businessLineName,
        revenue: 0,
        expense: 0,
        net: 0,
      };
      cur.expense += r.amount;
      map.set(r.businessLineKey, cur);
    }

    for (const [blKey, commPaid] of commissionSummary.paidByLine.entries()) {
      const cur = map.get(blKey) ?? {
        key: blKey,
        name: blNameByKey.get(blKey) || blKey,
        revenue: 0,
        expense: 0,
        net: 0,
      };
      cur.expense += commPaid;
      map.set(blKey, cur);
    }

    return Array.from(map.values())
      .map((row) => ({ ...row, net: row.revenue - row.expense }))
      .filter((row) => row.revenue > 0 || row.expense > 0 || row.key !== 'holding');
  }, [businessLines, inflowEntries, outflowStats.approvedRows, commissionSummary.paidByLine, blNameByKey]);

  // Cash & Bank Movement & Balance Position
  const cashBankPosition = useMemo(() => {
    return cashBankAccounts.map((acc) => {
      const periodIn = inflowEntries
        .filter((e) => e.cashBankAccountId === acc.id)
        .reduce((s, e) => s + e.amount, 0);
      const periodOut = outflowStats.approvedRows
        .filter((e) => e.cashBankAccountId === acc.id)
        .reduce((s, e) => s + e.amount, 0);
      return {
        ...acc,
        periodIn,
        periodOut,
      };
    });
  }, [cashBankAccounts, inflowEntries, outflowStats.approvedRows]);

  function handleExportCsv() {
    const lines = [
      ['Bagian', 'Keterangan', 'Jumlah (Rp)'].map(escapeCsvCell).join(','),
      ['Laba Rugi', 'Total Pemasukan Realisasi', totals.revenue].map(escapeCsvCell).join(','),
      ...byCategory.map((cat) =>
        ['Beban Kategori', cat.label, cat.amount].map(escapeCsvCell).join(','),
      ),
      ['Laba Rugi', 'Komisi Partner Dibayarkan', commissionSummary.paid].map(escapeCsvCell).join(','),
      ['Laba Rugi', 'Laba / Surplus Bersih', totals.netProfit].map(escapeCsvCell).join(','),
      ['Neraca Kas', 'Total Saldo Kas & Bank Aktif', totalCashBalance].map(escapeCsvCell).join(','),
      ['Neraca Kas', 'Total Piutang Belum Tertagih', outstandingReceivable.total].map(escapeCsvCell).join(','),
      ...cashBankPosition.map((acc) =>
        ['Saldo Kas/Bank', `${acc.name} (${acc.bankName})`, acc.balance ?? 0]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `laporan-keuangan-${getJakartaToday()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Header & Export Actions */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-semibold text-[#1D2129] dark:text-white">
            Laporan Keuangan
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Ikhtisar laba rugi, realisasi pengeluaran per kategori, performa unit bisnis, dan posisi saldo Kas &amp; Bank.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] transition-colors hover:bg-[#F5F6F8] whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Cetak Laporan</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="no-print">
        <PageFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Cari invoice, aktivitas pengeluaran, pelanggan, atau catatan..."
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          filters={
            <>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label="Filter Periode Bulan"
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Periode</option>
                {availableMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    Periode {ym}
                  </option>
                ))}
              </select>

              <select
                value={lineFilter}
                onChange={(e) =>
                  setLineFilter(e.target.value as 'all' | BusinessLineKey | 'holding')
                }
                aria-label="Filter Unit Bisnis"
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Unit Bisnis</option>
                {businessLines.map((bl) => (
                  <option key={bl.key} value={bl.key}>
                    {bl.name}
                  </option>
                ))}
                <option value="holding">Holding</option>
              </select>
            </>
          }
        />
      </div>

      {/* Visualisasi Grafik (tanpa KPI card) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                Pemasukan, Pengeluaran &amp; Laba per Lini
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Margin bersih {totals.marginPct}% · Saldo Kas/Bank {formatRupiah(totalCashBalance)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-mono-tabular font-semibold text-[#16A34A] dark:text-emerald-400">
                +{formatRupiah(totals.revenue)}
              </span>
              <span className="font-mono-tabular font-semibold text-[#DC2626] dark:text-rose-400">
                -{formatRupiah(totals.expenses)}
              </span>
              <span
                className={`font-mono-tabular font-bold ${
                  totals.netProfit >= 0
                    ? 'text-[#1677FF] dark:text-blue-400'
                    : 'text-[#DC2626] dark:text-rose-400'
                }`}
              >
                Laba {formatRupiah(totals.netProfit)}
              </span>
            </div>
          </div>

          {byBusinessLine.length === 0 ? (
            <div className="flex h-[290px] items-center justify-center text-xs text-slate-400">
              Belum ada arus kas pada periode ini.
            </div>
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={byBusinessLine.map((b) => ({
                    name: truncateChartLabel(b.name.replace(' (Media Creative Digital)', ''), 14),
                    fullName: b.name,
                    pemasukan: b.revenue,
                    pengeluaran: b.expense,
                    laba: b.net,
                  }))}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={formatCompactRupiah}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <Tooltip
                    labelFormatter={(_label, payload) => String(payload?.[0]?.payload?.fullName || _label)}
                    formatter={(value: unknown, name: unknown) => [
                      formatRupiah(Number(value || 0)),
                      name === 'pemasukan'
                        ? 'Pemasukan'
                        : name === 'pengeluaran'
                          ? 'Pengeluaran & Komisi'
                          : 'Laba / Surplus',
                    ]}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                  />
                  <Legend
                    formatter={(value) =>
                      value === 'pemasukan'
                        ? 'Pemasukan'
                        : value === 'pengeluaran'
                          ? 'Pengeluaran'
                          : 'Laba Bersih'
                    }
                    wrapperStyle={{ fontSize: '12px' }}
                  />
                  <Bar dataKey="pemasukan" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="pengeluaran" fill="#F43F5E" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="laba" fill="#1677FF" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Komposisi Pengeluaran per Kategori
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {inflowStats.paymentCount} pembayaran masuk · Piutang aktif {formatRupiah(outstandingReceivable.total)}
            </p>
          </div>

          {byCategory.filter((c) => c.amount > 0).length === 0 ? (
            <div className="flex h-[210px] items-center justify-center text-xs text-slate-400">
              Belum ada pengeluaran tercatat pada periode ini.
            </div>
          ) : (
            <div className="h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={byCategory
                      .filter((c) => c.amount > 0)
                      .map((c) => ({ name: c.label, value: c.amount }))}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {byCategory
                      .filter((c) => c.amount > 0)
                      .map((entry, idx) => (
                        <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: unknown) => formatRupiah(Number(value || 0))}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="mt-2 space-y-1.5 border-t border-[#E6E8EC] pt-3 text-xs dark:border-slate-800">
            {byCategory
              .filter((c) => c.amount > 0)
              .map((entry, idx) => (
                <div key={entry.category} className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="truncate">{entry.label}</span>
                  </span>
                  <span className="font-mono-tabular shrink-0 font-semibold text-[#1D2129] dark:text-white">
                    {formatRupiah(entry.amount)}
                  </span>
                </div>
              ))}
          </div>
        </section>
      </div>

      {/* Ringkasan Laba Rugi & Pengeluaran per Kategori */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Ringkasan Laba Rugi (Income Statement)
            </h2>
          </div>
          <div className="divide-y divide-[#E6E8EC] text-xs dark:divide-slate-800">
            <div className="flex items-center justify-between px-5 py-3">
              <span className="font-medium text-[#1D2129] dark:text-white">
                Pendapatan Realisasi (Pembayaran &amp; Order Lunas)
              </span>
              <span className="font-mono-tabular font-semibold text-[#16A34A] dark:text-emerald-400">
                {formatRupiah(totals.revenue)}
              </span>
            </div>

            {byCategory.map((cat) => (
              <div key={cat.category} className="flex items-center justify-between px-5 py-2.5">
                <span className="text-slate-600 dark:text-slate-300">
                  Beban {cat.label}{' '}
                  <span className="font-mono-tabular text-[11px] text-slate-400">
                    ({cat.count} item)
                  </span>
                </span>
                <span className="font-mono-tabular text-slate-700 dark:text-slate-200">
                  {cat.amount > 0 ? `- ${formatRupiah(cat.amount)}` : formatRupiah(0)}
                </span>
              </div>
            ))}

            <div className="flex items-center justify-between px-5 py-2.5">
              <span className="text-slate-600 dark:text-slate-300">
                Komisi Partner Dibayarkan
                {commissionSummary.pending > 0 && (
                  <span className="ml-1.5 text-[11px] text-slate-400">
                    · Terhutang {formatRupiah(commissionSummary.pending)}
                  </span>
                )}
              </span>
              <span className="font-mono-tabular text-slate-700 dark:text-slate-200">
                {commissionSummary.paid > 0
                  ? `- ${formatRupiah(commissionSummary.paid)}`
                  : formatRupiah(0)}
              </span>
            </div>

            <div className="flex items-center justify-between bg-[#FAFAFB] px-5 py-3.5 dark:bg-slate-800/60">
              <span className="font-semibold text-[#1D2129] dark:text-white">
                Laba / Surplus Bersih Periode
              </span>
              <span
                className={`font-mono-tabular text-sm font-bold ${
                  totals.netProfit >= 0
                    ? 'text-[#1677FF] dark:text-blue-400'
                    : 'text-[#DC2626] dark:text-rose-400'
                }`}
              >
                {formatRupiah(totals.netProfit)}
              </span>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Performa Keuangan per Unit Bisnis &amp; Holding
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">Unit / Lini Bisnis</th>
                  <th className="px-3 py-2.5 text-right">Pemasukan</th>
                  <th className="px-3 py-2.5 text-right">Pengeluaran</th>
                  <th className="px-4 py-2.5 text-right">Surplus / Laba</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {byBusinessLine.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      Belum ada pergerakan keuangan pada periode ini.
                    </td>
                  </tr>
                ) : (
                  byBusinessLine.map((row) => (
                    <tr key={row.key} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-medium text-[#1D2129] dark:text-white">
                        {row.name}
                      </td>
                      <td className="font-mono-tabular px-3 py-2.5 text-right text-[#16A34A] dark:text-emerald-400">
                        {formatRupiah(row.revenue)}
                      </td>
                      <td className="font-mono-tabular px-3 py-2.5 text-right text-[#DC2626] dark:text-rose-400">
                        {formatRupiah(row.expense)}
                      </td>
                      <td
                        className={`font-mono-tabular px-4 py-2.5 text-right font-semibold ${
                          row.net >= 0
                            ? 'text-[#1D2129] dark:text-white'
                            : 'text-[#DC2626] dark:text-rose-400'
                        }`}
                      >
                        {formatRupiah(row.net)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Posisi Saldo Kas & Bank */}
      <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Posisi Saldo &amp; Mutasi Akun Kas &amp; Bank
          </h2>
          <span className="text-[11px] text-slate-400">
            Update per {formatDateShort(getJakartaToday())}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Akun Kas / Bank</th>
                <th className="px-3 py-3">No. Rekening / Atas Nama</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Masuk (Periode)</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Keluar (Periode)</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Saldo Saat Ini</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {cashBankPosition.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Belum ada akun Kas &amp; Bank terdaftar.
                  </td>
                </tr>
              ) : (
                cashBankPosition.map((acc) => (
                  <tr key={acc.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <BankLogoBadge
                          bankLogoSlug={acc.bankLogoSlug}
                          bankName={acc.bankName}
                          accountType={acc.accountType}
                          size="sm"
                        />
                        <div>
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {acc.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {acc.code} · {acc.bankName}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                      <span className="font-mono-tabular">{acc.accountNumber || '-'}</span>
                      {acc.accountHolder ? ` · ${acc.accountHolder}` : ''}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-[#16A34A] whitespace-nowrap dark:text-emerald-400">
                      {acc.periodIn > 0 ? `+ ${formatRupiah(acc.periodIn)}` : '-'}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-[#DC2626] whitespace-nowrap dark:text-rose-400">
                      {acc.periodOut > 0 ? `- ${formatRupiah(acc.periodOut)}` : '-'}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right font-semibold text-[#1D2129] whitespace-nowrap dark:text-white">
                      {formatRupiah(acc.balance ?? 0)}
                    </td>
                    <td
                      className={`px-4 py-3 font-medium whitespace-nowrap ${
                        acc.isActive
                          ? 'text-[#16A34A] dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {acc.isActive ? 'Aktif' : 'Nonaktif'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
