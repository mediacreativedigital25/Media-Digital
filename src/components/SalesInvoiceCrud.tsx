import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ExternalLink,
  Eye,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import { formatUserAddressShort } from '../lib/discount.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  CashBankAccount,
  OrderRecord,
  PublicUser,
  SalesInvoice,
  SalesOrder,
  UserRole,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface SalesInvoiceRouteState {
  view: 'list' | 'create' | 'detail';
  invoiceId?: string;
  preselectedSoId?: string;
}

interface SalesInvoiceCrudProps {
  route: SalesInvoiceRouteState;
  authToken: string;
  currentUser: PublicUser;
  salesInvoices: SalesInvoice[];
  salesOrders: SalesOrder[];
  cashBankAccounts?: CashBankAccount[];
  customers: PublicUser[];
  businessLines: BusinessLine[];
  onRefresh: () => Promise<void>;
  onNavigateRoute: (route: SalesInvoiceRouteState) => void;
  onOpenSalesOrderDetail?: (soId: string) => void;
}

const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  partner_group: 'Partner Grup',
  partner: 'Partner',
  client: 'Client',
};

function addDaysToIsoDate(isoDate: string, days: number): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  }
  return new Date(parsed.getTime() + days * 86400000).toISOString().slice(0, 10);
}

export function SalesInvoiceCrud({
  route,
  authToken,
  currentUser,
  salesInvoices,
  salesOrders,
  cashBankAccounts = [],
  customers,
  businessLines,
  onRefresh,
  onNavigateRoute,
  onOpenSalesOrderDetail,
}: SalesInvoiceCrudProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const [searchQuery, setSearchQuery] = useState('');
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Form state for Tambah Invoice
  const [selectedSoId, setSelectedSoId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() =>
    addDaysToIsoDate(new Date().toISOString().slice(0, 10), 7),
  );
  const [notes, setNotes] = useState('');
  const [sendWhatsapp, setSendWhatsapp] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Sales Order Picker Modal state
  const [soPickerOpen, setSoPickerOpen] = useState(false);
  const [soSearch, setSoSearch] = useState('');
  const [soLineFilter, setSoLineFilter] = useState<'all' | BusinessLineKey>('all');

  const canEditTransactionDate = currentUser.role === 'super_admin';
  const isReadOnlyClient = currentUser.role === 'client';

  // Lock background page scrolling whenever modal is open
  useEffect(() => {
    if (!soPickerOpen) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [soPickerOpen]);

  // Only Confirmed SOs that do NOT have an invoice yet can be converted via Tambah Invoice
  const eligibleSalesOrders = useMemo(
    () =>
      salesOrders
        .filter((so) => so.status === 'confirmed' && !so.linkedInvoiceNumber)
        .sort((a, b) =>
          compareNewestFirst(a.soDate, b.soDate, a.createdAt, b.createdAt, a.soNumber, b.soNumber),
        ),
    [salesOrders],
  );

  const selectedSo = useMemo(
    () => eligibleSalesOrders.find((so) => so.id === selectedSoId) || null,
    [eligibleSalesOrders, selectedSoId],
  );

  const customerByEmail = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of customers) {
      map.set(u.email.toLowerCase(), u);
    }
    return map;
  }, [customers]);

  // Initialize create form when navigating to 'create'
  useEffect(() => {
    if (route.view !== 'create') return;
    const today = new Date().toISOString().slice(0, 10);
    setInvoiceDate(today);
    setDueDate(addDaysToIsoDate(today, 7));
    setFormError('');
    setSendWhatsapp(true);

    if (route.preselectedSoId) {
      const target = eligibleSalesOrders.find((so) => so.id === route.preselectedSoId);
      if (target) {
        setSelectedSoId(target.id);
        setNotes(target.notes || '');
        return;
      }
    }
    setSelectedSoId('');
    setNotes('');
  }, [route.view, route.preselectedSoId, eligibleSalesOrders]);

  const detailInvoice = useMemo(() => {
    if (route.view !== 'detail' || !route.invoiceId) return null;
    return salesInvoices.find((inv) => inv.id === route.invoiceId) || null;
  }, [route.view, route.invoiceId, salesInvoices]);

  const filteredModalSos = useMemo(() => {
    const q = soSearch.trim().toLowerCase();
    return eligibleSalesOrders.filter((so) => {
      const matchLine = soLineFilter === 'all' || so.businessLineKey === soLineFilter;
      const matchedCust = customerByEmail.get(so.customerEmail.toLowerCase());
      const cCode = so.customerCode || matchedCust?.userCode || '';
      const matchSearch =
        !q ||
        so.soNumber.toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q) ||
        cCode.toLowerCase().includes(q) ||
        so.customerEmail.toLowerCase().includes(q) ||
        so.businessLineName.toLowerCase().includes(q) ||
        so.items.some((it) => it.productName.toLowerCase().includes(q));
      return matchLine && matchSearch;
    });
  }, [eligibleSalesOrders, soSearch, soLineFilter, customerByEmail]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return salesInvoices.filter((inv) => {
      const matchLine = lineFilter === 'all' || inv.businessLineKey === lineFilter;
      const matchFrom = !dateFrom || inv.invoiceDate >= dateFrom;
      const matchTo = !dateTo || inv.invoiceDate <= dateTo;
      const matchedCustomer = customerByEmail.get(inv.customerEmail.toLowerCase());
      const roleLabel = matchedCustomer ? USER_ROLE_LABELS[matchedCustomer.role] : '';
      const matchSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.soNumber.toLowerCase().includes(q) ||
        (inv.customerCode || '').toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerEmail.toLowerCase().includes(q) ||
        (inv.clientName || '').toLowerCase().includes(q) ||
        (inv.wpPostId || '').toLowerCase().includes(q) ||
        roleLabel.toLowerCase().includes(q) ||
        (inv.partnerCode || '').toLowerCase().includes(q) ||
        inv.items.some((it) => it.productName.toLowerCase().includes(q));
      return matchLine && matchFrom && matchTo && matchSearch;
    }).sort((a, b) =>
      compareNewestFirst(
        a.invoiceDate,
        b.invoiceDate,
        a.createdAt,
        b.createdAt,
        a.invoiceNumber,
        b.invoiceNumber,
      ),
    );
  }, [salesInvoices, lineFilter, dateFrom, dateTo, searchQuery, customerByEmail]);

  const displayedInvoices = useMemo(
    () => filteredInvoices.slice(0, pageSize),
    [filteredInvoices, pageSize],
  );

  const totalFilteredValue = useMemo(
    () =>
      filteredInvoices
        .filter((inv) => inv.paymentStatus !== 'void')
        .reduce((s, inv) => s + inv.totalAmount, 0),
    [filteredInvoices],
  );

  function handleBackToList() {
    setFormError('');
    setSoPickerOpen(false);
    onNavigateRoute({ view: 'list' });
  }

  function handleOpenCreatePage() {
    setFeedback(null);
    setFormError('');
    onNavigateRoute({ view: 'create' });
  }

  function handleOpenDetailPage(inv: SalesInvoice) {
    setFeedback(null);
    onNavigateRoute({ view: 'detail', invoiceId: inv.id });
  }

  function handlePickSo(so: SalesOrder) {
    setSelectedSoId(so.id);
    setNotes(so.notes || '');
    setSoPickerOpen(false);
    setFormError('');
  }

  async function handleSubmitCreate(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!selectedSo) {
      setFormError('Pilih data Penjualan (SO) berstatus Confirmed terlebih dahulu.');
      return;
    }

    const ok = await confirm({
      title: 'Konfirmasi Simpan Faktur & Invoice',
      message: `Terbitkan dan simpan Faktur & Invoice baru dari ${selectedSo.soNumber} atas nama ${selectedSo.customerName}?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await apiFetch<{
        salesInvoice: SalesInvoice;
        salesOrder: SalesOrder;
        order: OrderRecord;
      }>('/api/sales-invoices', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          soId: selectedSo.id,
          invoiceDate: canEditTransactionDate ? invoiceDate : new Date().toISOString().slice(0, 10),
          dueDate,
          notes,
          sendWhatsapp,
        }),
      });
      const savedMsg = `Faktur & Invoice ${res.salesInvoice.invoiceNumber} berhasil dibuat dari ${res.salesInvoice.soNumber}.`;
      await onRefresh();
      setFeedback({
        type: 'success',
        text: savedMsg,
      });
      onNavigateRoute({ view: 'list' });
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal membuat Faktur & Invoice.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteInvoice(inv: SalesInvoice) {
    const ok = await confirm({
      title: 'Konfirmasi Hapus Faktur & Invoice',
      message: `Hapus Faktur ${inv.invoiceNumber}? Sales Order ${inv.soNumber} akan kembali ke status Confirmed.`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Tidak',
      variant: 'delete',
    });
    if (!ok) return;
    setBusyId(inv.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/sales-invoices/${encodeURIComponent(inv.id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      const deletedMsg = `Faktur ${inv.invoiceNumber} dihapus dan Sales Order ${inv.soNumber} kembali ke status Confirmed.`;
      await onRefresh();
      setFeedback({
        type: 'success',
        text: deletedMsg,
      });
      if (route.view === 'detail') {
        onNavigateRoute({ view: 'list' });
      }
      await showAlert({
        title: 'Berhasil Dihapus',
        message: deletedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus Faktur & Invoice.',
      });
    } finally {
      setBusyId(null);
    }
  }

  // ── Dedicated Page: Tambah Invoice (Ambil Data dari Penjualan SO) ──────────
  if (route.view === 'create' && !isReadOnlyClient) {
    const matchedCustomer = selectedSo
      ? customerByEmail.get(selectedSo.customerEmail.toLowerCase())
      : undefined;
    const customerAddressText = formatUserAddressShort(matchedCustomer?.address);
    const customerRoleLabel = matchedCustomer ? USER_ROLE_LABELS[matchedCustomer.role] : '-';
    const totalQty = selectedSo ? selectedSo.items.reduce((s, it) => s + it.qty, 0) : 0;
    const previewYm = invoiceDate
      ? `${invoiceDate.slice(0, 4)}${invoiceDate.slice(5, 7)}`
      : `${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    return (
      <div className="space-y-5">
        <form onSubmit={handleSubmitCreate} className="space-y-5">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          {/* Card 1: Sumber Penjualan (SO) & Metadata Faktur */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Ambil Data dari Penjualan (SO) &amp; Informasi Faktur
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Sumber Sales Order (Status Confirmed)
                </label>
                <div className="relative mt-1.5 flex items-center">
                  <input
                    type="text"
                    readOnly
                    value={
                      selectedSo
                        ? `${selectedSo.soNumber} — ${selectedSo.customerName} (${formatRupiah(selectedSo.totalAmount)})`
                        : ''
                    }
                    onClick={() => {
                      setSoSearch('');
                      setSoLineFilter('all');
                      setSoPickerOpen(true);
                    }}
                    placeholder="Klik ikon cari untuk ambil data dari Penjualan (SO)..."
                    className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-2 pr-10 pl-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSoSearch('');
                      setSoLineFilter('all');
                      setSoPickerOpen(true);
                    }}
                    title="Ambil data dari Penjualan (SO)"
                    aria-label="Ambil data dari Penjualan (SO)"
                    className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {eligibleSalesOrders.length > 0
                    ? `${eligibleSalesOrders.length} Penjualan (SO) berstatus Confirmed siap dibuatkan invoice.`
                    : 'Belum ada Penjualan (SO) berstatus Confirmed yang menunggu invoice.'}
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  No. Faktur / Invoice
                </label>
                <input
                  type="text"
                  readOnly
                  value={`Otomatis (IN${previewYm}...)`}
                  className="font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tanggal Faktur
                </label>
                <input
                  type="date"
                  required
                  value={invoiceDate}
                  disabled={!canEditTransactionDate}
                  readOnly={!canEditTransactionDate}
                  onChange={(e) => {
                    if (!canEditTransactionDate) return;
                    const nextDate = e.target.value;
                    setInvoiceDate(nextDate);
                    if (nextDate && (!dueDate || dueDate < nextDate)) {
                      setDueDate(addDaysToIsoDate(nextDate, 7));
                    }
                  }}
                  className={`font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] px-3 py-2 text-xs focus:outline-none dark:border-slate-700 ${
                    canEditTransactionDate
                      ? 'bg-white focus:border-[#1677FF] dark:bg-slate-800'
                      : 'cursor-not-allowed bg-[#F5F6F8] font-medium text-slate-600 dark:bg-slate-800/70 dark:text-slate-300'
                  }`}
                />
                {!canEditTransactionDate && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    Otomatis hari ini (terkunci selain Super Admin).
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Jatuh Tempo
                </label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  min={invoiceDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </section>

          {/* Card 2: Data Pelanggan & Referensi SO (Auto-filled) */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Informasi Pelanggan &amp; Referensi Penjualan
            </h2>

            {!selectedSo ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Silakan pilih Sales Order (SO) terlebih dahulu untuk memuat data pelanggan dan item penjualan secara otomatis.
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-slate-400">Kode Pelanggan &amp; Role</div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="font-mono-tabular font-bold text-[#1677FF]">
                      {selectedSo.customerCode || matchedCustomer?.userCode || '-'}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      {customerRoleLabel}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Nama Pelanggan</div>
                  <div className="mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {selectedSo.customerName}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Referensi SO &amp; Tanggal SO</div>
                  <div className="font-mono-tabular mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {selectedSo.soNumber} · {formatDateShort(selectedSo.soDate)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Email</div>
                  <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                    {selectedSo.customerEmail}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">WhatsApp</div>
                  <div className="font-mono-tabular mt-0.5 text-slate-600 dark:text-slate-300">
                    +{selectedSo.customerPhone}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Lini Bisnis &amp; Partner</div>
                  <div className="mt-0.5 text-slate-700 dark:text-slate-200">
                    {selectedSo.businessLineName} ·{' '}
                    {selectedSo.partnerCode
                      ? `${selectedSo.partnerCode}${selectedSo.partnerName ? ` — ${selectedSo.partnerName}` : ''}`
                      : 'Penjualan Reguler'}
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <div className="text-[11px] text-slate-400">Alamat Pelanggan</div>
                  <div className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-300">
                    {customerAddressText}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Card 3: Rincian Item Faktur */}
          <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                Rincian Item Faktur &amp; Invoice
              </h2>
              {selectedSo && (
                <span className="font-mono-tabular text-xs text-slate-500">
                  {selectedSo.items.length} baris · {totalQty} unit
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-semibold">No</th>
                    <th className="px-4 py-3 font-semibold">Produk / Layanan</th>
                    <th className="px-4 py-3 font-semibold">Market Bisnis</th>
                    <th className="px-4 py-3 text-center font-semibold">QTY</th>
                    <th className="px-4 py-3 text-right font-semibold">Harga Satuan</th>
                    <th className="px-5 py-3 text-right font-semibold">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {!selectedSo ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-400">
                        Belum ada item dimuat. Pilih Sales Order di atas untuk mengambil rincian item penjualan.
                      </td>
                    </tr>
                  ) : (
                    selectedSo.items.map((item, idx) => (
                      <tr
                        key={`${item.productId}-${idx}`}
                        className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                      >
                        <td className="font-mono-tabular px-5 py-3.5 text-slate-400">{idx + 1}</td>
                        <td className="px-4 py-3.5 font-medium text-[#1D2129] dark:text-white">
                          {item.productName}
                        </td>
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {item.businessLineName}
                        </td>
                        <td className="font-mono-tabular px-4 py-3.5 text-center font-semibold text-[#1D2129] dark:text-white">
                          {item.qty}
                        </td>
                        <td className="font-mono-tabular px-4 py-3.5 text-right text-slate-600 dark:text-slate-300">
                          {formatRupiah(item.unitPrice)}
                        </td>
                        <td className="font-mono-tabular px-5 py-3.5 text-right font-semibold text-[#1D2129] dark:text-white">
                          {formatRupiah(item.subtotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Bottom Split Row: Notes on Left, Summary on Right */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-3 rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <label className="block text-sm font-semibold text-[#1D2129] dark:text-white">
                Catatan Faktur &amp; Termin Pembayaran
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Pembayaran transfer BCA a.n. Media Creative Digital paling lambat 7 hari..."
                className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={sendWhatsapp}
                  onChange={(e) => setSendWhatsapp(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
                <span>Kirim notifikasi tagihan invoice ke WhatsApp pelanggan (Fonnte)</span>
              </label>
            </section>

            <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
                Ringkasan Faktur &amp; Invoice
              </h2>
              <div className="mt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Format Nomor Invoice</span>
                  <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                    Otomatis (IN{previewYm}...)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Referensi Penjualan (SO)</span>
                  <span className="font-mono-tabular font-medium">
                    {selectedSo ? selectedSo.soNumber : '-'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Subtotal Item</span>
                  <span className="font-mono-tabular font-medium">
                    {formatRupiah(selectedSo?.subtotalAmount ?? 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Diskon (Rp)</span>
                  <span className="font-mono-tabular font-medium text-[#1677FF]">
                    {selectedSo && selectedSo.discountAmount > 0
                      ? `-${formatRupiah(selectedSo.discountAmount)}`
                      : formatRupiah(0)}
                  </span>
                </div>
                <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      Total Tagihan Invoice
                    </span>
                    <span className="font-mono-tabular text-lg font-bold text-[#1677FF]">
                      {formatRupiah(selectedSo?.totalAmount ?? 0)}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Bottom Action Bar */}
          <section className="flex flex-wrap items-center justify-end gap-2.5 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={handleBackToList}
              className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !selectedSo}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>{saving ? 'Menerbitkan...' : 'Simpan & Terbitkan Invoice'}</span>
            </button>
          </section>
        </form>

        {/* Sales Order Picker Modal (Confirmed SOs ready for invoicing) */}
        {soPickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Ambil Data dari Penjualan SO"
            onClick={() => setSoPickerOpen(false)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    Ambil Data dari Penjualan (SO)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Hanya menampilkan Sales Order berstatus Confirmed yang belum diterbitkan invoice
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSoPickerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="Tutup popup pemilihan SO"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E6E8EC] bg-[#FAFAFB] px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    value={soSearch}
                    onChange={(e) => setSoSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setSoPickerOpen(false);
                      else if (e.key === 'Enter') e.preventDefault();
                    }}
                    placeholder="Cari no. SO (SO2026120001), kode pelanggan, nama pelanggan, atau produk..."
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pr-3 pl-8 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <select
                  value={soLineFilter}
                  onChange={(e) => setSoLineFilter(e.target.value as 'all' | BusinessLineKey)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">Semua Market Bisnis</option>
                  {businessLines.map((bl) => (
                    <option key={bl.key} value={bl.key}>
                      {bl.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 overflow-y-auto">
                {filteredModalSos.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Tidak ada Penjualan (SO) berstatus Confirmed yang belum memiliki invoice.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">No SO</th>
                        <th className="px-4 py-2.5 font-medium">Tanggal</th>
                        <th className="px-4 py-2.5 font-medium">Pelanggan</th>
                        <th className="px-4 py-2.5 font-medium">Market &amp; Item</th>
                        <th className="px-4 py-2.5 text-right font-medium">Total Nilai</th>
                        <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                      {filteredModalSos.map((so) => {
                        const matched = customerByEmail.get(so.customerEmail.toLowerCase());
                        const cCode = so.customerCode || matched?.userCode || '-';
                        return (
                          <tr
                            key={so.id}
                            onClick={() => handlePickSo(so)}
                            className="cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50"
                          >
                            <td className="font-mono-tabular px-4 py-3 font-bold text-[#1677FF] whitespace-nowrap">
                              {so.soNumber}
                            </td>
                            <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-500">
                              {formatDateShort(so.soDate)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#1D2129] dark:text-white">
                                <span className="font-mono-tabular mr-1.5 text-[11px] font-semibold text-[#1677FF]">
                                  {cCode}
                                </span>
                                {so.customerName}
                              </div>
                              <div className="text-[11px] text-slate-400">{so.customerEmail}</div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="text-slate-700 dark:text-slate-200">
                                {so.businessLineName}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {so.items.length} baris ·{' '}
                                {so.items.reduce((s, it) => s + it.qty, 0)} unit
                              </div>
                            </td>
                            <td className="font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap text-[#1D2129] dark:text-white">
                              {formatRupiah(so.totalAmount)}
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePickSo(so);
                                }}
                                className="rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                              >
                                Pilih SO
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Dedicated Page: Detail Faktur & Invoice ────────────────────────────────
  if (route.view === 'detail' && detailInvoice) {
    const matchedCust = customerByEmail.get(detailInvoice.customerEmail.toLowerCase());
    const customerCode = detailInvoice.customerCode || matchedCust?.userCode || '-';
    const customerRole = matchedCust ? USER_ROLE_LABELS[matchedCust.role] : '-';
    const customerAddress =
      detailInvoice.customerAddress || formatUserAddressShort(matchedCust?.address);
    const detailTotalQty = detailInvoice.items.reduce((sum, it) => sum + it.qty, 0);

    return (
      <div className="space-y-5">
        {/* Top Document Header (Info Only) */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Nomor Faktur &amp; Invoice
              </div>
              <div className="font-mono-tabular mt-0.5 text-base font-bold text-[#1D2129] dark:text-white">
                {detailInvoice.invoiceNumber}
              </div>
            </div>
            <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Tanggal Faktur
              </div>
              <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {formatDateShort(detailInvoice.invoiceDate)}
              </div>
            </div>
            <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Jatuh Tempo
              </div>
              <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {formatDateShort(detailInvoice.dueDate)}
              </div>
            </div>
            {detailInvoice.paymentStatus === 'void' && (
              <>
                <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
                <div>
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    Status Tagihan
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-[#FF4D4F]">
                    Dibatalkan (Void)
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        {detailInvoice.paymentStatus === 'void' && (
          <section className="rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            <div className="font-semibold">
              Faktur Ini Telah Dibatalkan (Void) dan Tidak Dihitung sebagai Tagihan Aktif
            </div>
            <div className="mt-1 space-y-1 text-[11px]">
              {detailInvoice.canceledAt && (
                <div>
                  Dibatalkan pada: {formatDateShort(detailInvoice.canceledAt.slice(0, 10))}
                  {detailInvoice.canceledBy ? ` oleh ${detailInvoice.canceledBy}` : ''}
                </div>
              )}
              {detailInvoice.cancelReason && (
                <div>Alasan Pembatalan: {detailInvoice.cancelReason}</div>
              )}
              {detailInvoice.restockedItems && detailInvoice.restockedItems.length > 0 && (
                <div>
                  Pengembalian Stok SKU:{' '}
                  {detailInvoice.restockedItems
                    .map(
                      (r) => `${r.sku ? `[${r.sku}] ` : ''}${r.productName} (+${r.qty} unit)`,
                    )
                    .join(', ')}
                </div>
              )}
            </div>
          </section>
        )}

        {feedback && (
          <div
            className={`no-print flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="rounded p-0.5 hover:bg-black/5"
              aria-label="Tutup notifikasi"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Customer & Source SO Reference Cards */}
        <div className="grid grid-cols-1 gap-5 text-xs lg:grid-cols-12">
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Ditagihkan Kepada
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <div>
                <div className="text-[11px] text-slate-400">Kode Pelanggan &amp; Role</div>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="font-mono-tabular font-bold text-[#1677FF]">{customerCode}</span>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {customerRole}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Nama Pelanggan</div>
                <div className="mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                  {detailInvoice.customerName}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Email</div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                  {detailInvoice.customerEmail}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">WhatsApp</div>
                <div className="font-mono-tabular mt-0.5 text-slate-600 dark:text-slate-300">
                  +{detailInvoice.customerPhone}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] text-slate-400">Alamat</div>
                <div className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  {customerAddress}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Referensi Penjualan (SO) &amp; Channel
            </h3>
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Nomor Sales Order</span>
                {onOpenSalesOrderDetail ? (
                  <button
                    type="button"
                    onClick={() => onOpenSalesOrderDetail(detailInvoice.soId)}
                    className="font-mono-tabular font-semibold text-[#1677FF] hover:underline"
                  >
                    {detailInvoice.soNumber}
                  </button>
                ) : (
                  <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                    {detailInvoice.soNumber}
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Tanggal SO</span>
                <span className="font-mono-tabular font-medium text-slate-700 dark:text-slate-200">
                  {formatDateShort(detailInvoice.soDate)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Lini Bisnis Utama</span>
                <span className="font-medium text-[#1D2129] dark:text-white">
                  {detailInvoice.businessLineName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Partner / Channel</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {detailInvoice.partnerCode
                    ? `${detailInvoice.partnerCode}${detailInvoice.partnerName ? ` — ${detailInvoice.partnerName}` : ''}`
                    : 'Penjualan Reguler'}
                </span>
              </div>
              {detailInvoice.resellerName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Reseller Penginput</span>
                  <span className="font-medium text-[#1677FF] dark:text-blue-400">
                    {detailInvoice.resellerName}
                    {detailInvoice.resellerCode ? ` (${detailInvoice.resellerCode})` : ''}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Source</span>
                <span className="inline-flex items-center gap-1.5 text-right font-medium text-slate-700 dark:text-slate-200">
                  <span
                    className={
                      detailInvoice.source === 'wordpress'
                        ? 'text-[#1677FF] dark:text-blue-400'
                        : detailInvoice.source === 'checkout'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : undefined
                    }
                  >
                    {detailInvoice.source === 'wordpress'
                      ? 'Auto Sync'
                      : detailInvoice.source === 'checkout'
                        ? 'Checkout'
                        : 'Manual'}
                  </span>
                  {detailInvoice.wpPostId && (
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      · Post #{detailInvoice.wpPostId}
                    </span>
                  )}
                  {detailInvoice.wpPostUrl && /^https?:\/\//i.test(detailInvoice.wpPostUrl) && (
                    <a
                      href={detailInvoice.wpPostUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center text-[#1677FF] hover:underline"
                      title="Buka postingan WordPress"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </span>
              </div>
              {detailInvoice.clientName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Nama Mempelai</span>
                  <span className="text-right font-semibold text-[#1D2129] dark:text-white">
                    {detailInvoice.clientName}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Diterbitkan Oleh</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {detailInvoice.createdBy}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Full-Width Item Details Table */}
        <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
              Rincian Item Faktur &amp; Invoice
            </h3>
            <span className="font-mono-tabular text-xs text-slate-500">
              {detailInvoice.items.length} baris · {detailTotalQty} unit
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">No</th>
                  <th className="px-4 py-3 font-semibold">Produk / Layanan</th>
                  <th className="px-4 py-3 font-semibold">Market Bisnis</th>
                  <th className="px-4 py-3 text-center font-semibold">QTY</th>
                  <th className="px-4 py-3 text-right font-semibold">Harga Satuan</th>
                  <th className="px-5 py-3 text-right font-semibold">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {detailInvoice.items.map((item, idx) => (
                  <tr
                    key={`${item.productId}-${idx}`}
                    className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                  >
                    <td className="font-mono-tabular px-5 py-3.5 text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-3.5 font-medium text-[#1D2129] dark:text-white">
                      <div>{item.productName}</div>
                      {detailInvoice.clientName && (
                        <div className="mt-0.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          Mempelai: {detailInvoice.clientName}
                          {detailInvoice.wpPostId ? ` · WP #${detailInvoice.wpPostId}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                      {item.businessLineName}
                    </td>
                    <td className="font-mono-tabular px-4 py-3.5 text-center font-semibold text-[#1D2129] dark:text-white">
                      {item.qty}
                    </td>
                    <td className="font-mono-tabular px-4 py-3.5 text-right text-slate-600 dark:text-slate-300">
                      {formatRupiah(item.unitPrice)}
                    </td>
                    <td className="font-mono-tabular px-5 py-3.5 text-right font-semibold text-[#1D2129] dark:text-white">
                      {formatRupiah(item.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Bottom Split Row: Notes on Left, Financial Summary on Right */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Catatan &amp; Instruksi Pembayaran
            </h3>
            <p className="mt-3 leading-relaxed text-slate-600 dark:text-slate-300">
              {detailInvoice.notes
                ? detailInvoice.notes
                : 'Tidak ada catatan khusus untuk faktur ini.'}
            </p>
            {(() => {
              const activeChannels = cashBankAccounts.filter(
                (acc) => acc.isActive && (acc.showInDashboard || acc.showInCatalog),
              );
              const qrisChannels = activeChannels.filter(
                (acc) => acc.accountType === 'qris' && isSafeMediaUrl(acc.qrisImageUrl),
              );
              if (activeChannels.length === 0) return null;

              return (
                <div className="mt-4 space-y-3 border-t border-dashed border-[#E6E8EC] pt-3 dark:border-slate-800">
                  <div>
                    <div className="font-semibold text-[#1D2129] dark:text-white">
                      Kanal Pembayaran Tersedia
                    </div>
                    <ul className="mt-2 space-y-2 text-slate-600 dark:text-slate-300">
                      {activeChannels.map((acc) => (
                        <li key={acc.id} className="flex items-center gap-2.5">
                          <BankLogoBadge
                            bankLogoSlug={acc.bankLogoSlug}
                            bankName={acc.bankName}
                            accountType={acc.accountType}
                            size="sm"
                          />
                          <span>
                            <span className="font-medium text-[#1D2129] dark:text-white">
                              {acc.name}
                            </span>{' '}
                            — {acc.bankName}
                            {acc.accountNumber && acc.accountNumber !== '-' ? (
                              <span className="font-mono-tabular"> · {acc.accountNumber}</span>
                            ) : null}{' '}
                            a.n. {acc.accountHolder}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {qrisChannels.length > 0 && (
                    <div className="flex flex-wrap gap-3">
                      {qrisChannels.map((qris) => (
                        <div
                          key={qris.id}
                          className="flex flex-col items-center rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3 dark:border-slate-700 dark:bg-slate-800/50"
                        >
                          <div className="mb-1.5 text-[11px] font-semibold text-[#1D2129] dark:text-white">
                            Scan {qris.name}
                          </div>
                          <img
                            src={resolveMediaUrl(qris.qrisImageUrl)}
                            alt={`QRIS ${qris.name}`}
                            referrerPolicy="no-referrer"
                            className="h-40 w-40 rounded-md border border-[#E6E8EC] bg-white object-contain p-1.5 dark:border-slate-700"
                          />
                          <div className="mt-1.5 text-[10px] text-slate-500">
                            a.n. {qris.accountHolder}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Ringkasan Tagihan Faktur
            </h3>
            <div className="mt-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Jumlah Item / Unit</span>
                <span className="font-mono-tabular font-medium">
                  {detailInvoice.items.length} baris · {detailTotalQty} unit
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Subtotal Item</span>
                <span className="font-mono-tabular font-medium">
                  {formatRupiah(detailInvoice.subtotalAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Diskon (Rp)</span>
                <span className="font-mono-tabular font-medium text-[#1677FF]">
                  {detailInvoice.discountAmount > 0
                    ? `-${formatRupiah(detailInvoice.discountAmount)}`
                    : formatRupiah(0)}
                </span>
              </div>
              <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    Total Tagihan
                  </span>
                  <span className="font-mono-tabular text-lg font-bold text-[#1677FF]">
                    {formatRupiah(detailInvoice.totalAmount)}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Bottom Action Bar */}
        <section className="no-print flex flex-wrap items-center justify-end gap-2.5 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={handleBackToList}
            className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Cetak Faktur</span>
          </button>
          {!isReadOnlyClient && detailInvoice.paymentStatus === 'unpaid' && (
            <button
              type="button"
              disabled={busyId === detailInvoice.id}
              onClick={() => handleDeleteInvoice(detailInvoice)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60 dark:border-red-900/60 dark:bg-slate-900 dark:hover:bg-red-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus Faktur</span>
            </button>
          )}
        </section>
      </div>
    );
  }

  // ── Dedicated Page: List Faktur & Invoice ──────────────────────────────────
  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari no. invoice (IN2026120001), no. SO, kode pelanggan, nama, atau role..."
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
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
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {!isReadOnlyClient ? (
          <button
            type="button"
            onClick={handleOpenCreatePage}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Invoice</span>
          </button>
        ) : (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Menampilkan seluruh faktur resmi yang diterbitkan untuk akun Anda (hanya baca &amp; cetak).
          </div>
        )}

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedInvoices.length} dari {filteredInvoices.length} faktur
          {!isReadOnlyClient && (
            <> · {eligibleSalesOrders.length} SO siap dibuatkan invoice</>
          )}{' '}
          · Total{' '}
          <span className="font-semibold text-[#1D2129] dark:text-white">
            {formatRupiah(totalFilteredValue)}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 hover:bg-black/5"
            aria-label="Tutup notifikasi"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Faktur & Invoice Table */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedInvoices.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isReadOnlyClient ? (
              'Belum ada Faktur & Invoice yang diterbitkan untuk akun Anda.'
            ) : (
              <>
                Belum ada Faktur &amp; Invoice. Klik{' '}
                <button
                  type="button"
                  onClick={handleOpenCreatePage}
                  className="font-semibold text-[#1677FF] hover:underline"
                >
                  Tambah Invoice
                </button>{' '}
                untuk mengambil data dari Penjualan (SO) berstatus Confirmed.
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">No Invoice</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">No Sales Order</th>
                  <th className="px-4 py-3 font-medium">Pelanggan</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 text-right font-medium">Total Tagihan</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedInvoices.map((inv) => {
                  const matchedCustomer = customerByEmail.get(inv.customerEmail.toLowerCase());
                  const resolvedRoleLabel = matchedCustomer
                    ? USER_ROLE_LABELS[matchedCustomer.role]
                    : '-';
                  return (
                    <tr key={inv.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenDetailPage(inv)}
                          className={`font-mono-tabular font-bold hover:underline ${
                            inv.paymentStatus === 'void'
                              ? 'text-slate-400 line-through'
                              : 'text-[#1677FF]'
                          }`}
                        >
                          {inv.invoiceNumber}
                        </button>
                        {inv.paymentStatus === 'void' && (
                          <div className="text-[10px] font-semibold text-[#FF4D4F]">
                            Dibatalkan (Void)
                          </div>
                        )}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {formatDateShort(inv.invoiceDate)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-200">
                        {onOpenSalesOrderDetail ? (
                          <button
                            type="button"
                            onClick={() => onOpenSalesOrderDetail(inv.soId)}
                            className="font-medium hover:text-[#1677FF] hover:underline"
                          >
                            {inv.soNumber}
                          </button>
                        ) : (
                          inv.soNumber
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">
                          {inv.customerName}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {inv.customerCode || matchedCustomer?.userCode || '-'} · +
                          {inv.customerPhone}
                        </div>
                        {inv.clientName && (
                          <div className="mt-0.5 text-[11px] font-medium text-[#1677FF] dark:text-blue-400">
                            Mempelai: {inv.clientName}
                            {inv.wpPostId ? ` · WP #${inv.wpPostId}` : ''}
                          </div>
                        )}
                        {inv.resellerName && (
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Reseller: {inv.resellerName}
                            {inv.resellerCode ? ` (${inv.resellerCode})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {resolvedRoleLabel}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap text-[#1D2129] dark:text-white">
                        {formatRupiah(inv.totalAmount)}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenDetailPage(inv)}
                            title="Lihat detail faktur"
                            aria-label="Lihat detail faktur"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {!isReadOnlyClient && inv.paymentStatus === 'unpaid' && (
                            <button
                              type="button"
                              disabled={busyId === inv.id}
                              onClick={() => void handleDeleteInvoice(inv)}
                              title="Hapus faktur"
                              aria-label="Hapus faktur"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-60 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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
    </div>
  );
}
