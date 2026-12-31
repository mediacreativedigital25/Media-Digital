import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  Ban,
  Eye,
  Lock,
  PackageCheck,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatDateShort,
  formatDateTime,
  formatRupiah,
} from '../lib/api.ts';
import { getJakartaToday } from '../lib/salesAnalytics.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  PaymentStatus,
  Product,
  SalesInvoice,
  SalesInvoiceRestockItem,
} from '../types/domain.ts';
import { useAlert, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface InvoiceCancellationSectionProps {
  authToken: string;
  salesInvoices: SalesInvoice[];
  products: Product[];
  businessLines: BusinessLine[];
  onRefresh: () => Promise<void>;
  onOpenInvoiceDetail?: (invoiceId: string) => void;
}

const MAX_CANCEL_AGE_DAYS = 7;

const ACTIVE_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: 'Belum Lunas',
  submitted: 'Menunggu Verifikasi',
  dp: 'DP',
  cicil: 'Cicilan',
  paid: 'Lunas',
  refunded: 'Refund',
  void: 'Dibatalkan (Void)',
};

const ACTIVE_STATUS_COLOR: Record<PaymentStatus, string> = {
  unpaid: 'text-[#FAAD14]',
  submitted: 'text-[#1677FF]',
  dp: 'text-[#1677FF]',
  cicil: 'text-[#722ED1] dark:text-purple-400',
  paid: 'text-[#52C41A]',
  refunded: 'text-[#FF4D4F]',
  void: 'text-[#FF4D4F]',
};

function computeInvoiceAgeDays(inv: SalesInvoice, todayIso: string): number {
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test((inv.invoiceDate || '').trim())
    ? inv.invoiceDate.trim()
    : (inv.createdAt || todayIso).slice(0, 10);
  const invMs = new Date(`${dateStr}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(invMs) || !Number.isFinite(todayMs)) return 0;
  return Math.floor((todayMs - invMs) / 86400000);
}

export function InvoiceCancellationSection({
  authToken,
  salesInvoices,
  products,
  businessLines,
  onRefresh,
  onOpenInvoiceDetail,
}: InvoiceCancellationSectionProps) {
  const showAlert = useAlert();
  const loading = useLoading();

  const [activeTab, setActiveTab] = useState<'eligible' | 'voided'>('eligible');
  const [searchQuery, setSearchQuery] = useState('');
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | 'within_7d' | 'over_7d'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);

  const [targetInvoice, setTargetInvoice] = useState<SalesInvoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const todayIso = getJakartaToday();

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  useEffect(() => {
    if (!targetInvoice) return;
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        setTargetInvoice(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [targetInvoice, submitting]);

  const activeInvoicesWithAge = useMemo(() => {
    return salesInvoices
      .filter((inv) => inv.paymentStatus !== 'void' && inv.paymentStatus !== 'refunded')
      .map((inv) => {
        const ageDays = computeInvoiceAgeDays(inv, todayIso);
        return { inv, ageDays, canCancel: ageDays <= MAX_CANCEL_AGE_DAYS };
      })
      .sort((a, b) => (b.inv.invoiceDate || '').localeCompare(a.inv.invoiceDate || ''));
  }, [salesInvoices, todayIso]);

  const voidedInvoices = useMemo(() => {
    return salesInvoices
      .filter((inv) => inv.paymentStatus === 'void')
      .sort((a, b) =>
        (b.canceledAt || b.updatedAt || b.invoiceDate).localeCompare(
          a.canceledAt || a.updatedAt || a.invoiceDate,
        ),
      );
  }, [salesInvoices]);

  const kpi = useMemo(() => {
    let within7d = 0;
    let over7d = 0;
    for (const row of activeInvoicesWithAge) {
      if (row.canCancel) within7d += 1;
      else over7d += 1;
    }
    const totalVoided = voidedInvoices.length;
    const totalRestockedUnits = voidedInvoices.reduce(
      (sum, inv) =>
        sum + (inv.restockedItems || []).reduce((sub, it) => sub + Math.max(0, it.qty || 0), 0),
      0,
    );
    return { within7d, over7d, totalVoided, totalRestockedUnits };
  }, [activeInvoicesWithAge, voidedInvoices]);

  const filteredActive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeInvoicesWithAge
      .filter(({ inv, canCancel }) => {
        const matchLine = lineFilter === 'all' || inv.businessLineKey === lineFilter;
        const matchEligibility =
          eligibilityFilter === 'all' ||
          (eligibilityFilter === 'within_7d' ? canCancel : !canCancel);
        const matchFrom = !dateFrom || inv.invoiceDate >= dateFrom;
        const matchTo = !dateTo || inv.invoiceDate <= dateTo;
        const matchQ =
          !q ||
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.soNumber.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.customerCode || '').toLowerCase().includes(q) ||
          inv.items.some((it) => it.productName.toLowerCase().includes(q));
        return matchLine && matchEligibility && matchFrom && matchTo && matchQ;
      })
      .slice(0, pageSize);
  }, [activeInvoicesWithAge, lineFilter, eligibilityFilter, dateFrom, dateTo, searchQuery, pageSize]);

  const filteredVoided = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return voidedInvoices
      .filter((inv) => {
        const matchLine = lineFilter === 'all' || inv.businessLineKey === lineFilter;
        const matchFrom = !dateFrom || inv.invoiceDate >= dateFrom;
        const matchTo = !dateTo || inv.invoiceDate <= dateTo;
        const matchQ =
          !q ||
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.soNumber.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.cancelReason || '').toLowerCase().includes(q) ||
          (inv.canceledBy || '').toLowerCase().includes(q);
        return matchLine && matchFrom && matchTo && matchQ;
      })
      .slice(0, pageSize);
  }, [voidedInvoices, lineFilter, dateFrom, dateTo, searchQuery, pageSize]);

  function openVoidModal(inv: SalesInvoice) {
    setTargetInvoice(inv);
    setCancelReason('');
    setModalError('');
  }

  async function handleConfirmVoid(e: FormEvent) {
    e.preventDefault();
    if (!targetInvoice) return;
    const cleanReason = cancelReason.trim();
    if (cleanReason.length < 3) {
      setModalError('Alasan pembatalan wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitting(true);
    setModalError('');
    try {
      const res = await apiFetch<{
        salesInvoice: SalesInvoice;
        restockedItems: SalesInvoiceRestockItem[];
      }>(`/api/sales-invoices/${encodeURIComponent(targetInvoice.id)}/void`, {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({ reason: cleanReason }),
      });

      const restockedText =
        res.restockedItems && res.restockedItems.length > 0
          ? ` Stok dikembalikan: ${res.restockedItems
              .map((it) => `${it.productName}${it.sku ? ` (${it.sku})` : ''} +${it.qty}`)
              .join(', ')}.`
          : '';

      setTargetInvoice(null);
      await onRefresh();
      setActiveTab('voided');
      await showAlert({
        title: 'Invoice Berhasil Dibatalkan',
        message: `Invoice ${res.salesInvoice.invoiceNumber} telah diubah ke status Void dan dikeluarkan dari tagihan aktif.${restockedText}`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setModalError(err instanceof Error ? err.message : 'Gagal membatalkan invoice.');
    } finally {
      setSubmitting(false);
    }
  }

  const targetRestockPreview = useMemo(() => {
    if (!targetInvoice) return [];
    return targetInvoice.items.map((item) => {
      const prod = productById.get(item.productId);
      const isStockTracked = Boolean(prod?.trackStock);
      return {
        productId: item.productId,
        productName: item.productName,
        sku: prod?.sku,
        qty: item.qty,
        isStockTracked,
        currentStock: prod?.stock,
      };
    });
  }, [targetInvoice, productById]);

  return (
    <div className="space-y-5">
      {/* Header & SOP Banner */}
      <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
              Pembatalan Invoice (Void &amp; Pengembalian Stok)
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Membatalkan invoice aktif tanpa menghapus riwayat dokumen. Invoice berstatus{' '}
              <span className="font-semibold text-[#FF4D4F]">Dibatalkan (Void)</span> otomatis
              dikeluarkan dari Daftar Tagihan, Penerimaan Pembayaran, Laporan Penjualan, dan
              mengembalikan stok SKU yang terkelola.
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            Ketentuan SOP: Maksimal {MAX_CANCEL_AGE_DAYS} hari sejak tanggal terbit invoice
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Dapat Dibatalkan (≤ 7 Hari)
          </div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#1677FF]">
            {kpi.within7d}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Invoice dalam masa toleransi</div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Melebihi Batas (&gt; 7 Hari)
          </div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-slate-700 dark:text-slate-200">
            {kpi.over7d}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Terkunci otomatis oleh SOP</div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Arsip Invoice Void
          </div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#FF4D4F]">
            {kpi.totalVoided}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Tersimpan untuk audit</div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Stok SKU Dikembalikan
          </div>
          <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#52C41A]">
            {kpi.totalRestockedUnits}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Total unit restock otomatis</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('eligible')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'eligible'
              ? 'bg-[#1677FF] text-white'
              : 'border border-[#E6E8EC] bg-white text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Ban className="h-3.5 w-3.5" />
          <span>Pengajuan Pembatalan ({activeInvoicesWithAge.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('voided')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'voided'
              ? 'bg-[#1677FF] text-white'
              : 'border border-[#E6E8EC] bg-white text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          <Archive className="h-3.5 w-3.5" />
          <span>Arsip Dibatalkan / Void ({voidedInvoices.length})</span>
        </button>
      </div>

      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={
          activeTab === 'eligible'
            ? 'Cari no. invoice, no. SO, pelanggan, atau produk...'
            : 'Cari no. invoice, pelanggan, alasan, atau petugas void...'
        }
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={lineFilter}
              onChange={(e) => setLineFilter(e.target.value as 'all' | BusinessLineKey)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Market Bisnis</option>
              {businessLines.map((bl) => (
                <option key={bl.id} value={bl.key}>
                  {bl.name}
                </option>
              ))}
            </select>
            {activeTab === 'eligible' && (
              <select
                value={eligibilityFilter}
                onChange={(e) =>
                  setEligibilityFilter(e.target.value as 'all' | 'within_7d' | 'over_7d')
                }
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">Semua Umur Invoice</option>
                <option value="within_7d">Bisa Dibatalkan (≤ 7 Hari)</option>
                <option value="over_7d">Melebihi 7 Hari (Terkunci)</option>
              </select>
            )}
          </div>
        }
      />

      {activeTab === 'eligible' ? (
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          {filteredActive.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada invoice aktif yang sesuai dengan filter pencarian.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">No Invoice / SO</th>
                    <th className="px-4 py-3 font-medium">Tgl Terbit &amp; Umur</th>
                    <th className="px-4 py-3 font-medium">Pelanggan</th>
                    <th className="px-4 py-3 font-medium">Item &amp; Pengaruh Stok</th>
                    <th className="px-4 py-3 text-right font-medium">Total Tagihan</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {filteredActive.map(({ inv, ageDays, canCancel }) => {
                    const paidAmt = Math.max(
                      0,
                      inv.paidAmount ?? (inv.paymentStatus === 'paid' ? inv.totalAmount : 0),
                    );
                    const trackedCount = inv.items.filter(
                      (it) => productById.get(it.productId)?.trackStock,
                    ).length;
                    const trackedUnits = inv.items.reduce((sum, it) => {
                      const prod = productById.get(it.productId);
                      return sum + (prod?.trackStock ? it.qty : 0);
                    }, 0);

                    return (
                      <tr key={inv.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono-tabular font-bold text-[#1D2129] dark:text-white">
                            {inv.invoiceNumber}
                          </div>
                          <div className="font-mono-tabular text-[11px] text-slate-400">
                            {inv.soNumber}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono-tabular text-slate-700 dark:text-slate-200">
                            {formatDateShort(inv.invoiceDate)}
                          </div>
                          <div
                            className={`font-mono-tabular text-[11px] font-medium ${
                              canCancel
                                ? 'text-[#52C41A]'
                                : 'text-[#FF4D4F]'
                            }`}
                          >
                            {ageDays <= 0
                              ? 'Hari ini (0 hari)'
                              : `${ageDays} hari lalu`}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {inv.customerName}
                          </div>
                          <div className="text-[11px] text-slate-400">{inv.businessLineName}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-700 dark:text-slate-200">
                            {inv.items[0]?.productName || '-'}
                            {inv.items.length > 1 ? ` (+${inv.items.length - 1})` : ''}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {trackedCount > 0
                              ? `SKU Ber-Stok: restock +${trackedUnits} unit`
                              : 'Layanan non-stok'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                            {formatRupiah(inv.totalAmount)}
                          </div>
                          {paidAmt > 0 && (
                            <div className="font-mono-tabular text-[11px] text-slate-400">
                              Terbayar {formatRupiah(paidAmt)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${ACTIVE_STATUS_COLOR[inv.paymentStatus]}`}
                          >
                            {ACTIVE_STATUS_LABEL[inv.paymentStatus]}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {onOpenInvoiceDetail && (
                              <button
                                type="button"
                                onClick={() => onOpenInvoiceDetail(inv.id)}
                                title="Lihat detail faktur"
                                aria-label="Lihat detail faktur"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-500 transition-colors hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {canCancel ? (
                              <button
                                type="button"
                                onClick={() => openVoidModal(inv)}
                                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/30"
                              >
                                <Ban className="h-3 w-3" />
                                <span>Batalkan</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled
                                title={`Tidak dapat dibatalkan karena usia invoice ${ageDays} hari (> 7 hari)`}
                                className="inline-flex cursor-not-allowed items-center gap-1 rounded-md border border-[#E6E8EC] bg-[#F5F6F8] px-2.5 py-1 text-[11px] font-medium text-slate-400 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-500"
                              >
                                <Lock className="h-3 w-3" />
                                <span>Lewat 7 Hari</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          {filteredVoided.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Belum ada invoice yang dibatalkan (Void).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">No Invoice</th>
                    <th className="px-4 py-3 font-medium">Tgl Invoice / Void</th>
                    <th className="px-4 py-3 font-medium">Pelanggan</th>
                    <th className="px-4 py-3 font-medium">Alasan Pembatalan</th>
                    <th className="px-4 py-3 font-medium">Pengembalian Stok</th>
                    <th className="px-4 py-3 text-right font-medium">Nilai Awal</th>
                    <th className="px-5 py-3 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {filteredVoided.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 whitespace-nowrap">
                        <div className="font-mono-tabular font-bold text-[#FF4D4F]">
                          {inv.invoiceNumber}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {inv.soNumber}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono-tabular text-slate-700 dark:text-slate-200">
                          Terbit: {formatDateShort(inv.invoiceDate)}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          Void: {inv.canceledAt ? formatDateTime(inv.canceledAt) : '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">
                          {inv.customerName}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Oleh: {inv.canceledBy || '-'}
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-slate-600 dark:text-slate-300">
                        <p className="line-clamp-2">{inv.cancelReason || '-'}</p>
                      </td>
                      <td className="px-4 py-3">
                        {inv.restockedItems && inv.restockedItems.length > 0 ? (
                          <div className="space-y-0.5 text-[11px] text-[#52C41A]">
                            {inv.restockedItems.map((it, idx) => (
                              <div key={`${it.productId}-${idx}`} className="font-medium">
                                +{it.qty} {it.sku ? `[${it.sku}] ` : ''}
                                {it.productName}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Tidak ada SKU ber-stok</span>
                        )}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap text-slate-400 line-through">
                        {formatRupiah(inv.totalAmount)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {onOpenInvoiceDetail && (
                          <button
                            type="button"
                            onClick={() => onOpenInvoiceDetail(inv.id)}
                            title="Lihat arsip faktur"
                            aria-label="Lihat arsip faktur"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-500 transition-colors hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal Konfirmasi Pembatalan Invoice */}
      {targetInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!submitting) setTargetInvoice(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Batalkan Invoice ${targetInvoice.invoiceNumber}`}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] px-6 py-4 dark:border-slate-800">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-red-50 p-2 text-[#FF4D4F] dark:bg-red-950/40">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                    Konfirmasi Pembatalan Invoice (Void)
                  </h2>
                  <p className="mt-0.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                    {targetInvoice.invoiceNumber} · {targetInvoice.customerName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setTargetInvoice(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-[#F5F6F8] hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmVoid} className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
              {modalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {modalError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <div className="text-[11px] text-slate-400">Tanggal Terbit Invoice</div>
                  <div className="font-mono-tabular mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {formatDateShort(targetInvoice.invoiceDate)} (
                    {computeInvoiceAgeDays(targetInvoice, todayIso)} hari lalu)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Total Tagihan</div>
                  <div className="font-mono-tabular mt-0.5 font-bold text-[#1D2129] dark:text-white">
                    {formatRupiah(targetInvoice.totalAmount)}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-[#1D2129] dark:text-white">
                  <PackageCheck className="h-3.5 w-3.5 text-[#1677FF]" />
                  <span>Dampak Item &amp; Pengembalian Stok SKU</span>
                </div>
                <div className="divide-y divide-[#E6E8EC] rounded-xl border border-[#E6E8EC] dark:divide-slate-800 dark:border-slate-800">
                  {targetRestockPreview.map((item, idx) => (
                    <div
                      key={`${item.productId}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#1D2129] dark:text-white">
                          {item.productName}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {item.sku ? `SKU: ${item.sku} · ` : ''}Qty faktur: {item.qty}
                        </div>
                      </div>
                      {item.isStockTracked ? (
                        <span className="font-mono-tabular shrink-0 font-semibold text-[#52C41A]">
                          Restock +{item.qty} (Stok: {item.currentStock ?? 0} →{' '}
                          {(item.currentStock ?? 0) + item.qty})
                        </span>
                      ) : (
                        <span className="shrink-0 text-[11px] text-slate-400">
                          Produk non-stok
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#1D2129] dark:text-white">
                  Alasan Pembatalan Invoice *
                </label>
                <textarea
                  rows={3}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Contoh: Salah nominal / perubahan pesanan oleh klien / dibatalkan sebelum produksi."
                  className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setTargetInvoice(null)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-[#F5F6F8] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF4D4F] px-4 py-2 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-60"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>{submitting ? 'Memproses...' : 'Konfirmasi Batalkan (Void)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
