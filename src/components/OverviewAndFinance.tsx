import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { apiFetch, formatDateShort, formatRupiah } from '../lib/api.ts';
import type {
  BusinessLineKey,
  CostCategory,
  CostEntry,
  ExpenseCategoryRecord,
  FinanceReport,
  OrderRecord,
  PublicUser,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface OverviewAndFinanceProps {
  mode: 'overview' | 'finance';
  authToken: string;
  currentUser: PublicUser;
  report: FinanceReport | null;
  costs: CostEntry[];
  expenseCategories?: ExpenseCategoryRecord[];
  orders: OrderRecord[];
  monthFilter: string;
  onChangeMonthFilter: (month: string) => void;
  onRefresh: () => Promise<void>;
}

const DEFAULT_COST_CATEGORY_LABELS: Record<string, string> = {
  produksi_vendor: 'Produksi / Vendor',
  infrastruktur_r2: 'Infrastruktur / R2 / Cloud',
  marketing: 'Marketing & Iklan',
  operasional: 'Operasional Umum',
  kendaraan: 'Kendaraan',
};

export function OverviewAndFinance({
  mode,
  authToken,
  currentUser,
  report,
  costs,
  expenseCategories = [],
  orders,
  monthFilter,
  onChangeMonthFilter,
  onRefresh,
}: OverviewAndFinanceProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const canEditTransactionDate = currentUser.role === 'super_admin';
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey | 'holding'>('all');
  const [costSearch, setCostSearch] = useState('');
  const [costDateFrom, setCostDateFrom] = useState('');
  const [costDateTo, setCostDateTo] = useState('');
  const [costPageSize, setCostPageSize] = useState(10);
  const [costModalOpen, setCostModalOpen] = useState(false);

  // Cost form state
  const [costLine, setCostLine] = useState<BusinessLineKey | 'holding'>('queinvite');
  const [costOrderId, setCostOrderId] = useState('');
  const [costCategory, setCostCategory] = useState<CostCategory>('produksi_vendor');
  const [costTitle, setCostTitle] = useState('');
  const [costAmount, setCostAmount] = useState('');
  const [costDate, setCostDate] = useState(new Date().toISOString().slice(0, 10));
  const [costNotes, setCostNotes] = useState('');
  const [savingCost, setSavingCost] = useState(false);
  const [costError, setCostError] = useState('');

  // Chart hover state
  const [hoveredLine, setHoveredLine] = useState<string | null>(null);

  const categoryLabelMap = useMemo(() => {
    const map: Record<string, string> = { ...DEFAULT_COST_CATEGORY_LABELS };
    for (const c of expenseCategories) {
      map[c.key] = c.name;
    }
    return map;
  }, [expenseCategories]);

  const activeCategoryOptions = useMemo(() => {
    if (expenseCategories.length > 0) {
      return expenseCategories.filter((c) => c.isActive);
    }
    return Object.entries(DEFAULT_COST_CATEGORY_LABELS).map(([key, name]) => ({
      key,
      name,
    }));
  }, [expenseCategories]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const m of report?.monthlySeries || []) set.add(m.month);
    for (const c of costs) set.add(c.expenseDate.slice(0, 7));
    return Array.from(set).sort().reverse();
  }, [report, costs]);

  const filteredCosts = useMemo(() => {
    const q = costSearch.trim().toLowerCase();
    return costs.filter((c) => {
      const matchMonth = monthFilter === 'all' || c.expenseDate.slice(0, 7) === monthFilter;
      const matchLine = lineFilter === 'all' || c.businessLineKey === lineFilter;
      const matchFrom = !costDateFrom || c.expenseDate >= costDateFrom;
      const matchTo = !costDateTo || c.expenseDate <= costDateTo;
      const matchQ =
        !q ||
        c.title.toLowerCase().includes(q) ||
        c.notes.toLowerCase().includes(q) ||
        (c.invoiceNumber || '').toLowerCase().includes(q) ||
        c.businessLineName.toLowerCase().includes(q);
      return matchMonth && matchLine && matchFrom && matchTo && matchQ;
    });
  }, [costs, monthFilter, lineFilter, costDateFrom, costDateTo, costSearch]);

  const displayedCosts = useMemo(
    () => filteredCosts.slice(0, costPageSize),
    [filteredCosts, costPageSize],
  );

  async function handleCreateCost(e: FormEvent) {
    e.preventDefault();
    setCostError('');
    const ok = await confirm({
      title: 'Konfirmasi Simpan Biaya',
      message: `Apakah Anda yakin ingin menyimpan catatan biaya "${costTitle.trim() || 'Biaya baru'}" sebesar ${formatRupiah(Number(costAmount) || 0)}?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSavingCost(true);
    try {
      await apiFetch('/api/finance/costs', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          businessLineKey: costLine,
          orderId: costOrderId || undefined,
          category: costCategory,
          title: costTitle,
          amount: Number(costAmount),
          expenseDate: canEditTransactionDate ? costDate : new Date().toISOString().slice(0, 10),
          notes: costNotes,
        }),
      });
      const savedTitle = costTitle.trim() || 'Biaya baru';
      setCostModalOpen(false);
      setCostTitle('');
      setCostAmount('');
      setCostNotes('');
      setCostOrderId('');
      await onRefresh();
      await showAlert({
        title: 'Berhasil Disimpan',
        message: `Catatan biaya "${savedTitle}" berhasil disimpan.`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setCostError(err instanceof Error ? err.message : 'Gagal mencatat biaya.');
    } finally {
      setSavingCost(false);
    }
  }

  async function handleDeleteCost(id: string, title?: string) {
    const ok = await confirm({
      title: 'Konfirmasi Hapus Biaya',
      message: title
        ? `Apakah Anda yakin ingin menghapus catatan biaya "${title}"?`
        : 'Apakah Anda yakin ingin menghapus catatan biaya ini?',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Tidak',
      variant: 'delete',
    });
    if (!ok) return;

    try {
      await apiFetch(`/api/finance/costs/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      await onRefresh();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: title
          ? `Catatan biaya "${title}" telah dihapus.`
          : 'Catatan biaya telah dihapus.',
        variant: 'success',
      });
    } catch {
      loading.stop();
      // ignore transient error
    }
  }

  if (!report) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
      </div>
    );
  }

  const maxLineValue = Math.max(
    1,
    ...report.byBusinessLine.map((b) =>
      Math.max(
        b.grossRevenue,
        b.directCost + b.operationalCost + b.partnerCommission,
        Math.abs(b.netProfit),
      ),
    ),
  );

  const maxMonthlyValue = Math.max(
    1,
    ...report.monthlySeries.map((m) => Math.max(m.revenue, m.cost)),
  );

  return (
    <div className="space-y-4">
      {mode === 'finance' ? (
        <>
          <PageFilterBar
            searchQuery={costSearch}
            onSearchChange={setCostSearch}
            searchPlaceholder="Cari keterangan biaya, catatan vendor, atau referensi invoice..."
            dateFrom={costDateFrom}
            dateTo={costDateTo}
            onDateFromChange={setCostDateFrom}
            onDateToChange={setCostDateTo}
            pageSize={costPageSize}
            onPageSizeChange={setCostPageSize}
            filters={
              <>
                <select
                  value={monthFilter}
                  onChange={(e) => onChangeMonthFilter(e.target.value)}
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
                  className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="all">Semua Unit</option>
                  <option value="queinvite">Queinvite</option>
                  <option value="guestly">Guestly</option>
                  <option value="webapp">Web &amp; App</option>
                  <option value="holding">Holding</option>
                </select>
              </>
            }
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setCostError('');
                setCostDate(new Date().toISOString().slice(0, 10));
                setCostModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Catat Biaya Baru</span>
            </button>

            <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              Menampilkan {displayedCosts.length} dari {filteredCosts.length} catatan biaya
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <select
            value={monthFilter}
            onChange={(e) => onChangeMonthFilter(e.target.value)}
            className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="all">Semua Periode</option>
            {availableMonths.map((ym) => (
              <option key={ym} value={ym}>
                Periode {ym}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Omzet Terverifikasi</div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#1D2129] dark:text-white">
            {formatRupiah(report.holdingSummary.grossRevenue)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Menunggu bayar: {formatRupiah(report.holdingSummary.pendingRevenue)}
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Cost &amp; HPP</div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#1D2129] dark:text-white">
            {formatRupiah(report.holdingSummary.totalCosts)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Termasuk overhead holding {formatRupiah(report.holdingSummary.holdingOverhead)}
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Beban Komisi Partner</div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#1D2129] dark:text-white">
            {formatRupiah(report.holdingSummary.totalCommissions)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Otomatis terhitung dari order reseller
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Laba Bersih Holding</div>
          <div
            className={`font-mono-tabular mt-1.5 text-xl font-bold ${
              report.holdingSummary.netProfit >= 0
                ? 'text-[#52C41A]'
                : 'text-[#FF4D4F]'
            }`}
          >
            {formatRupiah(report.holdingSummary.netProfit)}
          </div>
          <div className="font-mono-tabular mt-1 text-[11px] text-slate-500">
            Margin bersih: {report.holdingSummary.marginPct}%
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Per Business Line Chart */}
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                Perbandingan Omzet, Cost &amp; Laba per Lini Bisnis
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Queinvite, Guestly, dan Web &amp; App Development
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#1677FF]" /> Omzet
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#FAAD14]" /> Cost + Komisi
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#52C41A]" /> Laba Bersih
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3">
            {report.byBusinessLine.map((bl) => {
              const totalLineCost = bl.directCost + bl.operationalCost + bl.partnerCommission;
              const isLoss = bl.netProfit < 0;
              const revH =
                bl.grossRevenue > 0
                  ? Math.max(4, Math.round((bl.grossRevenue / maxLineValue) * 140))
                  : 0;
              const costH =
                totalLineCost > 0
                  ? Math.max(4, Math.round((totalLineCost / maxLineValue) * 140))
                  : 0;
              const profitH =
                bl.netProfit !== 0
                  ? Math.max(4, Math.round((Math.abs(bl.netProfit) / maxLineValue) * 140))
                  : 0;
              const isHovered = hoveredLine === bl.businessLineKey;

              return (
                <div
                  key={bl.businessLineKey}
                  onMouseEnter={() => setHoveredLine(bl.businessLineKey)}
                  onMouseLeave={() => setHoveredLine(null)}
                  className="flex flex-col items-center rounded-lg border border-transparent p-2.5 transition-colors hover:border-[#E6E8EC] hover:bg-[#FAFAFB] dark:hover:border-slate-800 dark:hover:bg-slate-800/40"
                >
                  <div className="flex h-40 w-full items-end justify-center gap-2.5 border-b border-[#E6E8EC] pb-0 dark:border-slate-800">
                    <div
                      className={`w-6 rounded-t-sm bg-[#1677FF] transition-all ${revH === 0 ? 'opacity-20' : ''}`}
                      style={{ height: revH > 0 ? `${revH}px` : '1px' }}
                      title={`Omzet Masuk: ${formatRupiah(bl.grossRevenue)}`}
                    />
                    <div
                      className={`w-6 rounded-t-sm bg-[#FAAD14] transition-all ${costH === 0 ? 'opacity-20' : ''}`}
                      style={{ height: costH > 0 ? `${costH}px` : '1px' }}
                      title={`Cost & Komisi: ${formatRupiah(totalLineCost)}`}
                    />
                    <div
                      className={`w-6 rounded-t-sm transition-all ${
                        isLoss ? 'bg-[#FF4D4F]' : 'bg-[#52C41A]'
                      } ${profitH === 0 ? 'opacity-20' : ''}`}
                      style={{ height: profitH > 0 ? `${profitH}px` : '1px' }}
                      title={`${isLoss ? 'Rugi' : 'Laba Bersih'}: ${formatRupiah(bl.netProfit)}`}
                    />
                  </div>
                  <div className="mt-3 w-full text-center">
                    <div className="text-xs font-semibold text-[#1D2129] dark:text-white">
                      {bl.businessLineKey === 'webapp' ? 'Web & App' : bl.businessLineName}
                    </div>
                    <div
                      className={`font-mono-tabular mt-0.5 text-[11px] font-medium ${
                        isLoss
                          ? 'text-[#FF4D4F]'
                          : bl.netProfit > 0
                            ? 'text-[#52C41A]'
                            : 'text-slate-400'
                      }`}
                    >
                      {isHovered
                        ? `Margin ${bl.marginPct}%`
                        : `Laba ${formatRupiah(bl.netProfit)}`}
                    </div>
                    <div className="font-mono-tabular mt-1 text-[10px] text-slate-400">
                      Omzet {formatRupiah(bl.grossRevenue)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Monthly Cashflow Series */}
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Arus Kas Bulanan Holding
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Perbandingan pemasukan kas terhadap pengeluaran &amp; komisi dibayar
          </p>

          <div className="mt-5 space-y-4">
            {report.monthlySeries.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">Belum ada data transaksi.</p>
            ) : (
              report.monthlySeries.map((item) => {
                const revPct =
                  item.revenue > 0
                    ? Math.max(2, Math.round((item.revenue / maxMonthlyValue) * 100))
                    : 0;
                const costPct =
                  item.cost > 0
                    ? Math.max(2, Math.round((item.cost / maxMonthlyValue) * 100))
                    : 0;
                return (
                  <div key={item.month} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#1D2129] dark:text-slate-200">
                        {item.label}
                      </span>
                      <span
                        className={`font-mono-tabular font-medium ${
                          item.profit < 0
                            ? 'text-[#FF4D4F]'
                            : item.profit > 0
                              ? 'text-[#52C41A]'
                              : 'text-slate-500'
                        }`}
                      >
                        Laba {formatRupiah(item.profit)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#F5F6F8] dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-[#1677FF] transition-all"
                          style={{ width: `${revPct}%` }}
                          title={`Pemasukan: ${formatRupiah(item.revenue)}`}
                        />
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F5F6F8] dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-[#FAAD14] transition-all"
                          style={{ width: `${costPct}%` }}
                          title={`Pengeluaran & Komisi: ${formatRupiah(item.cost)}`}
                        />
                      </div>
                    </div>
                    <div className="font-mono-tabular flex items-center justify-between text-[10px] text-slate-400">
                      <span>Masuk {formatRupiah(item.revenue)}</span>
                      <span>Keluar {formatRupiah(item.cost)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Per-Business-Line P&L Table */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Laporan Laba Rugi per Lini Bisnis
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">Lini Bisnis</th>
                <th className="px-4 py-3 text-right font-medium">Order Lunas</th>
                <th className="px-4 py-3 text-right font-medium">Omzet Masuk</th>
                <th className="px-4 py-3 text-right font-medium">HPP / Produksi</th>
                <th className="px-4 py-3 text-right font-medium">Cost Operasional</th>
                <th className="px-4 py-3 text-right font-medium">Komisi Partner</th>
                <th className="px-4 py-3 text-right font-medium">Laba Bersih</th>
                <th className="px-5 py-3 text-right font-medium">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {report.byBusinessLine.map((row) => (
                <tr
                  key={row.businessLineKey}
                  className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                >
                  <td className="px-5 py-3 font-semibold text-[#1D2129] dark:text-white">
                    {row.businessLineName}
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-right">
                    {row.paidOrders} / {row.totalOrders}
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-right">
                    {formatRupiah(row.grossRevenue)}
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-right text-slate-600 dark:text-slate-300">
                    {formatRupiah(row.directCost)}
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-right text-slate-600 dark:text-slate-300">
                    {formatRupiah(row.operationalCost)}
                  </td>
                  <td className="font-mono-tabular px-4 py-3 text-right text-slate-600 dark:text-slate-300">
                    {formatRupiah(row.partnerCommission)}
                  </td>
                  <td
                    className={`font-mono-tabular px-4 py-3 text-right font-semibold ${
                      row.netProfit >= 0 ? 'text-[#52C41A]' : 'text-[#FF4D4F]'
                    }`}
                  >
                    {formatRupiah(row.netProfit)}
                  </td>
                  <td className="font-mono-tabular px-5 py-3 text-right">{row.marginPct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cost Ledger Section */}
      {mode === 'finance' && (
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col justify-between gap-3 border-b border-[#E6E8EC] px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                Buku Catatan Biaya (Cost &amp; HPP)
              </h2>
              <p className="text-xs text-slate-500">
                Pengeluaran per lini bisnis, per invoice order, maupun overhead holding
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#F5F6F8] p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'queinvite', label: 'Queinvite' },
                  { id: 'guestly', label: 'Guestly' },
                  { id: 'webapp', label: 'Web & App' },
                  { id: 'holding', label: 'Holding' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLineFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    lineFilter === tab.id
                      ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {displayedCosts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada catatan biaya pada filter ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Tanggal</th>
                    <th className="px-4 py-3 font-medium">Lini / Unit</th>
                    <th className="px-4 py-3 font-medium">Kategori</th>
                    <th className="px-4 py-3 font-medium">Keterangan Biaya</th>
                    <th className="px-4 py-3 font-medium">Ref Invoice</th>
                    <th className="px-4 py-3 text-right font-medium">Nominal</th>
                    {currentUser.role === 'super_admin' && (
                      <th className="px-5 py-3 text-right font-medium">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {displayedCosts.map((c) => (
                    <tr key={c.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="font-mono-tabular px-5 py-3 whitespace-nowrap">
                        {formatDateShort(c.expenseDate)}
                      </td>
                      <td className="px-4 py-3 font-medium">{c.businessLineName}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {categoryLabelMap[c.category] || c.category}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">{c.title}</div>
                        {c.notes && <div className="text-[11px] text-slate-400">{c.notes}</div>}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-slate-500">
                        {c.invoiceNumber || '-'}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right font-semibold text-[#FF4D4F]">
                        {formatRupiah(c.amount)}
                      </td>
                      {currentUser.role === 'super_admin' && (
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteCost(c.id, c.title)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                            aria-label="Hapus catatan biaya"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Catat Biaya */}
      {costModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">Catat Biaya / Cost Baru</h3>
              <button
                type="button"
                onClick={() => setCostModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCost} className="mt-4 space-y-3.5">
              {costError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {costError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Unit / Lini Bisnis
                  </label>
                  <select
                    value={costLine}
                    onChange={(e) => setCostLine(e.target.value as BusinessLineKey | 'holding')}
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="queinvite">Queinvite</option>
                    <option value="guestly">Guestly</option>
                    <option value="webapp">Web &amp; App Development</option>
                    <option value="holding">Holding (Media Creative Digital)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Kategori Biaya
                  </label>
                  <select
                    value={costCategory}
                    onChange={(e) => setCostCategory(e.target.value as CostCategory)}
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {activeCategoryOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Judul Pengeluaran
                </label>
                <input
                  type="text"
                  required
                  value={costTitle}
                  onChange={(e) => setCostTitle(e.target.value)}
                  placeholder="Contoh: Pembelian domain klien atau biaya cloud R2"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nominal (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    min={1000}
                    value={costAmount}
                    onChange={(e) => setCostAmount(e.target.value)}
                    placeholder="250000"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tanggal Biaya
                  </label>
                  <input
                    type="date"
                    required
                    value={costDate}
                    disabled={!canEditTransactionDate}
                    readOnly={!canEditTransactionDate}
                    onChange={(e) => {
                      if (!canEditTransactionDate) return;
                      setCostDate(e.target.value);
                    }}
                    className={`font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] px-3 py-2 text-sm dark:border-slate-700 ${
                      canEditTransactionDate
                        ? 'bg-white dark:bg-slate-800'
                        : 'cursor-not-allowed bg-[#F5F6F8] font-medium text-slate-600 dark:bg-slate-800/70 dark:text-slate-300'
                    }`}
                  />
                  {!canEditTransactionDate && (
                    <p className="mt-1 text-[11px] text-slate-400">
                      Otomatis hari ini (terkunci selain Super Admin).
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tautkan ke Order / Invoice (Opsional)
                </label>
                <select
                  value={costOrderId}
                  onChange={(e) => setCostOrderId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">Tidak terkait order spesifik</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.invoiceNumber} — {o.clientName} ({o.businessLineName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Catatan Tambahan
                </label>
                <input
                  type="text"
                  value={costNotes}
                  onChange={(e) => setCostNotes(e.target.value)}
                  placeholder="Keterangan vendor atau nomor kwitansi"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCostModalOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingCost}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {savingCost ? 'Menyimpan...' : 'Simpan Biaya'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
