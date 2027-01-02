import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { formatDateShort, formatRupiah, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import type {
  CashBankAccount,
  CostCategory,
  CostEntry,
  ExpenseCategoryRecord,
  ExpenseTransaction,
  InvoicePaymentRecord,
  OrderRecord,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { COST_CATEGORY_LABELS } from './ExpensesSection.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface CashTransactionsSectionProps {
  cashBankAccounts: CashBankAccount[];
  invoicePayments: InvoicePaymentRecord[];
  orders: OrderRecord[];
  expenseTransactions: ExpenseTransaction[];
  costs: CostEntry[];
  expenseCategories?: ExpenseCategoryRecord[];
}

export type CashTransactionDirection = 'in' | 'out';

interface UnifiedCashTransactionRow {
  id: string;
  direction: CashTransactionDirection;
  date: string;
  sortTimestamp: string;
  code: string;
  referenceCode?: string;
  sourceLabel: string;
  title: string;
  categoryLabel?: string;
  partyName: string;
  businessLineName: string;
  cashBankAccountId?: string;
  cashBankName: string;
  amount: number;
  status: 'settled' | 'pending';
  statusLabel: string;
  notes: string;
  actorName: string;
  proofUrl?: string;
}

function formatVehicleOrExpenseNotes(params: {
  category: CostCategory;
  isVehicleCategory?: boolean;
  purchaseDate?: string;
  vehiclePlate?: string;
  fuelLiters?: number;
  notes?: string;
}): string {
  const parts: string[] = [];
  if (params.purchaseDate?.trim()) {
    parts.push(`Tgl Beli: ${formatDateShort(params.purchaseDate.trim())}`);
  }
  if (params.isVehicleCategory ?? params.category === 'kendaraan') {
    if (params.vehiclePlate?.trim()) {
      parts.push(`Nopol: ${params.vehiclePlate.trim().toUpperCase()}`);
    }
    if (params.fuelLiters !== undefined && params.fuelLiters > 0) {
      parts.push(`${params.fuelLiters} Liter`);
    }
  }
  if (params.notes?.trim()) {
    parts.push(params.notes.trim());
  }
  return parts.join(' · ');
}

export function CashTransactionsSection({
  cashBankAccounts,
  invoicePayments,
  orders,
  expenseTransactions,
  costs,
  expenseCategories = [],
}: CashTransactionsSectionProps) {
  const [directionFilter, setDirectionFilter] = useState<'all' | CashTransactionDirection>('all');
  const [cashBankFilter, setCashBankFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [detailRow, setDetailRow] = useState<UnifiedCashTransactionRow | null>(null);

  useEffect(() => {
    if (!detailRow) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailRow(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [detailRow]);

  const accountById = useMemo(() => {
    const map = new Map<string, CashBankAccount>();
    for (const acc of cashBankAccounts) {
      map.set(acc.id, acc);
    }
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

  const categoryLabelMap = useMemo(() => {
    const map: Record<string, string> = { ...COST_CATEGORY_LABELS };
    for (const c of expenseCategories) {
      map[c.key] = c.name;
    }
    return map;
  }, [expenseCategories]);

  const vehicleCategoryKeys = useMemo(() => {
    const set = new Set<string>(['kendaraan']);
    for (const c of expenseCategories) {
      if (c.requiresVehicleDetails) set.add(c.key);
    }
    return set;
  }, [expenseCategories]);

  const allTransactions = useMemo<UnifiedCashTransactionRow[]>(() => {
    const rows: UnifiedCashTransactionRow[] = [];

    // 1. Pemasukan dari Penerimaan Pembayaran Invoice (DP / Cicil / Lunas)
    const coveredInvoiceNumbers = new Set<string>();
    for (const p of invoicePayments) {
      if ((p.status ?? 'approved') !== 'approved') continue;
      coveredInvoiceNumbers.add(p.invoiceNumber.trim().toUpperCase());
      const matchedAcc = accountByNameLower.get((p.paymentMethod || '').trim().toLowerCase());
      const typeLabel =
        p.paymentType === 'dp' ? 'DP' : p.paymentType === 'cicil' ? 'Cicilan' : 'Pelunasan';

      rows.push({
        id: `in-pay-${p.id}`,
        direction: 'in',
        date: p.paymentDate,
        sortTimestamp: p.createdAt || `${p.paymentDate}T00:00:00Z`,
        code: p.paymentNumber,
        referenceCode: `${p.invoiceNumber}${p.soNumber ? ` · ${p.soNumber}` : ''}`,
        sourceLabel: 'Terima Pembayaran',
        title: `Pembayaran ${typeLabel} — ${p.customerName}`,
        categoryLabel: `Pembayaran ${typeLabel}`,
        partyName: p.customerName,
        businessLineName: p.businessLineName,
        cashBankAccountId: matchedAcc?.id,
        cashBankName: matchedAcc ? `${matchedAcc.name} (${matchedAcc.bankName})` : p.paymentMethod,
        amount: p.amount,
        status: 'settled',
        statusLabel: 'Diterima',
        notes: p.notes || '',
        actorName: p.receivedBy,
      });
    }

    // 2. Pemasukan dari Order Etalase berstatus Lunas yang belum tercatat di invoicePayments
    for (const ord of orders) {
      if (ord.paymentStatus !== 'paid') continue;
      if (coveredInvoiceNumbers.has(ord.invoiceNumber.trim().toUpperCase())) continue;

      const matchedAcc = ord.paymentMethodId
        ? accountById.get(ord.paymentMethodId)
        : accountByNameLower.get((ord.paymentMethodName || '').trim().toLowerCase());
      const paidDate = (ord.paidAt || ord.createdAt).slice(0, 10);

      rows.push({
        id: `in-ord-${ord.id}`,
        direction: 'in',
        date: paidDate,
        sortTimestamp: ord.paidAt || ord.createdAt,
        code: ord.invoiceNumber,
        referenceCode: 'Order Etalase',
        sourceLabel: 'Order Etalase',
        title: `${ord.productName} (${ord.quantity}x)`,
        categoryLabel: 'Penjualan Produk',
        partyName: ord.clientName,
        businessLineName: ord.businessLineName,
        cashBankAccountId: matchedAcc?.id || ord.paymentMethodId,
        cashBankName: matchedAcc
          ? `${matchedAcc.name} (${matchedAcc.bankName})`
          : ord.paymentMethodName || 'Transfer Bank',
        amount: ord.totalAmount,
        status: 'settled',
        statusLabel: 'Lunas',
        notes: ord.notes || '',
        actorName: ord.partnerName || ord.clientName,
        proofUrl: ord.paymentProofUrl,
      });
    }

    // 3. Pengeluaran dari Menu Pengeluaran (Multi-line Expense Transactions)
    for (const tx of expenseTransactions) {
      if (tx.status === 'rejected') continue;
      const isApproved = tx.status === 'approved';

      for (const item of tx.items) {
        const matchedAcc = item.cashBankAccountId ? accountById.get(item.cashBankAccountId) : undefined;
        const formattedNotes = formatVehicleOrExpenseNotes({
          category: item.category,
          isVehicleCategory: vehicleCategoryKeys.has(item.category),
          purchaseDate: item.purchaseDate,
          vehiclePlate: item.vehiclePlate,
          fuelLiters: item.fuelLiters,
          notes: item.notes,
        });

        rows.push({
          id: `out-exp-${tx.id}-${item.id}`,
          direction: 'out',
          date: tx.transactionDate,
          sortTimestamp: tx.approvedAt || tx.createdAt || `${tx.transactionDate}T00:00:00Z`,
          code: tx.code,
          referenceCode: categoryLabelMap[item.category] || item.category,
          sourceLabel: 'Pengeluaran',
          title: item.activity,
          categoryLabel: categoryLabelMap[item.category] || item.category,
          partyName: item.userName,
          businessLineName: item.businessLineName,
          cashBankAccountId: item.cashBankAccountId,
          cashBankName: matchedAcc
            ? `${matchedAcc.name} (${matchedAcc.bankName})`
            : item.cashBankAccountName || '-',
          amount: item.amount,
          status: isApproved ? 'settled' : 'pending',
          statusLabel: isApproved ? 'Disetujui' : 'Pending',
          notes: formattedNotes || tx.notes || '',
          actorName: isApproved && tx.approvedBy ? `${tx.recordedBy} (Acc: ${tx.approvedBy})` : tx.recordedBy,
          proofUrl: item.proofUrl,
        });
      }
    }

    // 4. Pengeluaran langsung dari Keuangan & Cost
    for (const c of costs) {
      const matchedAcc = c.cashBankAccountId ? accountById.get(c.cashBankAccountId) : undefined;
      rows.push({
        id: `out-cost-${c.id}`,
        direction: 'out',
        date: c.expenseDate,
        sortTimestamp: c.createdAt || `${c.expenseDate}T00:00:00Z`,
        code: c.invoiceNumber || c.id.toUpperCase(),
        referenceCode: categoryLabelMap[c.category] || c.category,
        sourceLabel: 'Keuangan & Cost',
        title: c.title,
        categoryLabel: categoryLabelMap[c.category] || c.category,
        partyName: c.recordedBy,
        businessLineName: c.businessLineName,
        cashBankAccountId: c.cashBankAccountId,
        cashBankName: matchedAcc
          ? `${matchedAcc.name} (${matchedAcc.bankName})`
          : c.cashBankAccountName || '-',
        amount: c.amount,
        status: 'settled',
        statusLabel: 'Tercatat',
        notes: c.notes || '',
        actorName: c.recordedBy,
        proofUrl: c.proofUrl,
      });
    }

    return rows.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.sortTimestamp.localeCompare(a.sortTimestamp);
    });
  }, [accountById, accountByNameLower, costs, expenseTransactions, invoicePayments, orders]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTransactions.filter((row) => {
      if (directionFilter !== 'all' && row.direction !== directionFilter) return false;
      if (cashBankFilter !== 'all') {
        const selectedAcc = accountById.get(cashBankFilter);
        const matchesId = row.cashBankAccountId === cashBankFilter;
        const matchesName =
          selectedAcc && row.cashBankName.toLowerCase().includes(selectedAcc.name.toLowerCase());
        if (!matchesId && !matchesName) return false;
      }
      if (dateFrom && row.date < dateFrom) return false;
      if (dateTo && row.date > dateTo) return false;
      if (!q) return true;

      return (
        row.code.toLowerCase().includes(q) ||
        (row.referenceCode || '').toLowerCase().includes(q) ||
        row.sourceLabel.toLowerCase().includes(q) ||
        row.title.toLowerCase().includes(q) ||
        row.partyName.toLowerCase().includes(q) ||
        row.businessLineName.toLowerCase().includes(q) ||
        row.cashBankName.toLowerCase().includes(q) ||
        row.notes.toLowerCase().includes(q) ||
        row.actorName.toLowerCase().includes(q)
      );
    });
  }, [allTransactions, directionFilter, cashBankFilter, accountById, dateFrom, dateTo, searchQuery]);

  const displayedTransactions = useMemo(
    () => filteredTransactions.slice(0, pageSize),
    [filteredTransactions, pageSize],
  );

  const summary = useMemo(() => {
    let totalIn = 0;
    let countIn = 0;
    let totalOutRealized = 0;
    let totalOutPending = 0;
    let countOut = 0;

    for (const row of filteredTransactions) {
      if (row.direction === 'in') {
        totalIn += row.amount;
        countIn += 1;
      } else {
        countOut += 1;
        if (row.status === 'settled') {
          totalOutRealized += row.amount;
        } else {
          totalOutPending += row.amount;
        }
      }
    }

    return {
      totalIn,
      countIn,
      totalOutRealized,
      totalOutPending,
      countOut,
      netCash: totalIn - totalOutRealized,
    };
  }, [filteredTransactions]);

  return (
    <div className="space-y-4">
      {/* Metric Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Pemasukan
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {formatRupiah(summary.totalIn)}
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">
            {summary.countIn} transaksi kas masuk
          </span>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Pengeluaran
            </span>
            <TrendingDown className="h-4 w-4 text-rose-500" />
          </div>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-rose-600 dark:text-rose-400">
            {formatRupiah(summary.totalOutRealized)}
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">
            {summary.countOut} rincian keluar
            {summary.totalOutPending > 0
              ? ` · Pending ${formatRupiah(summary.totalOutPending)}`
              : ''}
          </span>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Arus Kas Bersih (Net)
            </span>
            <Wallet className="h-4 w-4 text-[#1677FF]" />
          </div>
          <div
            className={`font-mono-tabular mt-2 text-xl font-bold ${
              summary.netCash >= 0
                ? 'text-[#1677FF] dark:text-blue-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {summary.netCash < 0 ? '-' : ''}
            {formatRupiah(Math.abs(summary.netCash))}
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">
            Pemasukan dikurangi pengeluaran disetujui
          </span>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Rincian Transaksi
          </span>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-[#1D2129] dark:text-white">
            {filteredTransactions.length} Transaksi
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">
            {summary.countIn} Pemasukan · {summary.countOut} Pengeluaran
          </span>
        </div>
      </div>

      {/* Filter Bar */}
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode, uraian/aktivitas, pelanggan/PIC, market, atau kas/bank..."
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <>
            <select
              value={directionFilter}
              onChange={(e) =>
                setDirectionFilter(e.target.value as 'all' | CashTransactionDirection)
              }
              aria-label="Filter Pemasukan atau Pengeluaran"
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua (Pemasukan &amp; Pengeluaran)</option>
              <option value="in">Pemasukan</option>
              <option value="out">Pengeluaran</option>
            </select>

            <select
              value={cashBankFilter}
              onChange={(e) => setCashBankFilter(e.target.value)}
              aria-label="Filter Akun Kas atau Bank"
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Kas / Bank</option>
              {cashBankAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.bankName})
                </option>
              ))}
            </select>
          </>
        }
      />

      {/* Quick Pemasukan / Pengeluaran Toggle & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#E6E8EC] bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setDirectionFilter('all')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              directionFilter === 'all'
                ? 'bg-[#1677FF] text-white'
                : 'text-slate-600 hover:bg-[#F5F6F8] dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            Semua
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('in')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              directionFilter === 'in'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:bg-[#F5F6F8] dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <ArrowDownLeft className="h-3.5 w-3.5" />
            <span>Pemasukan</span>
          </button>
          <button
            type="button"
            onClick={() => setDirectionFilter('out')}
            className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              directionFilter === 'out'
                ? 'bg-rose-600 text-white'
                : 'text-slate-600 hover:bg-[#F5F6F8] dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            <span>Pengeluaran</span>
          </button>
        </div>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedTransactions.length} dari {filteredTransactions.length} rincian
          transaksi
        </div>
      </div>

      {/* Main Ledger Table */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedTransactions.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada data rincian pemasukan atau pengeluaran yang sesuai filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Kode / Referensi</th>
                  <th className="px-4 py-3 font-medium">Jenis</th>
                  <th className="px-4 py-3 font-medium">Uraian &amp; Keterangan</th>
                  <th className="px-4 py-3 font-medium">Pihak / Market</th>
                  <th className="px-4 py-3 font-medium">Kas / Bank</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Nominal</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedTransactions.map((row) => {
                  const matchedAcc = row.cashBankAccountId
                    ? accountById.get(row.cashBankAccountId)
                    : undefined;

                  return (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                    >
                      <td className="font-mono-tabular px-5 py-3.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateShort(row.date)}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#1677FF]">{row.code}</div>
                        <div className="text-[11px] text-slate-400">
                          {row.sourceLabel}
                          {row.referenceCode ? ` · ${row.referenceCode}` : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {row.direction === 'in' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <ArrowDownLeft className="h-3 w-3" />
                            <span>Pemasukan</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
                            <ArrowUpRight className="h-3 w-3" />
                            <span>Pengeluaran</span>
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 max-w-xs">
                        <div className="font-medium text-[#1D2129] dark:text-white truncate">
                          {row.title}
                        </div>
                        {row.notes && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {row.notes}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-700 dark:text-slate-200">
                          {row.partyName}
                        </div>
                        <div className="text-[11px] text-slate-400">{row.businessLineName}</div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {matchedAcc ? (
                          <div className="flex items-center gap-2">
                            <BankLogoBadge
                              bankLogoSlug={matchedAcc.bankLogoSlug}
                              bankName={matchedAcc.bankName}
                              accountType={matchedAcc.accountType}
                            />
                            <span className="text-slate-700 dark:text-slate-200">
                              {matchedAcc.name}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-600 dark:text-slate-300">
                            {row.cashBankName}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            row.status === 'settled'
                              ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {row.status === 'settled' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          <span>{row.statusLabel}</span>
                        </span>
                      </td>

                      <td
                        className={`font-mono-tabular px-4 py-3.5 text-right font-semibold whitespace-nowrap ${
                          row.direction === 'in'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {row.direction === 'in' ? '+ ' : '- '}
                        {formatRupiah(row.amount)}
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailRow(row)}
                          title="Lihat Detail Kas Transaksi"
                          aria-label={`Lihat detail ${row.code}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setDetailRow(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                    detailRow.direction === 'in'
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400'
                      : 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
                  }`}
                >
                  {detailRow.direction === 'in' ? (
                    <ArrowDownLeft className="h-5 w-5" />
                  ) : (
                    <ArrowUpRight className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-base font-bold text-[#1D2129] dark:text-white">
                      {detailRow.code}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        detailRow.direction === 'in'
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      {detailRow.direction === 'in' ? 'Pemasukan' : 'Pengeluaran'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tanggal: {formatDateShort(detailRow.date)} • Sumber: {detailRow.sourceLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
                aria-label="Tutup detail kas transaksi"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-100 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <span className="block text-[11px] text-slate-400">Nominal Transaksi</span>
                  <span
                    className={`font-mono-tabular text-lg font-bold ${
                      detailRow.direction === 'in'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {detailRow.direction === 'in' ? '+ ' : '- '}
                    {formatRupiah(detailRow.amount)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Status</span>
                  <span className="mt-1 inline-block font-semibold text-[#1D2129] dark:text-white">
                    {detailRow.statusLabel}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">
                    {detailRow.direction === 'in' ? 'Pelanggan' : 'Nama Pengguna / PIC'}
                  </span>
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    {detailRow.partyName}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Market / Lini Bisnis</span>
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    {detailRow.businessLineName}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Akun Kas / Bank</span>
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    {detailRow.cashBankName}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">
                    {detailRow.direction === 'in' ? 'Diterima Oleh' : 'Dicatat / Disetujui'}
                  </span>
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    {detailRow.actorName}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[#E6E8EC] p-4 dark:border-slate-800">
                <div className="text-[11px] text-slate-400">Uraian / Aktivitas</div>
                <div className="mt-1 text-sm font-semibold text-[#1D2129] dark:text-white">
                  {detailRow.title}
                </div>
                {detailRow.referenceCode && (
                  <div className="mt-1 text-[11px] text-slate-500">
                    Referensi / Kategori: {detailRow.referenceCode}
                  </div>
                )}
                {detailRow.notes && (
                  <div className="mt-3 border-t border-[#E6E8EC] pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                    <span className="font-semibold text-[#1D2129] dark:text-white">Keterangan: </span>
                    {detailRow.notes}
                  </div>
                )}
                {detailRow.proofUrl && isSafeMediaUrl(resolveMediaUrl(detailRow.proofUrl)) && (
                  <div className="mt-3">
                    <a
                      href={resolveMediaUrl(detailRow.proofUrl)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1677FF] hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Lihat Bukti Transaksi</span>
                    </a>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-[#E6E8EC] bg-[#FAFAFB] px-6 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
              <button
                type="button"
                onClick={() => setDetailRow(null)}
                className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
