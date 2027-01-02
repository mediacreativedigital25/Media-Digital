import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  Area,
  AreaChart,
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
import { TOOLTIP_CONTENT_STYLE, formatCompactRupiah } from '../lib/chart.ts';
import {
  buildUnifiedSalesRows,
  escapeCsvCell,
  getJakartaToday,
  type SalesSourceType,
  type UnifiedSalesRow,
} from '../lib/salesAnalytics.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  OrderRecord,
  PublicUser,
  SalesInvoice,
  SalesOrder,
} from '../types/domain.ts';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface SalesReportSectionProps {
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  orders: OrderRecord[];
}

type SalesSourceTab = 'all' | SalesSourceType;

function getToneClass(tone: UnifiedSalesRow['statusTone']): string {
  if (tone === 'success') return 'text-[#16A34A] dark:text-emerald-400';
  if (tone === 'info') return 'text-[#1677FF] dark:text-blue-400';
  if (tone === 'warning') return 'text-[#D97706] dark:text-amber-400';
  if (tone === 'danger') return 'text-[#DC2626] dark:text-rose-400';
  return 'text-slate-600 dark:text-slate-300';
}

export function SalesReportSection({
  currentUser,
  businessLines,
  salesOrders,
  salesInvoices,
  orders,
}: SalesReportSectionProps) {
  const [sourceTab, setSourceTab] = useState<SalesSourceTab>('all');
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'outstanding' | 'cancelled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(25);

  const allSalesRows = useMemo(
    () => buildUnifiedSalesRows({ salesInvoices, salesOrders, orders }),
    [salesInvoices, salesOrders, orders],
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSalesRows.filter((row) => {
      if (sourceTab !== 'all' && row.sourceType !== sourceTab) return false;
      if (
        lineFilter !== 'all' &&
        row.businessLineKey !== lineFilter &&
        !row.items.some((it) => it.businessLineKey === lineFilter)
      ) {
        return false;
      }
      if (dateFrom && row.date < dateFrom) return false;
      if (dateTo && row.date > dateTo) return false;

      if (
        paymentFilter === 'paid' &&
        !(row.statusLabel === 'Lunas' || (row.paidAmount > 0 && row.remainingAmount === 0))
      ) {
        return false;
      }
      if (paymentFilter === 'outstanding' && !(row.remainingAmount > 0 && row.statusTone !== 'danger')) {
        return false;
      }
      if (paymentFilter === 'cancelled' && row.statusTone !== 'danger') {
        return false;
      }

      if (q) {
        const hit =
          row.refNumber.toLowerCase().includes(q) ||
          (row.secondaryRef || '').toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          (row.customerCode || '').toLowerCase().includes(q) ||
          row.businessLineName.toLowerCase().includes(q) ||
          row.partnerLabel.toLowerCase().includes(q) ||
          row.items.some(
            (it) =>
              it.productName.toLowerCase().includes(q) ||
              it.businessLineName.toLowerCase().includes(q),
          );
        if (!hit) return false;
      }
      return true;
    });
  }, [allSalesRows, sourceTab, lineFilter, dateFrom, dateTo, paymentFilter, searchQuery]);

  const activeRows = useMemo(
    () => filteredRows.filter((r) => r.statusTone !== 'danger'),
    [filteredRows],
  );

  const summary = useMemo(() => {
    let totalSales = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let totalDiscount = 0;

    for (const r of activeRows) {
      totalSales += r.totalAmount;
      totalPaid += r.paidAmount;
      totalRemaining += r.remainingAmount;
      totalDiscount += r.discountAmount;
    }

    const avgOrder = activeRows.length > 0 ? Math.round(totalSales / activeRows.length) : 0;
    const collectionRate = totalSales > 0 ? Math.round((totalPaid / totalSales) * 100) : 0;

    return {
      txCount: activeRows.length,
      totalSales,
      totalPaid,
      totalRemaining,
      totalDiscount,
      avgOrder,
      collectionRate,
    };
  }, [activeRows]);

  const trendData = useMemo(() => {
    const uniqueMonths = new Set(activeRows.map((r) => (r.date || '').slice(0, 7)).filter(Boolean));
    const useDaily = uniqueMonths.size <= 1;
    const map = new Map<string, { label: string; penjualan: number; terbayar: number }>();

    for (const r of activeRows) {
      const key = useDaily ? (r.date || '').slice(0, 10) : (r.date || '').slice(0, 7);
      if (!key) continue;
      const cur = map.get(key) ?? {
        label: useDaily ? key.slice(5) : key,
        penjualan: 0,
        terbayar: 0,
      };
      cur.penjualan += r.totalAmount;
      cur.terbayar += r.paidAmount;
      map.set(key, cur);
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => val);
  }, [activeRows]);

  const paymentSplitData = useMemo(
    () =>
      [
        { name: 'Terbayar', value: summary.totalPaid, color: '#10B981' },
        { name: 'Sisa Piutang', value: summary.totalRemaining, color: '#F59E0B' },
      ].filter((d) => d.value > 0),
    [summary.totalPaid, summary.totalRemaining],
  );

  const displayedRows = useMemo(
    () => filteredRows.slice(0, pageSize),
    [filteredRows, pageSize],
  );

  function handleExportCsv() {
    const headers = [
      'Tanggal',
      'Sumber',
      'No. Referensi',
      'No. SO',
      'Pelanggan',
      'Lini Bisnis',
      'Partner',
      'Subtotal (Rp)',
      'Diskon (Rp)',
      'Total Penjualan (Rp)',
      'Sudah Dibayar (Rp)',
      'Sisa Tagihan (Rp)',
      'Status',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredRows.map((r) => {
        const lineNames = Array.from(
          new Set(r.items.map((it) => it.businessLineName).filter(Boolean)),
        );
        const lineLabel = lineNames.length > 0 ? lineNames.join(', ') : r.businessLineName;
        return [
          r.date,
          r.sourceLabel,
          r.refNumber,
          r.secondaryRef || '-',
          r.customerName,
          lineLabel,
          r.partnerLabel,
          r.subtotalAmount,
          r.discountAmount,
          r.totalAmount,
          r.paidAmount,
          r.remainingAmount,
          r.statusLabel,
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
    link.download = `laporan-penjualan-${getJakartaToday()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Header & Export Actions */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-semibold text-[#1D2129] dark:text-white">
            Laporan Penjualan
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {currentUser.role === 'partner' || currentUser.role === 'partner_group'
              ? 'Rekapitulasi transaksi penjualan, faktur, dan status pembayaran atas referral partner Anda.'
              : 'Rekapitulasi transaksi penjualan, omzet, piutang tagihan, dan rincian faktur/order.'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] transition-colors hover:bg-[#F5F6F8] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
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
          searchPlaceholder="Cari No. Invoice, No. SO, pelanggan, produk, atau partner..."
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          topRight={
            <div className="flex items-center gap-1 rounded-lg bg-[#F5F6F8] p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'invoice', label: 'Faktur' },
                  { id: 'so_pending', label: 'Sales Order' },
                  { id: 'storefront', label: 'Etalase' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSourceTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    sourceTab === tab.id
                      ? 'bg-white text-[#1677FF] shadow-2xs dark:bg-slate-700 dark:text-blue-400'
                      : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          }
          filters={
            <>
              <select
                value={lineFilter}
                onChange={(e) => setLineFilter(e.target.value as 'all' | BusinessLineKey)}
                aria-label="Filter Lini Bisnis"
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Lini Bisnis</option>
                {businessLines.map((bl) => (
                  <option key={bl.key} value={bl.key}>
                    {bl.name}
                  </option>
                ))}
              </select>

              <select
                value={paymentFilter}
                onChange={(e) =>
                  setPaymentFilter(
                    e.target.value as 'all' | 'paid' | 'outstanding' | 'cancelled',
                  )
                }
                aria-label="Filter Status Pembayaran"
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Status</option>
                <option value="paid">Lunas</option>
                <option value="outstanding">Belum Lunas / Piutang</option>
                <option value="cancelled">Dibatalkan</option>
              </select>
            </>
          }
        />
      </div>

      {/* Visualisasi Grafik (tanpa KPI card) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                Tren Penjualan &amp; Cash In
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Perbandingan total nilai transaksi dan pembayaran masuk ({summary.txCount} transaksi aktif)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Penjualan: </span>
                <span className="font-mono-tabular font-bold text-[#1677FF] dark:text-blue-400">
                  {formatRupiah(summary.totalSales)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Rata-rata: </span>
                <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                  {formatRupiah(summary.avgOrder)}
                </span>
              </div>
              {summary.totalDiscount > 0 && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Diskon: </span>
                  <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                    {formatRupiah(summary.totalDiscount)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {trendData.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-xs text-slate-400">
              Belum ada data transaksi pada filter saat ini.
            </div>
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="salesTrendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1677FF" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#1677FF" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="paidTrendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={formatCompactRupiah}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={56}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatRupiah(Number(value || 0)),
                      name === 'penjualan' ? 'Total Penjualan' : 'Terbayar (Cash In)',
                    ]}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                  />
                  <Legend
                    formatter={(value) => (value === 'penjualan' ? 'Total Penjualan' : 'Terbayar (Cash In)')}
                    wrapperStyle={{ fontSize: '12px' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="penjualan"
                    stroke="#1677FF"
                    strokeWidth={2.5}
                    fill="url(#salesTrendFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="terbayar"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    fill="url(#paidTrendFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Rasio Pelunasan
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Terbayar {summary.collectionRate}% dari total nilai penjualan
            </p>
          </div>

          {paymentSplitData.length === 0 ? (
            <div className="flex h-[220px] items-center justify-center text-xs text-slate-400">
              Belum ada nilai pembayaran.
            </div>
          ) : (
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={paymentSplitData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {paymentSplitData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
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
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                Terbayar (Cash In)
              </span>
              <span className="font-mono-tabular font-semibold text-[#16A34A] dark:text-emerald-400">
                {formatRupiah(summary.totalPaid)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                Sisa Piutang
              </span>
              <span className="font-mono-tabular font-semibold text-[#D97706] dark:text-amber-400">
                {formatRupiah(summary.totalRemaining)}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Detail Table */}
      <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Rincian Transaksi Penjualan
          </h2>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            Menampilkan {displayedRows.length} dari {filteredRows.length} transaksi
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                <th className="px-3 py-3 whitespace-nowrap">No. Referensi</th>
                <th className="px-3 py-3">Pelanggan</th>
                <th className="px-3 py-3">Lini Bisnis</th>
                <th className="px-3 py-3">Partner</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Diskon</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Total</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Terbayar</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Sisa</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {displayedRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-xs text-slate-400">
                    Tidak ada transaksi penjualan yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                displayedRows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="font-mono-tabular px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-300">
                      {formatDateShort(row.date)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                        {row.refNumber}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {row.sourceLabel}
                        {row.secondaryRef ? ` · ${row.secondaryRef}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#1D2129] dark:text-white">
                        {row.customerName}
                      </div>
                      {row.customerCode && (
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {row.customerCode}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                      {(() => {
                        const names = Array.from(
                          new Set(row.items.map((it) => it.businessLineName).filter(Boolean)),
                        );
                        return names.length > 0 ? names.join(', ') : row.businessLineName;
                      })()}
                    </td>
                    <td className="px-3 py-3 text-slate-500 dark:text-slate-400">
                      {row.partnerLabel}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-slate-500 whitespace-nowrap dark:text-slate-400">
                      {row.discountAmount > 0 ? formatRupiah(row.discountAmount) : '-'}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1D2129] whitespace-nowrap dark:text-white">
                      {formatRupiah(row.totalAmount)}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-[#16A34A] whitespace-nowrap dark:text-emerald-400">
                      {formatRupiah(row.paidAmount)}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-[#D97706] whitespace-nowrap dark:text-amber-400">
                      {row.remainingAmount > 0 ? formatRupiah(row.remainingAmount) : '-'}
                    </td>
                    <td className={`px-4 py-3 font-semibold whitespace-nowrap ${getToneClass(row.statusTone)}`}>
                      {row.statusLabel}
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
