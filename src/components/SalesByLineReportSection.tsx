import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  Save,
  Target,
} from 'lucide-react';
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
import {
  CHART_COLORS,
  TOOLTIP_CONTENT_STYLE,
  formatCompactRupiah,
  truncateChartLabel,
} from '../lib/chart.ts';
import { apiFetch, formatDateShort, formatRupiah } from '../lib/api.ts';
import {
  allocateSalesRowByBusinessLine,
  buildUnifiedSalesRows,
  escapeCsvCell,
} from '../lib/salesAnalytics.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  OrderRecord,
  PublicUser,
  SalesInvoice,
  SalesOrder,
  SalesTarget,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface SalesByLineRouteState {
  view: 'report' | 'targets';
}

export interface SalesByLineReportSectionProps {
  route: SalesByLineRouteState;
  authToken: string;
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  orders: OrderRecord[];
  salesTargets: SalesTarget[];
  onRefresh: () => Promise<void>;
  onNavigateRoute: (next: SalesByLineRouteState) => void;
}

interface TargetDraftRow {
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  targetRevenue: string;
  targetOrders: string;
  notes: string;
}

function getPreviousMonthYm(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return ym;
  if (month === 1) return `${year - 1}-12`;
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export function SalesByLineReportSection({
  route,
  authToken,
  currentUser,
  businessLines,
  salesOrders,
  salesInvoices,
  orders,
  salesTargets,
  onRefresh,
  onNavigateRoute,
}: SalesByLineReportSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const currentYm = new Date()
    .toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
    .slice(0, 7);
  const canManageTarget = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  // Report Filters
  const [periodMonth, setPeriodMonth] = useState<string>(currentYm);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Setting Target Page State
  const [targetPeriod, setTargetPeriod] = useState<string>(currentYm);
  const [drafts, setDrafts] = useState<TargetDraftRow[]>([]);
  const [savingTargets, setSavingTargets] = useState(false);
  const [targetFeedback, setTargetFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const allSalesRows = useMemo(
    () => buildUnifiedSalesRows({ salesInvoices, salesOrders, orders }),
    [salesInvoices, salesOrders, orders],
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentYm]);
    for (const r of allSalesRows) {
      if (r.date) set.add(r.date.slice(0, 7));
    }
    for (const t of salesTargets) {
      if (t.periodMonth) set.add(t.periodMonth);
    }
    return Array.from(set).sort().reverse();
  }, [allSalesRows, salesTargets, currentYm]);

  // Clear feedback only when entering targets view or switching target period
  useEffect(() => {
    setTargetFeedback(null);
  }, [route.view, targetPeriod]);

  // Populate Setting Target form when opening 'targets' view, changing targetPeriod, or refreshing targets
  useEffect(() => {
    if (route.view !== 'targets') return;
    const nextDrafts: TargetDraftRow[] = businessLines.map((bl) => {
      const existing = salesTargets.find(
        (t) => t.periodMonth === targetPeriod && t.businessLineKey === bl.key,
      );
      return {
        businessLineKey: bl.key,
        businessLineName: bl.name,
        targetRevenue: existing && existing.targetRevenue > 0 ? String(existing.targetRevenue) : '',
        targetOrders: existing && existing.targetOrders > 0 ? String(existing.targetOrders) : '',
        notes: existing?.notes || '',
      };
    });
    setDrafts(nextDrafts);
  }, [route.view, targetPeriod, businessLines, salesTargets]);

  const filteredActiveRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSalesRows.filter((row) => {
      if (row.statusTone === 'danger') return false;
      if (periodMonth !== 'all' && !row.date.startsWith(periodMonth)) return false;
      if (dateFrom && row.date < dateFrom) return false;
      if (dateTo && row.date > dateTo) return false;
      if (q) {
        const hit =
          row.businessLineName.toLowerCase().includes(q) ||
          row.refNumber.toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          row.items.some(
            (it) =>
              it.businessLineName.toLowerCase().includes(q) ||
              it.productName.toLowerCase().includes(q),
          );
        if (!hit) return false;
      }
      return true;
    });
  }, [allSalesRows, periodMonth, dateFrom, dateTo, searchQuery]);

  const { lineRecap, uniqueActiveTxCount } = useMemo(() => {
    const blNameMap = new Map<string, string>();
    for (const bl of businessLines) {
      blNameMap.set(bl.key, bl.name);
    }

    const map = new Map<
      string,
      {
        key: string;
        name: string;
        tagline: string;
        targetMarginPct: number;
        targetRevenue: number;
        targetOrders: number;
        targetNotes: string;
        txCount: number;
        subtotal: number;
        discount: number;
        realizedTotal: number;
        paidTotal: number;
        remainingTotal: number;
      }
    >();

    for (const bl of businessLines) {
      const matchingTargets = salesTargets.filter((t) => {
        if (t.businessLineKey !== bl.key) return false;
        if (periodMonth !== 'all') return t.periodMonth === periodMonth;
        return true;
      });
      const targetRevenue = matchingTargets.reduce((s, t) => s + t.targetRevenue, 0);
      const targetOrders = matchingTargets.reduce((s, t) => s + t.targetOrders, 0);
      const targetNotes =
        periodMonth !== 'all' ? matchingTargets[0]?.notes || '' : '';

      map.set(bl.key, {
        key: bl.key,
        name: bl.name,
        tagline: bl.tagline,
        targetMarginPct: bl.targetMarginPct,
        targetRevenue,
        targetOrders,
        targetNotes,
        txCount: 0,
        subtotal: 0,
        discount: 0,
        realizedTotal: 0,
        paidTotal: 0,
        remainingTotal: 0,
      });
    }

    const q = searchQuery.trim().toLowerCase();
    const uniqueTxIds = new Set<string>();

    for (const row of filteredActiveRows) {
      const allocations = allocateSalesRowByBusinessLine(row);
      const rowMatchesText =
        !q ||
        row.refNumber.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q);

      for (const slice of allocations) {
        const sliceName = blNameMap.get(slice.businessLineKey) || slice.businessLineName;
        const sliceMatchesQ =
          rowMatchesText ||
          sliceName.toLowerCase().includes(q) ||
          slice.productNames.some((p) => p.toLowerCase().includes(q));
        if (!sliceMatchesQ) continue;

        uniqueTxIds.add(row.id);

        const cur = map.get(slice.businessLineKey) ?? {
          key: slice.businessLineKey,
          name: sliceName,
          tagline: '',
          targetMarginPct: 0,
          targetRevenue: 0,
          targetOrders: 0,
          targetNotes: '',
          txCount: 0,
          subtotal: 0,
          discount: 0,
          realizedTotal: 0,
          paidTotal: 0,
          remainingTotal: 0,
        };
        cur.txCount += 1;
        cur.subtotal += slice.subtotalAmount;
        cur.discount += slice.discountAmount;
        cur.realizedTotal += slice.totalAmount;
        cur.paidTotal += slice.paidAmount;
        cur.remainingTotal += slice.remainingAmount;
        map.set(slice.businessLineKey, cur);
      }
    }

    const filteredLines = Array.from(map.values()).filter((item) => {
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.txCount > 0;
    });

    return {
      lineRecap: filteredLines,
      uniqueActiveTxCount: uniqueTxIds.size,
    };
  }, [businessLines, salesTargets, periodMonth, filteredActiveRows, searchQuery]);

  const summary = useMemo(() => {
    let totalTarget = 0;
    let totalRealized = 0;
    let totalPaid = 0;
    let topLineName = '-';
    let topLineTotal = -1;

    for (const row of lineRecap) {
      totalTarget += row.targetRevenue;
      totalRealized += row.realizedTotal;
      totalPaid += row.paidTotal;
      if (row.realizedTotal > topLineTotal && row.realizedTotal > 0) {
        topLineTotal = row.realizedTotal;
        topLineName = row.name;
      }
    }

    const achievementPct =
      totalTarget > 0 ? Math.round((totalRealized / totalTarget) * 100) : 0;

    return {
      totalTarget,
      totalRealized,
      totalPaid,
      totalTx: uniqueActiveTxCount,
      achievementPct,
      topLineName,
      topLineTotal: Math.max(0, topLineTotal),
    };
  }, [lineRecap, uniqueActiveTxCount]);

  function handleCopyPreviousMonth() {
    const prevYm = getPreviousMonthYm(targetPeriod);
    const prevTargets = salesTargets.filter((t) => t.periodMonth === prevYm);
    if (prevTargets.length === 0) {
      setTargetFeedback({
        type: 'error',
        text: `Belum ada data target pada periode ${prevYm} untuk disalin.`,
      });
      return;
    }
    setDrafts((prev) =>
      prev.map((d) => {
        const match = prevTargets.find((t) => t.businessLineKey === d.businessLineKey);
        if (!match) return d;
        return {
          ...d,
          targetRevenue: String(match.targetRevenue),
          targetOrders: match.targetOrders > 0 ? String(match.targetOrders) : '',
          notes: match.notes || '',
        };
      }),
    );
    setTargetFeedback({
      type: 'success',
      text: `Target dari periode ${prevYm} dimuat ke form. Klik Simpan Target untuk menerapkan.`,
    });
  }

  async function handleSaveTargets(e: FormEvent) {
    e.preventDefault();
    if (!canManageTarget) {
      setTargetFeedback({
        type: 'error',
        text: 'Anda tidak memiliki izin untuk mengubah pengaturan target.',
      });
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(targetPeriod.trim())) {
      setTargetFeedback({
        type: 'error',
        text: 'Periode bulan target wajib dipilih dengan format YYYY-MM.',
      });
      return;
    }
    if (drafts.length === 0) {
      setTargetFeedback({
        type: 'error',
        text: 'Daftar lini bisnis belum tersedia untuk disimpan.',
      });
      return;
    }
    const ok = await confirm({
      title: 'Konfirmasi Simpan Target',
      message: `Simpan pengaturan target penjualan untuk periode ${targetPeriod}?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;
    setSavingTargets(true);
    setTargetFeedback(null);
    try {
      await apiFetch<{ targets: SalesTarget[] }>('/api/sales-targets', {
        method: 'PUT',
        token: authToken,
        body: JSON.stringify({
          periodMonth: targetPeriod.trim(),
          items: drafts.map((d) => ({
            businessLineKey: d.businessLineKey,
            targetRevenue: Math.max(0, Math.round(Number(d.targetRevenue) || 0)),
            targetOrders: Math.max(0, Math.round(Number(d.targetOrders) || 0)),
            notes: d.notes.trim(),
          })),
        }),
      });
      const savedMsg = `Target penjualan periode ${targetPeriod} berhasil disimpan.`;
      await onRefresh();
      setTargetFeedback({
        type: 'success',
        text: savedMsg,
      });
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setTargetFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan target.',
      });
    } finally {
      setSavingTargets(false);
    }
  }

  function handleExportCsv() {
    const headers = [
      'Lini Bisnis',
      'Periode',
      'Target Omzet (Rp)',
      'Realisasi Penjualan (Rp)',
      'Pencapaian (%)',
      'Selisih Target (Rp)',
      'Target Order',
      'Realisasi Order',
      'Sudah Dibayar (Rp)',
      'Sisa Tagihan (Rp)',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...lineRecap.map((r) => {
        const pct = r.targetRevenue > 0 ? Math.round((r.realizedTotal / r.targetRevenue) * 100) : 0;
        const gap = r.realizedTotal - r.targetRevenue;
        return [
          r.name,
          periodMonth === 'all' ? 'Semua Periode' : periodMonth,
          r.targetRevenue,
          r.realizedTotal,
          pct,
          gap,
          r.targetOrders,
          r.txCount,
          r.paidTotal,
          r.remainingTotal,
        ]
          .map(escapeCsvCell)
          .join(',');
      }),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-penjualan-lini-bisnis-${periodMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // ── Dedicated Page: Setting Target per Lini Bisnis ──────────────────────────
  if (route.view === 'targets') {
    const totalDraftRevenue = drafts.reduce(
      (s, d) => s + Math.max(0, Math.round(Number(d.targetRevenue) || 0)),
      0,
    );
    const totalDraftOrders = drafts.reduce(
      (s, d) => s + Math.max(0, Math.round(Number(d.targetOrders) || 0)),
      0,
    );
    const existingPeriodMeta = salesTargets.find((t) => t.periodMonth === targetPeriod);

    return (
      <div className="space-y-4">
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h1 className="font-display text-base font-semibold text-[#1D2129] dark:text-white">
              Setting Target Penjualan per Lini Bisnis
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Tetapkan target omzet dan jumlah transaksi bulanan untuk setiap unit lini bisnis.
            </p>
          </div>
        </div>

        {targetFeedback && (
          <div
            role="alert"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
              targetFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300'
            }`}
          >
            {targetFeedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{targetFeedback.text}</span>
          </div>
        )}

        <form onSubmit={handleSaveTargets} className="space-y-4">
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col justify-between gap-4 border-b border-[#E6E8EC] pb-4 sm:flex-row sm:items-end dark:border-slate-800">
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Periode Bulan Target
                  </label>
                  <input
                    type="month"
                    required
                    value={targetPeriod}
                    onChange={(e) => setTargetPeriod(e.target.value)}
                    className="font-mono-tabular mt-1.5 h-[36px] rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleCopyPreviousMonth}
                  className="inline-flex h-[36px] items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin dari Bulan Lalu</span>
                </button>
              </div>

              <div className="text-right text-xs">
                <div className="text-slate-500 dark:text-slate-400">
                  Total Akumulasi Target ({targetPeriod})
                </div>
                <div className="font-mono-tabular mt-0.5 text-base font-bold text-[#1677FF] dark:text-blue-400">
                  {formatRupiah(totalDraftRevenue)}
                  <span className="ml-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    · {totalDraftOrders} transaksi
                  </span>
                </div>
                {existingPeriodMeta && (
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    Terakhir diperbarui oleh {existingPeriodMeta.updatedBy} ·{' '}
                    {formatDateShort(existingPeriodMeta.updatedAt)}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Lini Bisnis</th>
                    <th className="px-3 py-3">Target Omzet (Rp)</th>
                    <th className="px-3 py-3">Target Order / SO</th>
                    <th className="px-4 py-3">Catatan Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {drafts.map((row, idx) => (
                    <tr key={row.businessLineKey} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2129] dark:text-white">
                          {row.businessLineName}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {row.businessLineKey}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={row.targetRevenue}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDrafts((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, targetRevenue: val } : d,
                              ),
                            );
                          }}
                          placeholder="0"
                          className="font-mono-tabular h-[36px] w-full min-w-[170px] rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-semibold text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={row.targetOrders}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDrafts((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, targetOrders: val } : d,
                              ),
                            );
                          }}
                          placeholder="0"
                          className="font-mono-tabular h-[36px] w-full min-w-[110px] rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={row.notes}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDrafts((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, notes: val } : d)),
                            );
                          }}
                          placeholder="Contoh: Fokus kampanye akhir tahun..."
                          className="h-[36px] w-full min-w-[200px] rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {targetFeedback && (
              <div
                role="status"
                className={`mt-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
                  targetFeedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300'
                }`}
              >
                {targetFeedback.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{targetFeedback.text}</span>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onNavigateRoute({ view: 'report' })}
                className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingTargets}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingTargets ? 'Menyimpan...' : 'Simpan Target Periode'}</span>
              </button>
            </div>
          </section>
        </form>
      </div>
    );
  }

  // ── Report View: Rekap Penjualan per Lini Bisnis ────────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-semibold text-[#1D2129] dark:text-white">
            Rekap Penjualan per Lini Bisnis
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Perbandingan realisasi penjualan terhadap target omzet dan transaksi per unit lini bisnis.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          {canManageTarget && (
            <button
              type="button"
              onClick={() => {
                if (periodMonth !== 'all') setTargetPeriod(periodMonth);
                onNavigateRoute({ view: 'targets' });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1677FF] bg-[#E6F4FF] px-3.5 py-2 text-xs font-semibold text-[#1677FF] transition-colors hover:bg-[#BAE0FF]/60 whitespace-nowrap dark:border-blue-700 dark:bg-blue-950/50 dark:text-blue-400"
            >
              <Target className="h-3.5 w-3.5" />
              <span>Setting Target</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={lineRecap.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] transition-colors hover:bg-[#F5F6F8] disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
            <span>Cetak</span>
          </button>
        </div>
      </div>

      <div className="no-print">
        <PageFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Cari nama lini bisnis atau transaksi..."
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          filters={
            <select
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              aria-label="Filter Periode Target"
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">Semua Periode</option>
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  Periode {ym}
                </option>
              ))}
            </select>
          }
        />
      </div>

      {/* Visualisasi Grafik (tanpa KPI card) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                Target vs Realisasi per Lini Bisnis
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {periodMonth === 'all' ? 'Akumulasi seluruh periode' : `Periode ${periodMonth}`} · {summary.totalTx} transaksi aktif
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Target: </span>
                <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                  {formatRupiah(summary.totalTarget)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Realisasi: </span>
                <span className="font-mono-tabular font-bold text-[#1677FF] dark:text-blue-400">
                  {formatRupiah(summary.totalRealized)}
                </span>
              </div>
              {summary.totalTarget > 0 && (
                <div className="font-mono-tabular font-semibold text-[#16A34A] dark:text-emerald-400">
                  {summary.achievementPct}% tercapai
                </div>
              )}
            </div>
          </div>

          {lineRecap.length === 0 ? (
            <div className="flex h-[290px] items-center justify-center text-xs text-slate-400">
              Belum ada data lini bisnis pada filter saat ini.
            </div>
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={lineRecap.map((l) => ({
                    name: truncateChartLabel(l.name, 16),
                    fullName: l.name,
                    target: l.targetRevenue,
                    realisasi: l.realizedTotal,
                    terbayar: l.paidTotal,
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
                      name === 'target' ? 'Target Omzet' : name === 'realisasi' ? 'Realisasi' : 'Terbayar',
                    ]}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                  />
                  <Legend
                    formatter={(value) =>
                      value === 'target' ? 'Target Omzet' : value === 'realisasi' ? 'Realisasi' : 'Terbayar'
                    }
                    wrapperStyle={{ fontSize: '12px' }}
                  />
                  <Bar dataKey="target" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="realisasi" fill="#1677FF" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="terbayar" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Kontribusi Omzet per Lini
            </h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Tertinggi: {summary.topLineName} ({formatRupiah(summary.topLineTotal)})
            </p>
          </div>

          {lineRecap.filter((l) => l.realizedTotal > 0).length === 0 ? (
            <div className="flex h-[210px] items-center justify-center text-xs text-slate-400">
              Belum ada realisasi penjualan.
            </div>
          ) : (
            <div className="h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={lineRecap
                      .filter((l) => l.realizedTotal > 0)
                      .map((l) => ({ name: l.name, value: l.realizedTotal }))}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {lineRecap
                      .filter((l) => l.realizedTotal > 0)
                      .map((entry, idx) => (
                        <Cell key={entry.key} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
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
            {lineRecap
              .filter((l) => l.realizedTotal > 0)
              .slice(0, 4)
              .map((entry, idx) => (
                <div key={entry.key} className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-2 text-slate-600 dark:text-slate-300">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="truncate">{entry.name}</span>
                  </span>
                  <span className="font-mono-tabular shrink-0 font-semibold text-[#1D2129] dark:text-white">
                    {formatRupiah(entry.realizedTotal)}
                  </span>
                </div>
              ))}
          </div>
        </section>
      </div>

      {/* Main Comparison Table */}
      <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Tabel Capaian Target &amp; Penjualan per Lini Bisnis
          </h2>
          {canManageTarget && summary.totalTarget === 0 && (
            <button
              type="button"
              onClick={() => {
                if (periodMonth !== 'all') setTargetPeriod(periodMonth);
                onNavigateRoute({ view: 'targets' });
              }}
              className="text-xs font-medium text-[#1677FF] hover:underline"
            >
              Atur Target Periode Ini →
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Lini Bisnis</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Target Omzet</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Realisasi Penjualan</th>
                <th className="px-3 py-3 min-w-[140px]">Pencapaian</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Selisih Target</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Trx / Target</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Terbayar</th>
                <th className="px-4 py-3 whitespace-nowrap">Status Target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {lineRecap.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Tidak ada data lini bisnis yang sesuai filter.
                  </td>
                </tr>
              ) : (
                lineRecap.map((row) => {
                  const hasTarget = row.targetRevenue > 0;
                  const pct = hasTarget
                    ? Math.round((row.realizedTotal / row.targetRevenue) * 100)
                    : 0;
                  const clampedBar = Math.min(100, Math.max(0, pct));
                  const gap = row.realizedTotal - row.targetRevenue;
                  const statusLabel = !hasTarget
                    ? 'Target Belum Diatur'
                    : pct >= 100
                      ? 'Target Tercapai'
                      : pct >= 75
                        ? 'Mendekati Target'
                        : 'Di Bawah Target';
                  const statusClass = !hasTarget
                    ? 'text-slate-400'
                    : pct >= 100
                      ? 'text-[#16A34A] dark:text-emerald-400'
                      : pct >= 75
                        ? 'text-[#1677FF] dark:text-blue-400'
                        : 'text-[#D97706] dark:text-amber-400';

                  return (
                    <tr key={row.key} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2129] dark:text-white">
                          {row.name}
                        </div>
                        {row.targetNotes && (
                          <div className="mt-0.5 text-[11px] text-slate-400">{row.targetNotes}</div>
                        )}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right font-medium text-slate-700 whitespace-nowrap dark:text-slate-200">
                        {hasTarget ? formatRupiah(row.targetRevenue) : '-'}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1D2129] whitespace-nowrap dark:text-white">
                        {formatRupiah(row.realizedTotal)}
                      </td>
                      <td className="px-3 py-3">
                        {hasTarget ? (
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className={`h-full rounded-full ${
                                  pct >= 100
                                    ? 'bg-[#16A34A]'
                                    : pct >= 75
                                      ? 'bg-[#1677FF]'
                                      : 'bg-[#D97706]'
                                }`}
                                style={{ width: `${clampedBar}%` }}
                              />
                            </div>
                            <span className="font-mono-tabular w-10 text-right font-semibold text-[#1D2129] dark:text-white">
                              {pct}%
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td
                        className={`font-mono-tabular px-3 py-3 text-right font-medium whitespace-nowrap ${
                          !hasTarget
                            ? 'text-slate-400'
                            : gap >= 0
                              ? 'text-[#16A34A] dark:text-emerald-400'
                              : 'text-[#DC2626] dark:text-rose-400'
                        }`}
                      >
                        {!hasTarget
                          ? '-'
                          : `${gap >= 0 ? '+' : ''}${formatRupiah(gap)}`}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {row.txCount}
                        {row.targetOrders > 0 ? ` / ${row.targetOrders}` : ''}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-[#16A34A] whitespace-nowrap dark:text-emerald-400">
                        {formatRupiah(row.paidTotal)}
                      </td>
                      <td className={`px-4 py-3 font-semibold whitespace-nowrap ${statusClass}`}>
                        {statusLabel}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
