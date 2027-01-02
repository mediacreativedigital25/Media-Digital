import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatRupiah } from '../lib/api.ts';
import {
  CHART_COLORS,
  TOOLTIP_CONTENT_STYLE,
  formatCompactRupiah,
  truncateChartLabel,
} from '../lib/chart.ts';
import {
  allocateSalesRowByBusinessLine,
  buildUnifiedSalesRows,
  escapeCsvCell,
  getJakartaToday,
} from '../lib/salesAnalytics.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  OrderRecord,
  Product,
  PublicUser,
  SalesInvoice,
  SalesOrder,
} from '../types/domain.ts';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface SoldProductsReportSectionProps {
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  products: Product[];
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  orders: OrderRecord[];
}

interface ProductSalesSummaryRow {
  key: string;
  productId?: string;
  productName: string;
  categoryName: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  orderCount: number;
  qtySold: number;
  avgUnitPrice: number;
  totalRevenue: number;
}

export function SoldProductsReportSection({
  currentUser,
  businessLines,
  products,
  salesOrders,
  salesInvoices,
  orders,
}: SoldProductsReportSectionProps) {
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [sortBy, setSortBy] = useState<'revenue' | 'qty'>('revenue');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(25);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const allSalesRows = useMemo(
    () => buildUnifiedSalesRows({ salesInvoices, salesOrders, orders }),
    [salesInvoices, salesOrders, orders],
  );

  const { aggregatedProducts, allocatedDiscount, allocatedNet } = useMemo(() => {
    const map = new Map<string, ProductSalesSummaryRow & { txIds: Set<string> }>();
    let totalAllocatedDiscount = 0;
    let totalAllocatedNet = 0;

    for (const row of allSalesRows) {
      if (row.statusTone === 'danger') continue;
      if (dateFrom && row.date < dateFrom) continue;
      if (dateTo && row.date > dateTo) continue;

      let rowHasMatchingItem = false;
      for (const it of row.items) {
        if (lineFilter !== 'all' && it.businessLineKey !== lineFilter) continue;

        const catalogProd = it.productId ? productById.get(it.productId) : undefined;
        const categoryName = catalogProd?.category || 'Produk & Layanan';
        const q = searchQuery.trim().toLowerCase();
        if (q) {
          const hit =
            it.productName.toLowerCase().includes(q) ||
            categoryName.toLowerCase().includes(q) ||
            it.businessLineName.toLowerCase().includes(q);
          if (!hit) continue;
        }

        rowHasMatchingItem = true;
        const key = it.productId
          ? `id:${it.productId}`
          : `name:${it.businessLineKey}:${it.productName.toLowerCase()}`;

        const cur = map.get(key) ?? {
          key,
          productId: it.productId,
          productName: it.productName,
          categoryName,
          businessLineKey: it.businessLineKey,
          businessLineName: it.businessLineName,
          orderCount: 0,
          txIds: new Set<string>(),
          qtySold: 0,
          avgUnitPrice: 0,
          totalRevenue: 0,
        };

        cur.txIds.add(row.id);
        cur.orderCount = cur.txIds.size;
        cur.qtySold += it.qty;
        cur.totalRevenue += it.subtotal;
        cur.avgUnitPrice = cur.qtySold > 0 ? Math.round(cur.totalRevenue / cur.qtySold) : 0;
        map.set(key, cur);
      }

      if (rowHasMatchingItem && !searchQuery.trim()) {
        const slices = allocateSalesRowByBusinessLine(row);
        for (const s of slices) {
          if (lineFilter !== 'all' && s.businessLineKey !== lineFilter) continue;
          totalAllocatedDiscount += s.discountAmount;
          totalAllocatedNet += s.totalAmount;
        }
      }
    }

    const sorted: ProductSalesSummaryRow[] = Array.from(map.values())
      .map(({ txIds: _txIds, ...rest }) => rest)
      .sort((a, b) =>
        sortBy === 'qty' ? b.qtySold - a.qtySold : b.totalRevenue - a.totalRevenue,
      );

    return {
      aggregatedProducts: sorted,
      allocatedDiscount: totalAllocatedDiscount,
      allocatedNet: totalAllocatedNet,
    };
  }, [allSalesRows, dateFrom, dateTo, lineFilter, productById, searchQuery, sortBy]);

  const summary = useMemo(() => {
    const totalProducts = aggregatedProducts.length;
    const totalQty = aggregatedProducts.reduce((s, r) => s + r.qtySold, 0);
    const totalRevenue = aggregatedProducts.reduce((s, r) => s + r.totalRevenue, 0);
    const bestSeller = aggregatedProducts[0] ?? null;

    return {
      totalProducts,
      totalQty,
      totalRevenue,
      bestSeller,
    };
  }, [aggregatedProducts]);

  const topProductsChartData = useMemo(
    () =>
      aggregatedProducts.slice(0, 8).map((p) => ({
        name: truncateChartLabel(p.productName, 20),
        fullName: p.productName,
        value: sortBy === 'qty' ? p.qtySold : p.totalRevenue,
        qty: p.qtySold,
        revenue: p.totalRevenue,
      })),
    [aggregatedProducts, sortBy],
  );

  const revenueShareData = useMemo(() => {
    const top5 = aggregatedProducts.slice(0, 5);
    const othersRevenue = aggregatedProducts
      .slice(5)
      .reduce((s, r) => s + r.totalRevenue, 0);
    const rows = top5
      .filter((r) => r.totalRevenue > 0)
      .map((r) => ({ name: r.productName, value: r.totalRevenue }));
    if (othersRevenue > 0) rows.push({ name: 'Produk Lainnya', value: othersRevenue });
    return rows;
  }, [aggregatedProducts]);

  const displayedRows = useMemo(
    () => aggregatedProducts.slice(0, pageSize),
    [aggregatedProducts, pageSize],
  );

  function handleExportCsv() {
    const headers = [
      'Nama Produk',
      'Kategori',
      'Lini Bisnis',
      'Jumlah Transaksi',
      'Qty Terjual',
      'Harga Rata-rata (Rp)',
      'Total Omzet (Rp)',
      'Kontribusi (%)',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...aggregatedProducts.map((r) => {
        const share =
          summary.totalRevenue > 0
            ? Math.round((r.totalRevenue / summary.totalRevenue) * 100)
            : 0;
        return [
          r.productName,
          r.categoryName,
          r.businessLineName,
          r.orderCount,
          r.qtySold,
          r.avgUnitPrice,
          r.totalRevenue,
          share,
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
    link.download = `ringkasan-produk-terjual-${getJakartaToday()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-semibold text-[#1D2129] dark:text-white">
            Ringkasan Produk Terjual
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {currentUser.role === 'partner' || currentUser.role === 'partner_group'
              ? 'Daftar performa produk dan layanan terjual melalui referral partner Anda.'
              : 'Rekapitulasi kuantitas unit terjual, harga rata-rata, dan kontribusi omzet setiap produk.'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={aggregatedProducts.length === 0}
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

      {/* Filters */}
      <div className="no-print">
        <PageFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Cari nama produk, kategori, atau lini bisnis..."
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          topRight={
            <div className="flex items-center gap-1 rounded-lg bg-[#F5F6F8] p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setSortBy('revenue')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  sortBy === 'revenue'
                    ? 'bg-white text-[#1677FF] shadow-2xs dark:bg-slate-700 dark:text-blue-400'
                    : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Urutkan: Omzet Tertinggi
              </button>
              <button
                type="button"
                onClick={() => setSortBy('qty')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  sortBy === 'qty'
                    ? 'bg-white text-[#1677FF] shadow-2xs dark:bg-slate-700 dark:text-blue-400'
                    : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Urutkan: Qty Terbanyak
              </button>
            </div>
          }
          filters={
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
          }
        />
      </div>

      {/* Visualisasi Grafik (tanpa KPI card) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                Top 8 Produk Terlaris ({sortBy === 'qty' ? 'Berdasarkan Qty' : 'Berdasarkan Omzet'})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {summary.totalProducts} varian terjual · {summary.totalQty} total unit
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Omzet: </span>
                <span className="font-mono-tabular font-bold text-[#16A34A] dark:text-emerald-400">
                  {formatRupiah(summary.totalRevenue)}
                </span>
              </div>
              {!searchQuery.trim() && allocatedDiscount > 0 && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Netto: </span>
                  <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                    {formatRupiah(allocatedNet)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {topProductsChartData.length === 0 ? (
            <div className="flex h-[290px] items-center justify-center text-xs text-slate-400">
              Belum ada produk terjual pada filter saat ini.
            </div>
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topProductsChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={(v) => (sortBy === 'qty' ? `${v}` : formatCompactRupiah(Number(v)))}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={140}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    labelFormatter={(_label, payload) => String(payload?.[0]?.payload?.fullName || _label)}
                    formatter={(value: unknown) => [
                      sortBy === 'qty' ? `${value} unit` : formatRupiah(Number(value || 0)),
                      sortBy === 'qty' ? 'Qty Terjual' : 'Omzet Produk',
                    ]}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                  />
                  <Bar
                    dataKey="value"
                    fill={sortBy === 'qty' ? '#1677FF' : '#10B981'}
                    radius={[0, 4, 4, 0]}
                    maxBarSize={24}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Proporsi Omzet Produk
            </h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Peringkat #1: {summary.bestSeller ? summary.bestSeller.productName : '-'}
            </p>
          </div>

          {revenueShareData.length === 0 ? (
            <div className="flex h-[210px] items-center justify-center text-xs text-slate-400">
              Belum ada kontribusi omzet.
            </div>
          ) : (
            <div className="h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={revenueShareData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {revenueShareData.map((entry, idx) => (
                      <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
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
            {revenueShareData.slice(0, 4).map((entry, idx) => (
              <div key={entry.name} className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                  />
                  <span className="truncate">{entry.name}</span>
                </span>
                <span className="font-mono-tabular shrink-0 font-semibold text-[#1D2129] dark:text-white">
                  {formatRupiah(entry.value)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Product Sales Table */}
      <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Daftar Produk Terjual
          </h2>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            Menampilkan {displayedRows.length} dari {aggregatedProducts.length} produk
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 text-center">#</th>
                <th className="px-3 py-3">Nama Produk</th>
                <th className="px-3 py-3">Kategori</th>
                <th className="px-3 py-3">Lini Bisnis</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Transaksi</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Qty Terjual</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Harga Rata-rata</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Total Omzet</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Kontribusi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {displayedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    Belum ada produk terjual yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                displayedRows.map((prod, idx) => {
                  const share =
                    summary.totalRevenue > 0
                      ? Math.round((prod.totalRevenue / summary.totalRevenue) * 100)
                      : 0;
                  return (
                    <tr key={prod.key} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="font-mono-tabular px-4 py-3 text-center text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-3 font-semibold text-[#1D2129] dark:text-white">
                        {prod.productName}
                      </td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                        {prod.categoryName}
                      </td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                        {prod.businessLineName}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-slate-600 dark:text-slate-300">
                        {prod.orderCount}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1677FF] dark:text-blue-400">
                        {prod.qtySold}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {formatRupiah(prod.avgUnitPrice)}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1D2129] whitespace-nowrap dark:text-white">
                        {formatRupiah(prod.totalRevenue)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right text-slate-600 dark:text-slate-300">
                        {share}%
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
