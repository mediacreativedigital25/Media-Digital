import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, Copy, ExternalLink, Plus, Printer, Upload, X } from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import type {
  BusinessLineKey,
  CommissionRecord,
  CommissionStatus,
  OrderRecord,
  OrderStatus,
  Product,
  PublicUser,
} from '../types/domain.ts';
import { PageFilterBar } from './PageFilterBar.tsx';

interface OrdersAndCommissionsProps {
  mode: 'orders' | 'commissions';
  authToken: string;
  currentUser: PublicUser;
  orders: OrderRecord[];
  commissions: CommissionRecord[];
  products: Product[];
  onRefresh: () => Promise<void>;
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  menunggu_bayar: 'Menunggu Bayar',
  verifikasi_bayar: 'Verifikasi Bayar',
  diproses: 'Sedang Diproses',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
};

const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  menunggu_bayar: 'text-[#FAAD14]',
  verifikasi_bayar: 'text-[#1677FF]',
  diproses: 'text-[#1677FF]',
  selesai: 'text-[#52C41A]',
  dibatalkan: 'text-[#FF4D4F]',
};

export function OrdersAndCommissions({
  mode,
  authToken,
  currentUser,
  orders,
  commissions,
  products,
  onRefresh,
}: OrdersAndCommissionsProps) {
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);

  // Commissions filters
  const [commStatusFilter, setCommStatusFilter] = useState<'all' | CommissionStatus>('all');
  const [commSearch, setCommSearch] = useState('');
  const [commDateFrom, setCommDateFrom] = useState('');
  const [commDateTo, setCommDateTo] = useState('');
  const [commPageSize, setCommPageSize] = useState(10);

  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [proofUploadError, setProofUploadError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Quick Partner / Admin Create Order Modal
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [newProductId, setNewProductId] = useState(products[0]?.id || '');
  const [newClientName, setNewClientName] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newQty, setNewQty] = useState(1);
  const [newNotes, setNewNotes] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const isStaff = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const orderDay = o.createdAt.slice(0, 10);
      const matchLine = lineFilter === 'all' || o.businessLineKey === lineFilter;
      const matchStatus = statusFilter === 'all' || o.orderStatus === statusFilter;
      const matchFrom = !dateFrom || orderDay >= dateFrom;
      const matchTo = !dateTo || orderDay <= dateTo;
      const matchSearch =
        !q ||
        o.invoiceNumber.toLowerCase().includes(q) ||
        o.clientName.toLowerCase().includes(q) ||
        o.productName.toLowerCase().includes(q) ||
        (o.partnerCode || '').toLowerCase().includes(q);
      return matchLine && matchStatus && matchFrom && matchTo && matchSearch;
    }).sort((a, b) =>
      compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.invoiceNumber, b.invoiceNumber),
    );
  }, [orders, lineFilter, statusFilter, dateFrom, dateTo, searchQuery]);

  const displayedOrders = useMemo(
    () => filteredOrders.slice(0, pageSize),
    [filteredOrders, pageSize],
  );

  const filteredCommissions = useMemo(() => {
    const q = commSearch.trim().toLowerCase();
    return commissions.filter((c) => {
      const day = c.createdAt.slice(0, 10);
      const matchStatus = commStatusFilter === 'all' || c.status === commStatusFilter;
      const matchFrom = !commDateFrom || day >= commDateFrom;
      const matchTo = !commDateTo || day <= commDateTo;
      const matchSearch =
        !q ||
        c.invoiceNumber.toLowerCase().includes(q) ||
        c.partnerName.toLowerCase().includes(q) ||
        c.partnerCode.toLowerCase().includes(q) ||
        c.productName.toLowerCase().includes(q);
      return matchStatus && matchFrom && matchTo && matchSearch;
    }).sort((a, b) =>
      compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.invoiceNumber, b.invoiceNumber),
    );
  }, [commissions, commStatusFilter, commDateFrom, commDateTo, commSearch]);

  const displayedCommissions = useMemo(
    () => filteredCommissions.slice(0, commPageSize),
    [filteredCommissions, commPageSize],
  );

  async function handleVerifyPayment(orderId: string) {
    setActionBusy(orderId);
    try {
      const res = await apiFetch<{ order: OrderRecord }>(
        `/api/orders/${encodeURIComponent(orderId)}/verify-payment`,
        { method: 'PATCH', token: authToken },
      );
      if (selectedOrder?.id === orderId) setSelectedOrder(res.order);
      await onRefresh();
    } finally {
      setActionBusy(null);
    }
  }

  async function handleChangeStatus(orderId: string, orderStatus: OrderStatus) {
    setActionBusy(orderId);
    try {
      const res = await apiFetch<{ order: OrderRecord }>(
        `/api/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({ orderStatus }),
        },
      );
      if (selectedOrder?.id === orderId) setSelectedOrder(res.order);
      await onRefresh();
    } finally {
      setActionBusy(null);
    }
  }

  async function handleUploadOrderProof(orderId: string, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofUploadError('');
    if (file.size > 10 * 1024 * 1024) {
      setProofUploadError('Ukuran file bukti transfer maksimal 10 MB.');
      e.target.value = '';
      return;
    }
    setActionBusy(orderId);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch<{ order: OrderRecord }>(
        `/api/public/orders/${encodeURIComponent(orderId)}/payment-proof`,
        { method: 'POST', token: authToken, body: formData },
      );
      if (selectedOrder?.id === orderId) setSelectedOrder(res.order);
      await onRefresh();
    } catch (err) {
      setProofUploadError(err instanceof Error ? err.message : 'Gagal mengunggah bukti transfer.');
    } finally {
      setActionBusy(null);
      e.target.value = '';
    }
  }

  async function handleCreatePortalOrder(e: FormEvent) {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      await apiFetch('/api/public/orders', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          productId: newProductId || products[0]?.id,
          clientName: newClientName,
          clientEmail: newClientEmail,
          clientPhone: newClientPhone,
          quantity: newQty,
          partnerCode: currentUser.partnerCode,
          notes: newNotes,
        }),
      });
      setCreateOrderOpen(false);
      setNewClientName('');
      setNewClientEmail('');
      setNewClientPhone('');
      setNewNotes('');
      await onRefresh();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Gagal membuat pesanan.');
    } finally {
      setCreating(false);
    }
  }

  async function handlePayCommission(id: string) {
    setActionBusy(id);
    try {
      await apiFetch(`/api/commissions/${encodeURIComponent(id)}/pay`, {
        method: 'PATCH',
        token: authToken,
      });
      await onRefresh();
    } finally {
      setActionBusy(null);
    }
  }

  if (mode === 'commissions') {
    const totalEarned = commissions.reduce((s, c) => s + c.commissionAmount, 0);
    const totalPaid = commissions
      .filter((c) => c.status === 'paid')
      .reduce((s, c) => s + c.commissionAmount, 0);
    const totalPending = totalEarned - totalPaid;

    return (
      <div className="space-y-4">
        <PageFilterBar
          searchQuery={commSearch}
          onSearchChange={setCommSearch}
          searchPlaceholder="Cari invoice, nama partner, kode reseller, atau produk..."
          dateFrom={commDateFrom}
          dateTo={commDateTo}
          onDateFromChange={setCommDateFrom}
          onDateToChange={setCommDateTo}
          pageSize={commPageSize}
          onPageSizeChange={setCommPageSize}
          filters={
            <select
              value={commStatusFilter}
              onChange={(e) => setCommStatusFilter(e.target.value as 'all' | CommissionStatus)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status Komisi</option>
              <option value="approved">Menunggu Pencairan</option>
              <option value="paid">Sudah Cair</option>
            </select>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          {(currentUser.role === 'partner' || currentUser.role === 'partner_group') &&
          currentUser.partnerCode ? (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(currentUser.partnerCode || '');
                setCopiedCode(true);
                setTimeout(() => setCopiedCode(false), 1800);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
            >
              <span className="text-slate-500">Kode Reseller:</span>
              <span className="font-mono-tabular font-semibold text-[#1677FF]">
                {currentUser.partnerCode}
              </span>
              {copiedCode ? (
                <Check className="h-3.5 w-3.5 text-[#52C41A]" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>
          ) : (
            <div />
          )}

          <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            Total: <span className="font-semibold text-[#1D2129] dark:text-white">{formatRupiah(totalEarned)}</span> · Siap cair:{' '}
            <span className="font-semibold text-[#FAAD14]">{formatRupiah(totalPending)}</span> · Cair:{' '}
            <span className="font-semibold text-[#52C41A]">{formatRupiah(totalPaid)}</span>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          {displayedCommissions.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada catatan komisi reseller yang cocok dengan filter saat ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Tanggal</th>
                    <th className="px-4 py-3 font-medium">Partner</th>
                    <th className="px-4 py-3 font-medium">Invoice &amp; Produk</th>
                    <th className="px-4 py-3 text-right font-medium">Nilai Order</th>
                    <th className="px-4 py-3 text-right font-medium">Komisi</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    {currentUser.role === 'super_admin' && (
                      <th className="px-5 py-3 text-right font-medium">Pencairan</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {displayedCommissions.map((c) => (
                    <tr key={c.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="font-mono-tabular px-5 py-3 whitespace-nowrap">
                        {formatDateShort(c.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">
                          {c.partnerName}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {c.partnerCode}
                        </div>
                        {c.resellerName && (
                          <div className="text-[11px] font-medium text-[#1677FF] dark:text-blue-400">
                            Reseller: {c.resellerName}
                            {c.resellerCode ? ` (${c.resellerCode})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono-tabular font-medium">{c.invoiceNumber}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.businessLineName} · {c.productName}
                        </div>
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right">
                        {formatRupiah(c.orderTotal)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right font-semibold text-[#1677FF]">
                        {formatRupiah(c.commissionAmount)} ({c.commissionPct}%)
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-medium ${
                            c.status === 'paid' ? 'text-[#52C41A]' : 'text-[#FAAD14]'
                          }`}
                        >
                          {c.status === 'paid' ? 'Sudah Cair' : 'Menunggu Pencairan'}
                        </span>
                      </td>
                      {currentUser.role === 'super_admin' && (
                        <td className="px-5 py-3 text-right">
                          {c.status !== 'paid' ? (
                            <button
                              type="button"
                              disabled={actionBusy === c.id}
                              onClick={() => handlePayCommission(c.id)}
                              className="rounded-lg bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60 whitespace-nowrap"
                            >
                              {actionBusy === c.id ? 'Memproses...' : 'Tandai Cair'}
                            </button>
                          ) : (
                            <span className="font-mono-tabular text-[11px] text-slate-400">
                              {c.paidAt ? formatDateShort(c.paidAt) : 'Lunas'}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari nomor invoice, nama klien, produk, atau kode partner..."
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <>
            <select
              value={lineFilter}
              onChange={(e) => setLineFilter(e.target.value as 'all' | BusinessLineKey)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Lini Bisnis</option>
              <option value="queinvite">Queinvite</option>
              <option value="guestly">Guestly</option>
              <option value="webapp">Web &amp; App Development</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status</option>
              <option value="menunggu_bayar">Menunggu Bayar</option>
              <option value="verifikasi_bayar">Verifikasi Bayar</option>
              <option value="diproses">Sedang Diproses</option>
              <option value="selesai">Selesai</option>
              <option value="dibatalkan">Dibatalkan</option>
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {isStaff || currentUser.role === 'partner' || currentUser.role === 'partner_group' ? (
          <button
            type="button"
            onClick={() => {
              setNewProductId(products[0]?.id || '');
              setCreateError('');
              setCreateOrderOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Buat Order Baru</span>
          </button>
        ) : (
          <div />
        )}

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedOrders.length} dari {filteredOrders.length} order
        </div>
      </div>

      {/* Orders Table */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedOrders.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Tidak ada pesanan yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Invoice</th>
                  <th className="px-4 py-3 font-medium">Lini &amp; Produk</th>
                  <th className="px-4 py-3 font-medium">Klien</th>
                  <th className="px-4 py-3 font-medium">Partner</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3">
                      <div className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                        {order.invoiceNumber}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        {formatDateShort(order.createdAt)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#1D2129] dark:text-white">
                        {order.productName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {order.businessLineName} · Qty {order.quantity}
                      </div>
                      {order.items && order.items.length > 1 && (
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {order.items.map((it) => `${it.productName} (x${it.qty})`).join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{order.clientName}</div>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        +{order.clientPhone}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {order.partnerCode ? (
                        <div>
                          <span className="font-mono-tabular font-bold">{order.partnerCode}</span>
                          {order.resellerName && (
                            <div className="text-[11px] font-medium text-[#1677FF] dark:text-blue-400">
                              Reseller: {order.resellerName}
                            </div>
                          )}
                        </div>
                      ) : (
                        'Reguler'
                      )}
                    </td>
                    <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                      {formatRupiah(order.totalAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <div className={`font-medium ${ORDER_STATUS_COLORS[order.orderStatus]}`}>
                        {ORDER_STATUS_LABELS[order.orderStatus]}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {order.paymentStatus === 'void' || order.orderStatus === 'dibatalkan'
                          ? 'Dibatalkan (Void)'
                          : order.paymentStatus === 'paid'
                            ? 'Bayar Lunas'
                            : order.paymentStatus === 'submitted'
                              ? 'Bukti Diunggah'
                              : 'Belum Bayar'}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        {isStaff &&
                          order.paymentStatus !== 'paid' &&
                          order.paymentStatus !== 'void' &&
                          order.orderStatus !== 'dibatalkan' && (
                          <button
                            type="button"
                            disabled={actionBusy === order.id}
                            onClick={() => handleVerifyPayment(order.id)}
                            className="rounded-md bg-[#52C41A] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                          >
                            {actionBusy === order.id ? '...' : 'Konfirmasi Lunas'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="rounded-md border border-[#E6E8EC] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F6F8] dark:border-slate-700 whitespace-nowrap"
                        >
                          Detail
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Detail & Invoice Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
              <div>
                <div className="text-xs font-medium text-[#1677FF]">
                  {selectedOrder.businessLineName} · Invoice Resmi
                </div>
                <h3 className="font-mono-tabular mt-1 text-lg font-bold">
                  {selectedOrder.invoiceNumber}
                </h3>
              </div>
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Cetak Invoice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="rounded p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-[#E6E8EC] p-3.5 dark:border-slate-800">
                <div className="text-slate-400">Informasi Pelanggan</div>
                <div className="mt-1 font-semibold">{selectedOrder.clientName}</div>
                <div className="text-slate-500">{selectedOrder.clientEmail}</div>
                <div className="font-mono-tabular text-slate-500">
                  +{selectedOrder.clientPhone}
                </div>
              </div>
              <div className="rounded-lg border border-[#E6E8EC] p-3.5 dark:border-slate-800">
                <div className="text-slate-400">Ringkasan Keuangan Order</div>
                <div className="font-mono-tabular mt-1 font-semibold text-[#1677FF]">
                  Tagihan: {formatRupiah(selectedOrder.totalAmount)}
                </div>
                {isStaff && (
                  <div className="font-mono-tabular mt-0.5 text-slate-500">
                    Estimasi HPP: {formatRupiah(selectedOrder.estimatedCost)}
                  </div>
                )}
                {selectedOrder.partnerCode && (
                  <div className="font-mono-tabular mt-0.5 text-slate-500">
                    Komisi ({selectedOrder.partnerCode}):{' '}
                    {formatRupiah(selectedOrder.commissionAmount)}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-[#E6E8EC] p-4 text-xs dark:border-slate-800">
              <div className="font-semibold">
                {selectedOrder.productName} (Qty {selectedOrder.quantity})
              </div>
              <p className="mt-1 text-slate-500">
                {selectedOrder.notes || 'Tidak ada catatan tambahan.'}
              </p>
              {selectedOrder.paymentProofUrl && isSafeMediaUrl(resolveMediaUrl(selectedOrder.paymentProofUrl)) && (
                <div className="mt-3 border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                  <a
                    href={resolveMediaUrl(selectedOrder.paymentProofUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-medium text-[#1677FF] hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Buka Lampiran Bukti Pembayaran</span>
                  </a>
                </div>
              )}
            </div>

            {proofUploadError && (
              <div className="no-print mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {proofUploadError}
              </div>
            )}

            <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
              {selectedOrder.paymentStatus !== 'paid' && (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E8EC] px-3.5 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700">
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {actionBusy === selectedOrder.id
                      ? 'Mengunggah...'
                      : 'Unggah Bukti Transfer'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif,application/pdf"
                    className="hidden"
                    onChange={(e) => handleUploadOrderProof(selectedOrder.id, e)}
                  />
                </label>
              )}

              {isStaff && (
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  {selectedOrder.paymentStatus !== 'paid' && (
                    <button
                      type="button"
                      disabled={actionBusy === selectedOrder.id}
                      onClick={() => handleVerifyPayment(selectedOrder.id)}
                      className="rounded-lg bg-[#52C41A] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                    >
                      Konfirmasi Lunas &amp; Kirim WA
                    </button>
                  )}
                  <select
                    value={selectedOrder.orderStatus}
                    disabled={actionBusy === selectedOrder.id}
                    onChange={(e) =>
                      handleChangeStatus(selectedOrder.id, e.target.value as OrderStatus)
                    }
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="menunggu_bayar">Menunggu Bayar</option>
                    <option value="verifikasi_bayar">Verifikasi Bayar</option>
                    <option value="diproses">Sedang Diproses</option>
                    <option value="selesai">Selesai (Kirim WA)</option>
                    <option value="dibatalkan">Dibatalkan</option>
                  </select>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Buat Order Baru (Partner / Admin) */}
      {createOrderOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                {currentUser.role === 'partner' || currentUser.role === 'partner_group'
                  ? 'Input Order Klien (Partner)'
                  : 'Buat Order & Invoice Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOrderOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePortalOrder} className="mt-4 space-y-3.5">
              {createError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {createError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium">Pilih Produk / Paket</label>
                <select
                  value={newProductId}
                  onChange={(e) => setNewProductId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.businessLineName}] {p.name} — {formatRupiah(p.price)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium">Nama Klien</label>
                <input
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Email Klien</label>
                  <input
                    type="email"
                    required
                    value={newClientEmail}
                    onChange={(e) => setNewClientEmail(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">WhatsApp Klien</label>
                  <input
                    type="tel"
                    required
                    value={newClientPhone}
                    onChange={(e) => setNewClientPhone(e.target.value)}
                    placeholder="081234567890"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Jumlah</label>
                  <input
                    type="number"
                    min={1}
                    value={newQty}
                    onChange={(e) => setNewQty(Math.max(1, Number(e.target.value) || 1))}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                {currentUser.partnerCode && (
                  <div>
                    <label className="block text-xs font-medium">Kode Partner Otomatis</label>
                    <input
                      type="text"
                      readOnly
                      value={currentUser.partnerCode}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium">Catatan</label>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOrderOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {creating ? 'Membuat Order...' : 'Buat Order & Kirim Invoice WA'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
