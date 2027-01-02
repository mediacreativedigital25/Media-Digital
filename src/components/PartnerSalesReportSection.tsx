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
  TOOLTIP_CONTENT_STYLE,
  formatCompactRupiah,
  truncateChartLabel,
} from '../lib/chart.ts';
import {
  allocateSalesRowByBusinessLine,
  buildUnifiedSalesRows,
  escapeCsvCell,
  getJakartaToday,
  type UnifiedSalesRow,
} from '../lib/salesAnalytics.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  CommissionRecord,
  OrderRecord,
  PublicUser,
  SalesInvoice,
  SalesOrder,
} from '../types/domain.ts';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface PartnerSalesReportSectionProps {
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  customers: PublicUser[];
  partnerCodes: Array<{ code: string; name: string }>;
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  orders: OrderRecord[];
  commissions: CommissionRecord[];
}

type AttributionType = 'referral' | 'direct_account';

interface PartnerDirectoryEntry {
  partnerCode: string;
  partnerName: string;
  customerCode?: string;
  email?: string;
  commissionRatePct: number;
  isActive: boolean;
}

interface PartnerAttributedRow {
  row: UnifiedSalesRow;
  partnerCode: string;
  partnerName: string;
  attributionType: AttributionType;
  businessLineLabel: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  discountAmount: number;
}

function getToneClass(tone: UnifiedSalesRow['statusTone']): string {
  if (tone === 'success') return 'text-[#16A34A] dark:text-emerald-400';
  if (tone === 'info') return 'text-[#1677FF] dark:text-blue-400';
  if (tone === 'warning') return 'text-[#D97706] dark:text-amber-400';
  if (tone === 'danger') return 'text-[#DC2626] dark:text-rose-400';
  return 'text-slate-600 dark:text-slate-300';
}

export function PartnerSalesReportSection({
  currentUser,
  businessLines,
  customers,
  partnerCodes,
  salesOrders,
  salesInvoices,
  orders,
  commissions,
}: PartnerSalesReportSectionProps) {
  const isPartnerSelf = currentUser.role === 'partner' || currentUser.role === 'partner_group';
  const [selectedPartnerCode, setSelectedPartnerCode] = useState<string>('all');
  const [attributionFilter, setAttributionFilter] = useState<'all' | AttributionType>('all');
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(25);

  const partnerDirectory = useMemo<PartnerDirectoryEntry[]>(() => {
    const map = new Map<string, PartnerDirectoryEntry>();

    for (const u of customers) {
      if (u.role !== 'partner' && u.role !== 'partner_group') continue;
      const code = (u.partnerCode || `PARTNER-${u.id.slice(-4)}`).trim().toUpperCase();
      map.set(code, {
        partnerCode: code,
        partnerName: u.name,
        customerCode: u.userCode,
        email: u.email,
        commissionRatePct: u.commissionRatePct ?? 15,
        isActive: u.isActive,
      });
    }

    for (const pc of partnerCodes) {
      const code = pc.code.trim().toUpperCase();
      if (!map.has(code)) {
        map.set(code, {
          partnerCode: code,
          partnerName: pc.name,
          commissionRatePct: 15,
          isActive: true,
        });
      }
    }

    for (const c of commissions) {
      const code = c.partnerCode.trim().toUpperCase();
      if (!map.has(code)) {
        map.set(code, {
          partnerCode: code,
          partnerName: c.partnerName,
          commissionRatePct: 15,
          isActive: true,
        });
      }
    }

    const list = Array.from(map.values()).sort((a, b) =>
      a.partnerName.localeCompare(b.partnerName),
    );

    if (isPartnerSelf) {
      const selfCode = (currentUser.partnerCode || '').trim().toUpperCase();
      const filtered = list.filter(
        (p) =>
          (selfCode && p.partnerCode === selfCode) ||
          p.partnerName.toLowerCase() === currentUser.name.toLowerCase(),
      );
      if (filtered.length > 0) return filtered;
      return [
        {
          partnerCode: selfCode || 'PARTNER',
          partnerName: currentUser.name,
          customerCode: currentUser.userCode,
          email: currentUser.email,
          commissionRatePct: currentUser.commissionRatePct ?? 15,
          isActive: currentUser.isActive,
        },
      ];
    }

    return list;
  }, [customers, partnerCodes, commissions, isPartnerSelf, currentUser]);

  const partnerByCode = useMemo(() => {
    const map = new Map<string, PartnerDirectoryEntry>();
    for (const p of partnerDirectory) map.set(p.partnerCode, p);
    return map;
  }, [partnerDirectory]);

  const partnerByCustomerCode = useMemo(() => {
    const map = new Map<string, PartnerDirectoryEntry>();
    for (const p of partnerDirectory) {
      if (p.customerCode) map.set(p.customerCode.trim().toUpperCase(), p);
    }
    return map;
  }, [partnerDirectory]);

  const partnerByNameLower = useMemo(() => {
    const map = new Map<string, PartnerDirectoryEntry>();
    for (const p of partnerDirectory) {
      map.set(p.partnerName.trim().toLowerCase(), p);
    }
    return map;
  }, [partnerDirectory]);

  const allSalesRows = useMemo(
    () => buildUnifiedSalesRows({ salesInvoices, salesOrders, orders }),
    [salesInvoices, salesOrders, orders],
  );

  const attributedRows = useMemo<PartnerAttributedRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const results: PartnerAttributedRow[] = [];

    for (const row of allSalesRows) {
      if (row.statusTone === 'danger') continue;
      if (dateFrom && row.date < dateFrom) continue;
      if (dateTo && row.date > dateTo) continue;

      let matchedPartner: PartnerDirectoryEntry | undefined;
      let attributionType: AttributionType | null = null;

      const rawCode = (row.partnerCode || '').trim().toUpperCase();
      if (rawCode) {
        matchedPartner = partnerByCode.get(rawCode) ?? {
          partnerCode: rawCode,
          partnerName: row.partnerName || rawCode,
          commissionRatePct: 15,
          isActive: true,
        };
        attributionType = 'referral';
      } else {
        const custCode = (row.customerCode || '').trim().toUpperCase();
        const byCustCode = custCode ? partnerByCustomerCode.get(custCode) : undefined;
        const byName = partnerByNameLower.get(row.customerName.trim().toLowerCase());
        const directPartner = byCustCode ?? byName;
        if (directPartner) {
          matchedPartner = directPartner;
          attributionType = 'direct_account';
        }
      }

      if (!matchedPartner || !attributionType) continue;
      if (isPartnerSelf) {
        const selfCode = (currentUser.partnerCode || '').trim().toUpperCase();
        const belongsToSelf =
          (selfCode && matchedPartner.partnerCode === selfCode) ||
          matchedPartner.partnerName.toLowerCase() === currentUser.name.toLowerCase();
        if (!belongsToSelf) continue;
      }

      if (selectedPartnerCode !== 'all' && matchedPartner.partnerCode !== selectedPartnerCode) {
        continue;
      }
      if (attributionFilter !== 'all' && attributionType !== attributionFilter) {
        continue;
      }

      let totalAmount = row.totalAmount;
      let paidAmount = row.paidAmount;
      let remainingAmount = row.remainingAmount;
      let discountAmount = row.discountAmount;
      const distinctLineNames = Array.from(
        new Set(row.items.map((it) => it.businessLineName).filter(Boolean)),
      );
      let businessLineLabel =
        distinctLineNames.length > 0 ? distinctLineNames.join(', ') : row.businessLineName;

      if (lineFilter !== 'all') {
        const slices = allocateSalesRowByBusinessLine(row);
        const targetSlice = slices.find((s) => s.businessLineKey === lineFilter);
        if (!targetSlice) continue;
        totalAmount = targetSlice.totalAmount;
        paidAmount = targetSlice.paidAmount;
        remainingAmount = targetSlice.remainingAmount;
        discountAmount = targetSlice.discountAmount;
        businessLineLabel = targetSlice.businessLineName;
      }

      if (q) {
        const hit =
          matchedPartner.partnerName.toLowerCase().includes(q) ||
          matchedPartner.partnerCode.toLowerCase().includes(q) ||
          row.refNumber.toLowerCase().includes(q) ||
          (row.secondaryRef || '').toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          businessLineLabel.toLowerCase().includes(q) ||
          row.items.some((it) => it.productName.toLowerCase().includes(q));
        if (!hit) continue;
      }

      results.push({
        row,
        partnerCode: matchedPartner.partnerCode,
        partnerName: matchedPartner.partnerName,
        attributionType,
        businessLineLabel,
        totalAmount,
        paidAmount,
        remainingAmount,
        discountAmount,
      });
    }

    return results;
  }, [
    allSalesRows,
    dateFrom,
    dateTo,
    partnerByCode,
    partnerByCustomerCode,
    partnerByNameLower,
    isPartnerSelf,
    currentUser,
    selectedPartnerCode,
    attributionFilter,
    lineFilter,
    searchQuery,
  ]);

  const partnerRecap = useMemo(() => {
    const commissionByCode = new Map<
      string,
      { total: number; paid: number; pending: number }
    >();
    if (attributionFilter !== 'direct_account') {
      for (const c of commissions) {
        const cDate = (c.paidAt || c.createdAt).slice(0, 10);
        if (dateFrom && cDate < dateFrom) continue;
        if (dateTo && cDate > dateTo) continue;
        if (lineFilter !== 'all') {
          const blKey = businessLines.find((b) => b.name === c.businessLineName)?.key;
          if (blKey !== lineFilter) continue;
        }
        const code = c.partnerCode.trim().toUpperCase();
        const cur = commissionByCode.get(code) ?? { total: 0, paid: 0, pending: 0 };
        cur.total += c.commissionAmount;
        if (c.status === 'paid') cur.paid += c.commissionAmount;
        else cur.pending += c.commissionAmount;
        commissionByCode.set(code, cur);
      }
    }

    const map = new Map<
      string,
      {
        partnerCode: string;
        partnerName: string;
        customerCode?: string;
        commissionRatePct: number;
        referralTx: number;
        directTx: number;
        txCount: number;
        totalSales: number;
        paidTotal: number;
        remainingTotal: number;
        commissionTotal: number;
        commissionPaid: number;
        commissionPending: number;
      }
    >();

    for (const p of partnerDirectory) {
      if (selectedPartnerCode !== 'all' && p.partnerCode !== selectedPartnerCode) continue;
      const comm = commissionByCode.get(p.partnerCode) ?? { total: 0, paid: 0, pending: 0 };
      map.set(p.partnerCode, {
        partnerCode: p.partnerCode,
        partnerName: p.partnerName,
        customerCode: p.customerCode,
        commissionRatePct: p.commissionRatePct,
        referralTx: 0,
        directTx: 0,
        txCount: 0,
        totalSales: 0,
        paidTotal: 0,
        remainingTotal: 0,
        commissionTotal: comm.total,
        commissionPaid: comm.paid,
        commissionPending: comm.pending,
      });
    }

    for (const item of attributedRows) {
      const comm = commissionByCode.get(item.partnerCode) ?? { total: 0, paid: 0, pending: 0 };
      const cur = map.get(item.partnerCode) ?? {
        partnerCode: item.partnerCode,
        partnerName: item.partnerName,
        commissionRatePct: 15,
        referralTx: 0,
        directTx: 0,
        txCount: 0,
        totalSales: 0,
        paidTotal: 0,
        remainingTotal: 0,
        commissionTotal: comm.total,
        commissionPaid: comm.paid,
        commissionPending: comm.pending,
      };
      cur.txCount += 1;
      if (item.attributionType === 'referral') cur.referralTx += 1;
      else cur.directTx += 1;
      cur.totalSales += item.totalAmount;
      cur.paidTotal += item.paidAmount;
      cur.remainingTotal += item.remainingAmount;
      map.set(item.partnerCode, cur);
    }

    const q = searchQuery.trim().toLowerCase();
    return Array.from(map.values())
      .filter((row) => {
        if (!q) return true;
        return (
          row.partnerName.toLowerCase().includes(q) ||
          row.partnerCode.toLowerCase().includes(q) ||
          row.txCount > 0
        );
      })
      .sort((a, b) => b.totalSales - a.totalSales);
  }, [
    partnerDirectory,
    commissions,
    businessLines,
    attributionFilter,
    lineFilter,
    dateFrom,
    dateTo,
    selectedPartnerCode,
    attributedRows,
    searchQuery,
  ]);

  const summary = useMemo(() => {
    const activePartnerCount = partnerRecap.filter((p) => p.txCount > 0).length;
    const totalSales = partnerRecap.reduce((s, p) => s + p.totalSales, 0);
    const totalPaid = partnerRecap.reduce((s, p) => s + p.paidTotal, 0);
    const totalRemaining = partnerRecap.reduce((s, p) => s + p.remainingTotal, 0);
    const totalCommission = partnerRecap.reduce((s, p) => s + p.commissionTotal, 0);
    const totalCommissionPaid = partnerRecap.reduce((s, p) => s + p.commissionPaid, 0);
    const totalTx = attributedRows.length;

    return {
      activePartnerCount,
      registeredPartnerCount: partnerRecap.length,
      totalTx,
      totalSales,
      totalPaid,
      totalRemaining,
      totalCommission,
      totalCommissionPaid,
    };
  }, [partnerRecap, attributedRows]);

  const displayedRows = useMemo(
    () => attributedRows.slice(0, pageSize),
    [attributedRows, pageSize],
  );

  function handleExportCsv() {
    const headers = [
      'Kode Partner',
      'Nama Partner',
      'Transaksi Referral',
      'Transaksi Akun Partner',
      'Total Transaksi',
      'Total Penjualan (Rp)',
      'Sudah Dibayar (Rp)',
      'Sisa Tagihan (Rp)',
      'Komisi Tercatat (Rp)',
      'Kontribusi (%)',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...partnerRecap.map((p) => {
        const share =
          summary.totalSales > 0 ? Math.round((p.totalSales / summary.totalSales) * 100) : 0;
        return [
          p.partnerCode,
          p.partnerName,
          p.referralTx,
          p.directTx,
          p.txCount,
          p.totalSales,
          p.paidTotal,
          p.remainingTotal,
          p.commissionTotal,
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
    link.download = `laporan-penjualan-partner-${getJakartaToday()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-semibold text-[#1D2129] dark:text-white">
            Penjualan Partner
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isPartnerSelf
              ? 'Rekapitulasi performa penjualan referral serta transaksi akun partner Anda.'
              : 'Rekapitulasi penjualan per mitra partner, baik melalui kode referral maupun transaksi langsung akun partner.'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={partnerRecap.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] transition-colors hover:bg-[#F5F6F8] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
          searchPlaceholder="Cari nama partner, kode partner, No. Invoice/SO, atau pelanggan..."
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          filters={
            <>
              {!isPartnerSelf && (
                <select
                  value={selectedPartnerCode}
                  onChange={(e) => setSelectedPartnerCode(e.target.value)}
                  aria-label="Filter Partner"
                  className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="all">Semua Partner</option>
                  {partnerDirectory.map((p) => (
                    <option key={p.partnerCode} value={p.partnerCode}>
                      {p.partnerName} ({p.partnerCode})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={attributionFilter}
                onChange={(e) =>
                  setAttributionFilter(e.target.value as 'all' | AttributionType)
                }
                aria-label="Filter Jenis Penjualan Partner"
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Jenis (Referral &amp; Akun)</option>
                <option value="referral">Referral Partner</option>
                <option value="direct_account">Transaksi Akun Partner</option>
              </select>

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
                Performa Penjualan &amp; Komisi Partner
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {summary.activePartnerCount} / {summary.registeredPartnerCount} partner aktif · {summary.totalTx} transaksi tercatat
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
                <span className="text-slate-500 dark:text-slate-400">Komisi: </span>
                <span className="font-mono-tabular font-semibold text-[#8B5CF6] dark:text-purple-400">
                  {formatRupiah(summary.totalCommission)}
                </span>
              </div>
            </div>
          </div>

          {partnerRecap.filter((p) => p.totalSales > 0 || p.commissionTotal > 0).length === 0 ? (
            <div className="flex h-[290px] items-center justify-center text-xs text-slate-400">
              Belum ada transaksi partner pada filter saat ini.
            </div>
          ) : (
            <div className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={partnerRecap
                    .filter((p) => p.totalSales > 0 || p.commissionTotal > 0)
                    .slice(0, 8)
                    .map((p) => ({
                      name: truncateChartLabel(p.partnerName, 14),
                      fullName: `${p.partnerName} (${p.partnerCode})`,
                      penjualan: p.totalSales,
                      terbayar: p.paidTotal,
                      komisi: p.commissionTotal,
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
                      name === 'penjualan' ? 'Total Penjualan' : name === 'terbayar' ? 'Terbayar' : 'Komisi',
                    ]}
                    contentStyle={TOOLTIP_CONTENT_STYLE}
                  />
                  <Legend
                    formatter={(value) =>
                      value === 'penjualan' ? 'Total Penjualan' : value === 'terbayar' ? 'Terbayar' : 'Komisi'
                    }
                    wrapperStyle={{ fontSize: '12px' }}
                  />
                  <Bar dataKey="penjualan" fill="#1677FF" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="terbayar" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="komisi" fill="#8B5CF6" radius={[4, 4, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Status Pembayaran &amp; Komisi
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Komisi cair: {formatRupiah(summary.totalCommissionPaid)}
            </p>
          </div>

          {summary.totalPaid + summary.totalRemaining <= 0 ? (
            <div className="flex h-[210px] items-center justify-center text-xs text-slate-400">
              Belum ada nilai transaksi.
            </div>
          ) : (
            <div className="h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={[
                      { name: 'Terbayar', value: summary.totalPaid, color: '#10B981' },
                      { name: 'Sisa Piutang', value: summary.totalRemaining, color: '#F59E0B' },
                    ].filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {[
                      { name: 'Terbayar', value: summary.totalPaid, color: '#10B981' },
                      { name: 'Sisa Piutang', value: summary.totalRemaining, color: '#F59E0B' },
                    ]
                      .filter((d) => d.value > 0)
                      .map((entry) => (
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
                Total Terbayar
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

      {/* Table 1: Rekap per Partner */}
      <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Rekap Penjualan per Partner
          </h2>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            {partnerRecap.length} partner
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Partner</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Referral</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Akun Partner</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Total Trx</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Total Penjualan</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Terbayar</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Sisa Tagihan</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Komisi Tercatat</th>
                <th className="px-4 py-3 min-w-[130px]">Kontribusi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {partnerRecap.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    Tidak ada data partner yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                partnerRecap.map((p) => {
                  const share =
                    summary.totalSales > 0
                      ? Math.round((p.totalSales / summary.totalSales) * 100)
                      : 0;
                  return (
                    <tr key={p.partnerCode} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2129] dark:text-white">
                          {p.partnerName}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {p.partnerCode}
                          {p.customerCode ? ` · ${p.customerCode}` : ''} · Komisi {p.commissionRatePct}%
                        </div>
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-slate-600 dark:text-slate-300">
                        {p.referralTx}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-slate-600 dark:text-slate-300">
                        {p.directTx}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1D2129] dark:text-white">
                        {p.txCount}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1D2129] whitespace-nowrap dark:text-white">
                        {formatRupiah(p.totalSales)}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-[#16A34A] whitespace-nowrap dark:text-emerald-400">
                        {formatRupiah(p.paidTotal)}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-[#D97706] whitespace-nowrap dark:text-amber-400">
                        {p.remainingTotal > 0 ? formatRupiah(p.remainingTotal) : '-'}
                      </td>
                      <td className="font-mono-tabular px-3 py-3 text-right text-slate-700 whitespace-nowrap dark:text-slate-200">
                        {p.commissionTotal > 0 ? formatRupiah(p.commissionTotal) : '-'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-[#1677FF]"
                              style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
                            />
                          </div>
                          <span className="font-mono-tabular w-9 text-right text-slate-600 dark:text-slate-300">
                            {share}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Table 2: Rincian Transaksi Partner */}
      <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Rincian Transaksi Partner
          </h2>
          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            Menampilkan {displayedRows.length} dari {attributedRows.length} transaksi
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                <th className="px-3 py-3 whitespace-nowrap">No. Referensi</th>
                <th className="px-3 py-3">Partner</th>
                <th className="px-3 py-3 whitespace-nowrap">Jenis</th>
                <th className="px-3 py-3">Pelanggan</th>
                <th className="px-3 py-3">Lini Bisnis</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Total</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Terbayar</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Sisa</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
              {displayedRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                    Belum ada transaksi penjualan partner yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                displayedRows.map((item) => (
                  <tr key={item.row.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="font-mono-tabular px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-300">
                      {formatDateShort(item.row.date)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                        {item.row.refNumber}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.row.sourceLabel}
                        {item.row.secondaryRef ? ` · ${item.row.secondaryRef}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#1D2129] dark:text-white">
                        {item.partnerName}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        {item.partnerCode}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          item.attributionType === 'referral'
                            ? 'text-[#1677FF] dark:text-blue-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {item.attributionType === 'referral'
                          ? 'Referral Partner'
                          : 'Akun Partner'}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-[#1D2129] dark:text-white">
                        {item.row.customerName}
                      </div>
                      {item.row.customerCode && (
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {item.row.customerCode}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                      {item.businessLineLabel}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right font-semibold text-[#1D2129] whitespace-nowrap dark:text-white">
                      {formatRupiah(item.totalAmount)}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-[#16A34A] whitespace-nowrap dark:text-emerald-400">
                      {formatRupiah(item.paidAmount)}
                    </td>
                    <td className="font-mono-tabular px-3 py-3 text-right text-[#D97706] whitespace-nowrap dark:text-amber-400">
                      {item.remainingAmount > 0 ? formatRupiah(item.remainingAmount) : '-'}
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold whitespace-nowrap ${getToneClass(
                        item.row.statusTone,
                      )}`}
                    >
                      {item.row.statusLabel}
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
