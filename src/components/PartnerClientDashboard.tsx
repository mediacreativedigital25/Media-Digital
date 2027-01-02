import { useState } from 'react';
import { ArrowRight, Check, Copy, Plus } from 'lucide-react';
import { formatDateShort, formatRupiah } from '../lib/api.ts';
import type {
  CommissionRecord,
  OrderRecord,
  PublicUser,
  SalesInvoice,
  SalesOrder,
} from '../types/domain.ts';
import type { PortalSection } from './MantisShell.tsx';

interface PartnerClientDashboardProps {
  user: PublicUser;
  orders: OrderRecord[];
  salesOrders: SalesOrder[];
  salesInvoices: SalesInvoice[];
  commissions: CommissionRecord[];
  onNavigate: (section: PortalSection) => void;
  onBackToStorefront: () => void;
}

function getInvoiceRemaining(inv: SalesInvoice): number {
  if (inv.paymentStatus === 'void' || inv.paymentStatus === 'refunded') return 0;
  const paid = Math.max(0, inv.paidAmount ?? (inv.paymentStatus === 'paid' ? inv.totalAmount : 0));
  return Math.max(0, inv.remainingAmount ?? inv.totalAmount - paid);
}

function getInvoiceStatusMeta(status: SalesInvoice['paymentStatus']) {
  if (status === 'paid') return { label: 'Lunas', cls: 'text-[#52C41A]' };
  if (status === 'submitted') return { label: 'Menunggu Verifikasi', cls: 'text-[#1677FF]' };
  if (status === 'dp') return { label: 'DP', cls: 'text-[#1677FF]' };
  if (status === 'cicil') return { label: 'Cicilan', cls: 'text-[#722ED1] dark:text-purple-400' };
  if (status === 'refunded') return { label: 'Refund', cls: 'text-[#FF4D4F]' };
  if (status === 'void') return { label: 'Dibatalkan (Void)', cls: 'text-[#FF4D4F]' };
  return { label: 'Belum Lunas', cls: 'text-[#FAAD14]' };
}

export function PartnerClientDashboard({
  user,
  orders,
  salesOrders,
  salesInvoices,
  commissions,
  onNavigate,
  onBackToStorefront,
}: PartnerClientDashboardProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  const isPartner = user.role === 'partner' || user.role === 'partner_group';
  const totalOrders = orders.length;
  const paidOrders = orders.filter((o) => o.paymentStatus === 'paid').length;
  const pendingPayOrders = orders.filter((o) => o.paymentStatus !== 'paid').length;
  const completedOrders = orders.filter((o) => o.orderStatus === 'selesai').length;
  const totalOrderValue = orders.reduce((s, o) => s + o.totalAmount, 0);

  const totalSalesOrders = salesOrders.length;
  const totalSoValue = salesOrders.reduce((s, so) => s + so.totalAmount, 0);
  const openSoCount = salesOrders.filter((so) => so.status !== 'invoiced' && so.status !== 'cancelled').length;

  const activeInvoices = salesInvoices.filter(
    (inv) =>
      inv.paymentStatus === 'unpaid' ||
      inv.paymentStatus === 'dp' ||
      inv.paymentStatus === 'cicil' ||
      inv.paymentStatus === 'submitted',
  );
  const totalRemainingBills = activeInvoices.reduce((s, inv) => s + getInvoiceRemaining(inv), 0);
  const todayIso = new Date().toISOString().slice(0, 10);
  const overdueBillsCount = activeInvoices.filter(
    (inv) => inv.dueDate && inv.dueDate < todayIso && getInvoiceRemaining(inv) > 0,
  ).length;

  const totalCommission = commissions.reduce((s, c) => s + c.commissionAmount, 0);
  const paidCommission = commissions
    .filter((c) => c.status === 'paid')
    .reduce((s, c) => s + c.commissionAmount, 0);
  const pendingCommission = totalCommission - paidCommission;

  const recentInvoices = [...salesInvoices]
    .sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''))
    .slice(0, 5);
  const recentOrders = orders.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-start gap-2.5">
        {isPartner && user.partnerCode && (
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(user.partnerCode || '');
              setCopiedCode(true);
              setTimeout(() => setCopiedCode(false), 1800);
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            <span className="text-slate-500">Kode Partner:</span>
            <span className="font-mono-tabular font-semibold text-[#1677FF]">
              {user.partnerCode}
            </span>
            {copiedCode ? (
              <Check className="h-3.5 w-3.5 text-[#52C41A]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>
        )}

        {isPartner ? (
          <>
            <button
              type="button"
              onClick={() => onNavigate('sales_order_create')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Buat Penjualan (SO)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('billing_list')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>List Tagihan</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sales_report')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Laporan Penjualan</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]"
            >
              <span>Faktur &amp; Invoice</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('billing_list')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>List Tagihan</span>
            </button>
            <button
              type="button"
              onClick={onBackToStorefront}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Pesan Produk Baru</span>
            </button>
          </>
        )}
      </div>

      {/* KPI Cards */}
      {isPartner ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Penjualan (SO)</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold">{totalSalesOrders}</div>
            <div className="mt-1 text-[11px] text-slate-500">
              {formatRupiah(totalSoValue)} · {openSoCount} belum faktur
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales_orders')}
              className="mt-1 text-[11px] font-medium text-[#1677FF] hover:underline"
            >
              Kelola Penjualan (SO)
            </button>
          </div>

          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Tagihan Belum Lunas</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#FAAD14]">
              {formatRupiah(totalRemainingBills)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {activeInvoices.length} faktur aktif
              {overdueBillsCount > 0 ? ` · ${overdueBillsCount} lewat tempo` : ''}
            </div>
            <button
              type="button"
              onClick={() => onNavigate('billing_list')}
              className="mt-1 text-[11px] font-medium text-[#1677FF] hover:underline"
            >
              Lihat List Tagihan
            </button>
          </div>

          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Order Klien Storefront</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold">{totalOrders}</div>
            <div className="mt-1 text-[11px] text-slate-500">
              {formatRupiah(totalOrderValue)} · {paidOrders} lunas
            </div>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="mt-1 text-[11px] font-medium text-[#1677FF] hover:underline"
            >
              Lihat Faktur &amp; Invoice
            </button>
          </div>

          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Komisi Siap Dicairkan</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#52C41A]">
              {formatRupiah(pendingCommission)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Cair: {formatRupiah(paidCommission)} · Rate {user.commissionRatePct ?? 15}%
            </div>
            <button
              type="button"
              onClick={() => onNavigate('commissions')}
              className="mt-1 text-[11px] font-medium text-[#1677FF] hover:underline"
            >
              Rincian komisi
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Total Pesanan</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold">{totalOrders}</div>
            <div className="mt-1 text-[11px] text-slate-500">
              Nilai total {formatRupiah(totalOrderValue)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Sisa Tagihan Faktur</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#FAAD14]">
              {formatRupiah(totalRemainingBills)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {activeInvoices.length} faktur aktif · {pendingPayOrders} order belum lunas
            </div>
          </div>

          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Pembayaran Lunas</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#1677FF]">
              {paidOrders}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Sedang atau selesai diproses</div>
          </div>

          <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Pesanan Selesai</div>
            <div className="font-mono-tabular mt-1.5 text-xl font-bold text-[#52C41A]">
              {completedOrders}
            </div>
            <button
              type="button"
              onClick={onBackToStorefront}
              className="mt-1 text-[11px] font-medium text-[#1677FF] hover:underline"
            >
              Pesan produk baru
            </button>
          </div>
        </div>
      )}

      {/* Recent Sales Invoices */}
      {(isPartner || recentInvoices.length > 0) && (
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Faktur &amp; Tagihan Terbaru
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-xs font-medium text-[#1677FF] hover:underline"
            >
              Semua Faktur &amp; Invoice
            </button>
          </div>

          {recentInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Belum ada Faktur &amp; Invoice yang tercatat.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">No Invoice</th>
                    <th className="px-4 py-3 font-medium">Jatuh Tempo</th>
                    <th className="px-4 py-3 font-medium">Pelanggan</th>
                    <th className="px-4 py-3 text-right font-medium">Total</th>
                    <th className="px-4 py-3 text-right font-medium">Sisa Tagihan</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {recentInvoices.map((inv) => {
                    const remaining = getInvoiceRemaining(inv);
                    const statusMeta = getInvoiceStatusMeta(inv.paymentStatus);
                    const isOverdue =
                      remaining > 0 && Boolean(inv.dueDate) && inv.dueDate < todayIso;
                    return (
                      <tr key={inv.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono-tabular font-semibold">{inv.invoiceNumber}</div>
                          <div className="font-mono-tabular text-[11px] text-slate-400">
                            {inv.soNumber}
                          </div>
                        </td>
                        <td
                          className={`font-mono-tabular px-4 py-3 whitespace-nowrap ${
                            isOverdue ? 'font-semibold text-[#FF4D4F]' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {formatDateShort(inv.dueDate)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{inv.customerName}</div>
                          <div className="text-[11px] text-slate-500">{inv.businessLineName}</div>
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right font-medium whitespace-nowrap">
                          {formatRupiah(inv.totalAmount)}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap">
                          {remaining > 0 ? formatRupiah(remaining) : '-'}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span className={`font-medium ${statusMeta.cls}`}>
                            {statusMeta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Recent Orders */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
            Pesanan Terbaru
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="text-xs font-medium text-[#1677FF] hover:underline"
          >
            Semua Faktur &amp; Invoice
          </button>
        </div>

        {recentOrders.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Belum ada pesanan yang tercatat pada akun Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Invoice</th>
                  <th className="px-4 py-3 font-medium">Produk &amp; Lini</th>
                  <th className="px-4 py-3 font-medium">Klien</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                  <th className="px-5 py-3 font-medium">Pembayaran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {recentOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                    <td className="px-5 py-3">
                      <div className="font-mono-tabular font-semibold">{o.invoiceNumber}</div>
                      <div className="font-mono-tabular text-[11px] text-slate-400">
                        {formatDateShort(o.createdAt)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{o.productName}</div>
                      <div className="text-[11px] text-slate-500">{o.businessLineName}</div>
                    </td>
                    <td className="px-4 py-3">{o.clientName}</td>
                    <td className="font-mono-tabular px-4 py-3 text-right font-semibold">
                      {formatRupiah(o.totalAmount)}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`font-medium ${
                          o.paymentStatus === 'void' || o.orderStatus === 'dibatalkan'
                            ? 'text-[#FF4D4F]'
                            : o.paymentStatus === 'paid'
                              ? 'text-[#52C41A]'
                              : o.paymentStatus === 'submitted'
                                ? 'text-[#1677FF]'
                                : 'text-[#FAAD14]'
                        }`}
                      >
                        {o.paymentStatus === 'void' || o.orderStatus === 'dibatalkan'
                          ? 'Dibatalkan (Void)'
                          : o.paymentStatus === 'paid'
                            ? 'Lunas'
                            : o.paymentStatus === 'submitted'
                              ? 'Menunggu Verifikasi'
                              : 'Menunggu Bayar'}
                      </span>
                    </td>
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
