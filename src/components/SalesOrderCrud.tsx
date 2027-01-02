import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ExternalLink,
  Eye,
  FileCheck2,
  Pencil,
  Plus,
  Search,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah } from '../lib/api.ts';
import { normalizeVoucherCode } from '../lib/voucher.ts';
import {
  calculateUserDiscountForLines,
  formatDiscountRule,
  formatUserAddressShort,
} from '../lib/discount.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  Product,
  PublicUser,
  SalesOrder,
  SalesOrderStatus,
  UserRole,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface SalesOrderRouteState {
  view: 'list' | 'create' | 'detail' | 'edit';
  soId?: string;
}

interface SalesOrderCrudProps {
  route: SalesOrderRouteState;
  authToken: string;
  currentUser: PublicUser;
  salesOrders: SalesOrder[];
  customers: PublicUser[];
  businessLines: BusinessLine[];
  products: Product[];
  partnerCodes: Array<{ code: string; name: string }>;
  onRefresh: () => Promise<void>;
  onNavigateRoute: (nextRoute: SalesOrderRouteState) => void;
  onNavigateToOrders: () => void;
  onCreateInvoiceFromSo?: (soId: string) => void;
}

interface DraftItemRow {
  rowKey: string;
  productId: string;
  qty: number;
  unitPrice: number;
}

const SO_STATUS_LABELS: Record<SalesOrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  invoiced: 'Sudah Invoice',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};

const SO_STATUS_COLORS: Record<SalesOrderStatus, string> = {
  pending: 'text-amber-500 dark:text-amber-400',
  confirmed: 'text-[#1677FF]',
  invoiced: 'text-[#FAAD14]',
  completed: 'text-[#52C41A]',
  cancelled: 'text-[#FF4D4F]',
};

const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  partner_group: 'Partner Grup',
  partner: 'Partner',
  client: 'Client',
};

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

export function SalesOrderCrud({
  route,
  authToken,
  currentUser,
  salesOrders,
  customers,
  businessLines,
  products,
  partnerCodes,
  onRefresh,
  onNavigateRoute,
  onNavigateToOrders,
  onCreateInvoiceFromSo,
}: SalesOrderCrudProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const canEditTransactionDate = currentUser.role === 'super_admin';
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SalesOrderStatus>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'wordpress' | 'checkout' | 'manual'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Customer Picker Popup State
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerRoleFilter, setCustomerRoleFilter] = useState<'all' | UserRole>('all');

  // Product Picker Popup & Staging Bar State
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [productLineFilter, setProductLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [stagingProductId, setStagingProductId] = useState('');
  const [stagingQty, setStagingQty] = useState(1);
  const [stagingUnitPrice, setStagingUnitPrice] = useState(0);

  // Create / Edit Form State
  const [editingSo, setEditingSo] = useState<SalesOrder | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<PublicUser | null>(null);
  const [discountManuallyEdited, setDiscountManuallyEdited] = useState(false);
  const [soDate, setSoDate] = useState(todayDateInput());
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [partnerCode, setPartnerCode] = useState(currentUser.partnerCode || '');
  const [status, setStatus] = useState<SalesOrderStatus>('confirmed');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [notes, setNotes] = useState('');
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [appliedSoVoucher, setAppliedSoVoucher] = useState<{
    code: string;
    name: string;
    discountAmount: number;
  } | null>(null);
  const [voucherBusy, setVoucherBusy] = useState(false);
  const [voucherError, setVoucherError] = useState('');
  const [items, setItems] = useState<DraftItemRow[]>([]);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      const matchLine = productLineFilter === 'all' || p.businessLineKey === productLineFilter;
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.businessLineName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q);
      return matchLine && matchQuery;
    });
  }, [products, productSearch, productLineFilter]);

  const selectedStagingProduct = useMemo(
    () => products.find((p) => p.id === stagingProductId) ?? null,
    [products, stagingProductId],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers.filter((u) => {
      const matchRole = customerRoleFilter === 'all' || u.role === customerRoleFilter;
      const roleLabel = USER_ROLE_LABELS[u.role].toLowerCase();
      const matchQuery =
        !q ||
        (u.userCode || '').toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        roleLabel.includes(q) ||
        (u.partnerCode || '').toLowerCase().includes(q);
      return matchRole && matchQuery;
    });
  }, [customers, customerSearch, customerRoleFilter]);

  function computeDiscountForDraft(customer: PublicUser | null, draftRows: DraftItemRow[]): number {
    if (!customer) return 0;
    const mapped = draftRows.map((row) => {
      const prod = products.find((p) => p.id === row.productId);
      return {
        businessLineKey: prod?.businessLineKey || '',
        subtotal: Math.max(1, row.qty) * Math.max(0, row.unitPrice),
      };
    });
    return calculateUserDiscountForLines(customer, mapped);
  }

  function handleSelectCustomer(selected: PublicUser) {
    setSelectedCustomer(selected);
    setCustomerName(selected.name);
    setCustomerEmail(selected.email);
    setCustomerPhone(selected.phone);
    setCustomerAddress(formatUserAddressShort(selected.address));
    setDiscountManuallyEdited(false);
    setDiscountAmount(computeDiscountForDraft(selected, items));
    setCustomerPickerOpen(false);
  }

  const detailSo = useMemo(
    () =>
      route.view === 'detail' && route.soId
        ? salesOrders.find((so) => so.id === route.soId) ?? null
        : null,
    [route.view, route.soId, salesOrders],
  );

  function getRowDiscountMeta(product: Product | undefined): {
    label: string;
    detail?: string;
    active: boolean;
  } {
    if (!selectedCustomer || !product) {
      return { label: '0%', active: false };
    }
    const perLineRule = selectedCustomer.marketDiscounts?.[product.businessLineKey];
    const activeMarkets = selectedCustomer.marketBusinessLineKeys ?? [];
    const eligibleForDefault =
      activeMarkets.length === 0 || activeMarkets.includes(product.businessLineKey);
    const rule =
      perLineRule ?? (eligibleForDefault ? selectedCustomer.discountSetting : undefined);
    if (!rule || rule.type === 'none' || rule.value <= 0) {
      return { label: '0%', active: false };
    }
    if (rule.type === 'fixed') {
      return {
        label: formatRupiah(rule.value),
        detail: formatDiscountRule(rule),
        active: true,
      };
    }
    return {
      label: `${Math.min(100, Math.max(0, rule.value))}%`,
      detail: formatDiscountRule(rule),
      active: true,
    };
  }

  function resetToNewForm() {
    setEditingSo(null);
    setSelectedCustomer(null);
    setDiscountManuallyEdited(false);
    setSoDate(todayDateInput());
    setCustomerName('');
    setCustomerEmail('');
    setCustomerPhone('');
    setCustomerAddress('');
    setPartnerCode(
      currentUser.role === 'partner' || currentUser.role === 'partner_group'
        ? currentUser.partnerCode || ''
        : '',
    );
    setStatus('pending');
    setDiscountAmount(0);
    setNotes('');
    setVoucherCodeInput('');
    setAppliedSoVoucher(null);
    setVoucherError('');
    setItems([]);
    setStagingProductId('');
    setStagingQty(1);
    setStagingUnitPrice(0);
    setFormError('');
  }

  function populateEditForm(so: SalesOrder) {
    setEditingSo(so);
    const matchedCustomer =
      customers.find((c) => c.email.toLowerCase() === so.customerEmail.toLowerCase()) ?? null;
    setSelectedCustomer(matchedCustomer);
    setDiscountManuallyEdited(true);
    setSoDate(so.soDate || todayDateInput());
    setCustomerName(so.customerName);
    setCustomerEmail(so.customerEmail);
    setCustomerPhone(so.customerPhone);
    setCustomerAddress(formatUserAddressShort(matchedCustomer?.address));
    setPartnerCode(so.partnerCode || '');
    setStatus(so.status);
    setDiscountAmount(so.discountAmount);
    setNotes(so.notes);
    setVoucherCodeInput(so.voucherCode || '');
    setAppliedSoVoucher(
      so.voucherCode
        ? {
            code: so.voucherCode,
            name: `Voucher ${so.voucherCode}`,
            discountAmount: so.voucherDiscountAmount ?? 0,
          }
        : null,
    );
    setVoucherError('');
    setItems(
      so.items.map((it, idx) => ({
        rowKey: `row-${so.id}-${idx}`,
        productId: it.productId,
        qty: it.qty,
        unitPrice: it.unitPrice,
      })),
    );
    setStagingProductId('');
    setStagingQty(1);
    setStagingUnitPrice(0);
    setFormError('');
  }

  useEffect(() => {
    if (selectedCustomer && !discountManuallyEdited) {
      setDiscountAmount(computeDiscountForDraft(selectedCustomer, items));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, selectedCustomer, discountManuallyEdited]);

  useEffect(() => {
    setConfirmDeleteId(null);
    if (route.view === 'create') {
      resetToNewForm();
    } else if (route.view === 'edit') {
      const target = route.soId ? salesOrders.find((so) => so.id === route.soId) : undefined;
      if (target) {
        if (
          target.status === 'confirmed' ||
          target.status === 'invoiced' ||
          target.status === 'completed'
        ) {
          onNavigateRoute({ view: 'detail', soId: target.id });
        } else {
          populateEditForm(target);
        }
      } else {
        onNavigateRoute({ view: 'list' });
      }
    } else {
      setEditingSo(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.view, route.soId]);

  const customerByEmail = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const c of customers) {
      if (c.email) {
        map.set(c.email.toLowerCase(), c);
      }
    }
    return map;
  }, [customers]);

  const filteredSalesOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return salesOrders.filter((so) => {
      const matchLine = lineFilter === 'all' || so.businessLineKey === lineFilter;
      const matchStatus = statusFilter === 'all' || so.status === statusFilter;
      const resolvedSource =
        so.source === 'wordpress'
          ? 'wordpress'
          : so.source === 'checkout'
            ? 'checkout'
            : 'manual';
      const matchSource = sourceFilter === 'all' || resolvedSource === sourceFilter;
      const matchFrom = !dateFrom || so.soDate >= dateFrom;
      const matchTo = !dateTo || so.soDate <= dateTo;
      const matchedCustomer = customerByEmail.get(so.customerEmail.toLowerCase());
      const resolvedCustomerCode = so.customerCode || matchedCustomer?.userCode || '';
      const resolvedRoleLabel = matchedCustomer ? USER_ROLE_LABELS[matchedCustomer.role] : '';
      const matchQuery =
        !q ||
        so.soNumber.toLowerCase().includes(q) ||
        resolvedCustomerCode.toLowerCase().includes(q) ||
        resolvedRoleLabel.toLowerCase().includes(q) ||
        so.customerName.toLowerCase().includes(q) ||
        so.customerEmail.toLowerCase().includes(q) ||
        (so.clientName || '').toLowerCase().includes(q) ||
        (so.wpPostId || '').toLowerCase().includes(q) ||
        (so.partnerCode || '').toLowerCase().includes(q) ||
        (so.linkedInvoiceNumber || '').toLowerCase().includes(q) ||
        so.items.some((it) => it.productName.toLowerCase().includes(q));
      return matchLine && matchStatus && matchSource && matchFrom && matchTo && matchQuery;
    }).sort((a, b) =>
      compareNewestFirst(a.soDate, b.soDate, a.createdAt, b.createdAt, a.soNumber, b.soNumber),
    );
  }, [
    salesOrders,
    lineFilter,
    statusFilter,
    sourceFilter,
    dateFrom,
    dateTo,
    searchQuery,
    customerByEmail,
  ]);

  const displayedSalesOrders = useMemo(
    () => filteredSalesOrders.slice(0, pageSize),
    [filteredSalesOrders, pageSize],
  );

  const metrics = useMemo(() => {
    const active = salesOrders.filter((s) => s.status !== 'cancelled');
    const totalValue = active.reduce((sum, s) => sum + s.totalAmount, 0);
    const openCount = salesOrders.filter(
      (s) => s.status === 'pending' || s.status === 'confirmed',
    ).length;
    const invoicedCount = salesOrders.filter(
      (s) => s.status === 'invoiced' || s.status === 'completed',
    ).length;
    return {
      totalCount: salesOrders.length,
      totalValue,
      openCount,
      invoicedCount,
    };
  }, [salesOrders]);

  const draftSubtotal = useMemo(
    () => items.reduce((sum, row) => sum + Math.max(1, row.qty) * Math.max(0, row.unitPrice), 0),
    [items],
  );
  const draftTotalQty = useMemo(
    () => items.reduce((sum, row) => sum + Math.max(1, row.qty), 0),
    [items],
  );
  const draftGrandTotal = Math.max(
    0,
    draftSubtotal - Math.min(draftSubtotal, Math.max(0, discountAmount)),
  );

  function handleOpenCreatePage() {
    setFeedback(null);
    resetToNewForm();
    onNavigateRoute({ view: 'create' });
  }

  function handleOpenEditPage(so: SalesOrder) {
    setFeedback(null);
    setConfirmDeleteId(null);
    populateEditForm(so);
    onNavigateRoute({ view: 'edit', soId: so.id });
  }

  function handleOpenDetailPage(so: SalesOrder) {
    setConfirmDeleteId(null);
    onNavigateRoute({ view: 'detail', soId: so.id });
  }

  function handleBackToList() {
    setEditingSo(null);
    setConfirmDeleteId(null);
    setFormError('');
    onNavigateRoute({ view: 'list' });
  }

  function handleSelectStagingProduct(prod: Product) {
    setStagingProductId(prod.id);
    setStagingQty(1);
    setStagingUnitPrice(prod.price);
    setProductPickerOpen(false);
    setFormError('');
  }

  function handleAddStagingItem() {
    if (!stagingProductId) {
      setFormError('Pilih produk atau layanan terlebih dahulu melalui ikon cari.');
      return;
    }
    setFormError('');
    setItems((prev) => {
      const existingIndex = prev.findIndex((r) => r.productId === stagingProductId);
      const addQty = Math.max(1, Math.round(stagingQty || 1));
      const addPrice = Math.max(0, Math.round(stagingUnitPrice || 0));
      if (existingIndex >= 0) {
        const copy = [...prev];
        copy[existingIndex] = {
          ...copy[existingIndex],
          qty: copy[existingIndex].qty + addQty,
          unitPrice: addPrice, // update price if adjusted
        };
        return copy;
      }
      return [
        ...prev,
        {
          rowKey: `row-${Date.now()}-${prev.length}`,
          productId: stagingProductId,
          qty: addQty,
          unitPrice: addPrice,
        },
      ];
    });
    setStagingProductId('');
    setStagingQty(1);
    setStagingUnitPrice(0);
  }

  function handleRemoveRow(rowKey: string) {
    setItems((prev) => prev.filter((r) => r.rowKey !== rowKey));
  }

  async function handleSubmitForm(e: FormEvent) {
    e.preventDefault();
    if (items.length === 0) {
      setFormError('Minimal satu item produk wajib dipilih.');
      return;
    }

    const ok = await confirm({
      title: editingSo ? 'Konfirmasi Simpan Perubahan SO' : 'Konfirmasi Simpan Sales Order',
      message: editingSo
        ? `Simpan perubahan pada Sales Order ${editingSo.soNumber}?`
        : `Simpan Sales Order baru atas nama ${customerName}?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setFormError('');
    setSaving(true);
    try {
      const payload = {
        soDate: canEditTransactionDate ? soDate : editingSo ? editingSo.soDate : todayDateInput(),
        customerCode: selectedCustomer?.userCode || editingSo?.customerCode,
        customerName,
        customerEmail,
        customerPhone,
        partnerCode:
          currentUser.role === 'partner' || currentUser.role === 'partner_group'
            ? currentUser.partnerCode
            : partnerCode || undefined,
        voucherCode: !editingSo && appliedSoVoucher ? appliedSoVoucher.code : undefined,
        items: items.map((it) => ({
          productId: it.productId,
          qty: Math.max(1, Math.round(it.qty)),
          unitPrice: Math.max(0, Math.round(it.unitPrice)),
        })),
        discountAmount: Math.max(0, Math.round(discountAmount)),
        notes,
        status: editingSo ? 'confirmed' : 'pending',
      };

      let savedMsg = '';
      if (editingSo) {
        const res = await apiFetch<{ salesOrder: SalesOrder }>(
          `/api/sales-orders/${encodeURIComponent(editingSo.id)}`,
          {
            method: 'PATCH',
            token: authToken,
            body: JSON.stringify(payload),
          },
        );
        savedMsg = `Sales Order ${res.salesOrder.soNumber} berhasil diperbarui.`;
        setFeedback({
          type: 'success',
          text: savedMsg,
        });
      } else {
        const res = await apiFetch<{ salesOrder: SalesOrder }>('/api/sales-orders', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify(payload),
        });
        savedMsg = `Sales Order ${res.salesOrder.soNumber} berhasil dibuat dan ditambahkan ke daftar.`;
        setFeedback({
          type: 'success',
          text: savedMsg,
        });
      }

      await onRefresh();
      setEditingSo(null);
      onNavigateRoute({ view: 'list' });
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan Sales Order.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConvertToInvoice(so: SalesOrder) {
    setBusyId(so.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{ salesOrder: SalesOrder; order: { invoiceNumber: string } }>(
        `/api/sales-orders/${encodeURIComponent(so.id)}/convert-to-invoice`,
        {
          method: 'POST',
          token: authToken,
        },
      );
      setFeedback({
        type: 'success',
        text: `${res.salesOrder.soNumber} diterbitkan menjadi Invoice ${res.order.invoiceNumber} & notifikasi WhatsApp dikirim.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menerbitkan invoice.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteSalesOrder(so: SalesOrder) {
    const ok = await confirm({
      title: 'Konfirmasi Hapus Sales Order',
      message: `Hapus Sales Order ${so.soNumber}? Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Tidak',
      variant: 'delete',
    });
    if (!ok) return;
    setBusyId(so.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/sales-orders/${encodeURIComponent(so.id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      if (detailSo?.id === so.id) {
        onNavigateRoute({ view: 'list' });
      }
      setConfirmDeleteId(null);
      const deletedMsg = `Sales Order ${so.soNumber} telah dihapus.`;
      setFeedback({
        type: 'success',
        text: deletedMsg,
      });
      await onRefresh();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: deletedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus Sales Order.',
      });
    } finally {
      setBusyId(null);
    }
  }

  // ── Dedicated Page: Buat / Ubah Penjualan (NO Modal Popup) ───────────────────
  if (route.view === 'create' || route.view === 'edit') {
    return (
      <div className="space-y-6">
        <form onSubmit={handleSubmitForm} className="space-y-5">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          {/* Card 1 (Full Width): Informasi Sales Order & Pelanggan */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Informasi Sales Order &amp; Pelanggan
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tanggal SO
                </label>
                <input
                  type="date"
                  required
                  value={soDate}
                  disabled={!canEditTransactionDate}
                  readOnly={!canEditTransactionDate}
                  onChange={(e) => {
                    if (!canEditTransactionDate) return;
                    setSoDate(e.target.value);
                  }}
                  className={`font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] px-3 py-2 text-xs focus:outline-none dark:border-slate-700 ${
                    canEditTransactionDate
                      ? 'bg-white focus:border-[#1677FF] dark:bg-slate-800'
                      : 'cursor-not-allowed bg-[#F5F6F8] font-medium text-slate-600 dark:bg-slate-800/70 dark:text-slate-300'
                  }`}
                />
                {!canEditTransactionDate && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    {editingSo
                      ? 'Tanggal transaksi terkunci (hanya Super Admin yang dapat mengubah).'
                      : 'Otomatis tanggal hari ini (terkunci selain Super Admin).'}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Status SO
                </label>
                <div className="mt-1.5 flex items-center">
                  <input
                    type="text"
                    readOnly
                    value={
                      !editingSo
                        ? 'Pending (Otomatis saat buat baru)'
                        : status === 'confirmed'
                        ? 'Confirmed (Disetujui)'
                        : SO_STATUS_LABELS[status] || status
                    }
                    className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Kode Partner (Opsional)
                </label>
                {currentUser.role === 'partner' || currentUser.role === 'partner_group' ? (
                  <input
                    type="text"
                    readOnly
                    value={currentUser.partnerCode || ''}
                    className="font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800"
                  />
                ) : (
                  <select
                    value={partnerCode}
                    onChange={(e) => setPartnerCode(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">Penjualan Reguler (Tanpa Partner)</option>
                    {partnerCodes.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nama Pelanggan
                </label>
                <div className="relative mt-1.5 flex items-center">
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: PT Harmoni Digital"
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pr-10 pl-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerSearch('');
                      setCustomerRoleFilter('all');
                      setCustomerPickerOpen(true);
                    }}
                    title="Cari pelanggan dari Pengguna & Role"
                    aria-label="Cari pelanggan dari Pengguna & Role"
                    className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email Pelanggan
                </label>
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="klien@perusahaan.co.id"
                  className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  WhatsApp Pelanggan
                </label>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="081234567890"
                  className="font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Alamat Pelanggan
              </label>
              <input
                type="text"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="Alamat lengkap, Kelurahan, Kecamatan, Kota/Kabupaten, Provinsi, Kode Pos..."
                className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </section>

          {/* Card 2 (Full Width): Rincian Item Penjualan */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                Rincian Item Penjualan
              </h2>
              <p className="text-[11px] text-slate-400">
                Pilih produk / layanan melalui tombol cari, atur QTY dan harga, lalu tambahkan ke daftar tabel
              </p>
            </div>

            {/* Staging / Input Bar */}
            <div className="mt-4 grid grid-cols-12 items-end gap-3 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="col-span-12 sm:col-span-5 lg:col-span-5">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Produk / Layanan
                </label>
                <div className="relative mt-1 flex items-center">
                  <input
                    type="text"
                    readOnly
                    value={
                      selectedStagingProduct
                        ? `${selectedStagingProduct.name} (${selectedStagingProduct.businessLineName})`
                        : ''
                    }
                    onClick={() => {
                      setProductSearch('');
                      setProductLineFilter('all');
                      setProductPickerOpen(true);
                    }}
                    placeholder="Klik ikon cari untuk pilih produk / layanan..."
                    className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-2 pr-10 pl-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setProductSearch('');
                      setProductLineFilter('all');
                      setProductPickerOpen(true);
                    }}
                    title="Cari Produk / Layanan"
                    aria-label="Cari Produk / Layanan"
                    className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="col-span-4 sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  QTY
                </label>
                <input
                  type="number"
                  min={1}
                  value={stagingQty}
                  onChange={(e) => setStagingQty(Math.max(1, Number(e.target.value) || 1))}
                  className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="col-span-8 sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Harga Satuan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={stagingUnitPrice}
                  onChange={(e) => setStagingUnitPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="col-span-12 sm:col-span-2">
                <button
                  type="button"
                  onClick={handleAddStagingItem}
                  disabled={!stagingProductId}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Item</span>
                </button>
              </div>
            </div>

            {/* Read-only 6-Column Items Table */}
            <div className="mt-4 overflow-x-auto rounded-lg border border-[#E6E8EC] dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Produk Layanan</th>
                    <th className="px-4 py-2.5 font-semibold">Market Bisnis</th>
                    <th className="px-4 py-2.5 text-center font-semibold">QTY</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Harga Satuan</th>
                    <th className="px-4 py-2.5 text-right font-semibold">%</th>
                    <th className="px-4 py-2.5 text-center font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-400">
                        Belum ada item ditambahkan. Pilih produk / layanan di atas lalu klik Tambah Item.
                      </td>
                    </tr>
                  ) : (
                    items.map((row) => {
                      const prod = products.find((p) => p.id === row.productId);
                      const discountMeta = getRowDiscountMeta(prod);
                      return (
                        <tr
                          key={row.rowKey}
                          className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                        >
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#1D2129] dark:text-white">
                              {prod?.name || row.productId}
                            </div>
                            {prod?.category && (
                              <div className="text-[11px] text-slate-400">{prod.category}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {prod?.businessLineName || '-'}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-[#1D2129] dark:text-white">
                            {row.qty}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right font-medium text-[#1D2129] dark:text-white">
                            {formatRupiah(row.unitPrice)}
                          </td>
                          <td
                            className={`font-mono-tabular px-4 py-3 text-right font-semibold ${
                              discountMeta.active ? 'text-[#1677FF]' : 'text-slate-400'
                            }`}
                            title={discountMeta.detail}
                          >
                            {discountMeta.label}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.rowKey)}
                              className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                              title="Hapus item"
                              aria-label="Hapus item"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Bottom Split Row: Left = Catatan & Info Diskon Pelanggan, Right = Ringkasan Penjualan */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Bottom Left (7 cols) */}
            <div className="space-y-5 lg:col-span-7">
              <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <label className="block text-sm font-semibold text-[#1D2129] dark:text-white">
                  Catatan &amp; Spesifikasi Order
                </label>
                <textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Termin DP 50%, domain custom rakaputri.id, jadwal rilis 3 hari kerja..."
                  className="mt-2.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </section>

              {selectedCustomer && (
                <section className="rounded-xl border border-[#BAE0FF] bg-[#F0F7FF] p-4 text-xs dark:border-blue-900/50 dark:bg-blue-950/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1677FF]">
                      Ketentuan Diskon Pelanggan {selectedCustomer.userCode} ({selectedCustomer.name})
                    </span>
                    {discountManuallyEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountManuallyEdited(false);
                          setDiscountAmount(computeDiscountForDraft(selectedCustomer, items));
                        }}
                        className="font-medium text-[#1677FF] underline"
                      >
                        Hitung Ulang Diskon
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {(selectedCustomer.marketBusinessLineKeys ?? []).length > 0 ? (
                      (selectedCustomer.marketBusinessLineKeys ?? []).map((k) => {
                        const blName = businessLines.find((b) => b.key === k)?.name || k;
                        const rule =
                          selectedCustomer.marketDiscounts?.[k] ??
                          selectedCustomer.discountSetting;
                        return (
                          <div key={k}>
                            • {blName}:{' '}
                            <span className="font-semibold text-[#1D2129] dark:text-white">
                              {formatDiscountRule(rule)}
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <div>
                        Diskon Default:{' '}
                        <span className="font-semibold text-[#1D2129] dark:text-white">
                          {formatDiscountRule(selectedCustomer.discountSetting)}
                        </span>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Bottom Right (5 cols): Ringkasan Penjualan */}
            <div className="lg:col-span-5">
              <div className="space-y-4 rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
                  Ringkasan Penjualan
                </h2>

                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Nomor Dokumen SO</span>
                    <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                      {editingSo ? editingSo.soNumber : 'Otomatis (SOYYYYMM...)'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Jumlah Item / Unit</span>
                    <span className="font-mono-tabular font-medium">
                      {items.length} baris · {draftTotalQty} unit
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Subtotal Item</span>
                    <span className="font-mono-tabular font-medium">
                      {formatRupiah(draftSubtotal)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">
                      Diskon (Rp) {selectedCustomer ? '' : '(Pilih Pelanggan)'}
                    </span>
                    <span className="font-mono-tabular font-medium text-[#1677FF]">
                      {formatRupiah(
                        appliedSoVoucher && !editingSo
                          ? Math.min(
                              draftSubtotal,
                              currentUser.role === 'partner' ||
                              currentUser.role === 'partner_group'
                                ? discountAmount + appliedSoVoucher.discountAmount
                                : appliedSoVoucher.discountAmount || discountAmount,
                            )
                          : discountAmount,
                      )}
                    </span>
                  </div>

                  {!editingSo && (
                    <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                      <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        <Ticket className="h-3.5 w-3.5 text-[#1677FF]" />
                        <span>Kode Voucher (Opsional)</span>
                      </label>
                      {appliedSoVoucher ? (
                        <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                          <div className="min-w-0">
                            <div className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-300">
                              {appliedSoVoucher.code}
                            </div>
                            <div className="truncate text-[11px] text-emerald-600 dark:text-emerald-400">
                              Potongan {formatRupiah(appliedSoVoucher.discountAmount)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedSoVoucher(null);
                              setVoucherCodeInput('');
                              setVoucherError('');
                            }}
                            aria-label="Hapus voucher SO"
                            className="rounded p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="mt-1.5 flex gap-1.5">
                          <input
                            type="text"
                            value={voucherCodeInput}
                            onChange={(e) => {
                              setVoucherCodeInput(e.target.value.toUpperCase());
                              if (voucherError) setVoucherError('');
                            }}
                            placeholder="HEMAT20"
                            className="font-mono-tabular min-w-0 flex-1 rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs uppercase focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                          />
                          <button
                            type="button"
                            disabled={voucherBusy || !voucherCodeInput.trim() || items.length === 0}
                            onClick={async () => {
                              const cleanCode = normalizeVoucherCode(voucherCodeInput);
                              if (!cleanCode) return;
                              setVoucherError('');
                              setVoucherBusy(true);
                              try {
                                const res = await apiFetch<{
                                  valid: true;
                                  code: string;
                                  name: string;
                                  discountAmount: number;
                                }>('/api/sales-orders/validate-voucher', {
                                  method: 'POST',
                                  token: authToken,
                                  body: JSON.stringify({
                                    code: cleanCode,
                                    items: items.map((it) => ({
                                      productId: it.productId,
                                      qty: it.qty,
                                      unitPrice: it.unitPrice,
                                    })),
                                  }),
                                });
                                setAppliedSoVoucher({
                                  code: res.code,
                                  name: res.name,
                                  discountAmount: res.discountAmount,
                                });
                                setVoucherCodeInput(res.code);
                              } catch (err) {
                                setAppliedSoVoucher(null);
                                setVoucherError(
                                  err instanceof Error ? err.message : 'Kode voucher tidak valid.',
                                );
                              } finally {
                                setVoucherBusy(false);
                              }
                            }}
                            className="shrink-0 rounded-lg border border-[#1677FF] bg-[#EEF5FF] px-3 py-1.5 text-xs font-semibold text-[#1677FF] hover:bg-[#DCE8FA] disabled:opacity-50 dark:border-[#60A5FA] dark:bg-blue-950/40 dark:text-[#60A5FA]"
                          >
                            {voucherBusy ? 'Cek...' : 'Terapkan'}
                          </button>
                        </div>
                      )}
                      {voucherError && (
                        <p className="mt-1 text-[11px] text-[#FF4D4F]">{voucherError}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1D2129] dark:text-white">
                      Total Nilai SO
                    </span>
                    <span className="font-mono-tabular text-lg font-bold text-[#1677FF]">
                      {formatRupiah(
                        Math.max(
                          0,
                          draftSubtotal -
                            (appliedSoVoucher && !editingSo
                              ? Math.min(
                                  draftSubtotal,
                                  currentUser.role === 'partner' ||
                                  currentUser.role === 'partner_group'
                                    ? discountAmount + appliedSoVoucher.discountAmount
                                    : appliedSoVoucher.discountAmount || discountAmount,
                                )
                              : discountAmount),
                        ),
                      )}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleBackToList}
                    className="flex-1 rounded-lg border border-[#E6E8EC] px-4 py-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 rounded-lg bg-[#1677FF] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
                  >
                    {saving ? 'Menyimpan...' : editingSo ? 'Confirmed' : 'Simpan'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>

        {/* Customer Lookup Popup Modal (Pengguna & Role) */}
        {customerPickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Pelanggan"
            onClick={() => setCustomerPickerOpen(false)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    Cari &amp; Pilih Pelanggan
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pilih akun dari Pengguna &amp; Role untuk mengisi nama, email, dan WhatsApp otomatis
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomerPickerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="Tutup popup pelanggan"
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
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setCustomerPickerOpen(false);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                      }
                    }}
                    placeholder="Cari kode (1A001), nama, email, no. WhatsApp, atau role..."
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pr-3 pl-8 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <select
                  value={customerRoleFilter}
                  onChange={(e) => setCustomerRoleFilter(e.target.value as 'all' | UserRole)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">Semua Role</option>
                  <option value="client">Client</option>
                  <option value="partner">Partner</option>
                  <option value="partner_group">Partner Grup</option>
                  <option value="admin">Admin</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>

              <div className="flex-1 overflow-y-auto">
                {filteredCustomers.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Tidak ada pelanggan atau pengguna yang sesuai pencarian.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Kode</th>
                        <th className="px-4 py-2.5 font-medium">Nama &amp; Role</th>
                        <th className="px-4 py-2.5 font-medium">Email &amp; WhatsApp</th>
                        <th className="px-4 py-2.5 font-medium">Market &amp; Diskon</th>
                        <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                      {filteredCustomers.map((userItem) => (
                        <tr
                          key={userItem.id}
                          onClick={() => handleSelectCustomer(userItem)}
                          className="cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50"
                        >
                          <td className="font-mono-tabular px-4 py-3 font-bold text-[#1677FF] whitespace-nowrap">
                            {userItem.userCode}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#1D2129] dark:text-white">
                              {userItem.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {USER_ROLE_LABELS[userItem.role]}
                              {userItem.partnerCode ? ` · ${userItem.partnerCode}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-[#1D2129] dark:text-slate-200">
                              {userItem.email}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-slate-500">
                              +{userItem.phone}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[11px]">
                            {(userItem.marketBusinessLineKeys ?? []).length === 0 ? (
                              <span className="text-slate-400">
                                {formatDiscountRule(userItem.discountSetting)}
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                {(userItem.marketBusinessLineKeys ?? []).map((key) => {
                                  const blName =
                                    businessLines.find((b) => b.key === key)?.name || key;
                                  const rule =
                                    userItem.marketDiscounts?.[key] ?? userItem.discountSetting;
                                  return (
                                    <div key={key} className="whitespace-nowrap">
                                      <span className="font-medium">{blName}:</span>{' '}
                                      <span className="text-[#1677FF]">
                                        {formatDiscountRule(rule)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectCustomer(userItem);
                              }}
                              className="rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                            >
                              Pilih
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Product / Service Lookup Popup Modal */}
        {productPickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Produk atau Layanan"
            onClick={() => setProductPickerOpen(false)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    Cari &amp; Pilih Produk / Layanan
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pilih produk atau layanan untuk dimasukkan ke Rincian Item Penjualan
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setProductPickerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="Tutup popup produk"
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
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setProductPickerOpen(false);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                      }
                    }}
                    placeholder="Cari nama produk, layanan, kategori, atau market bisnis..."
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pr-3 pl-8 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <select
                  value={productLineFilter}
                  onChange={(e) =>
                    setProductLineFilter(e.target.value as 'all' | BusinessLineKey)
                  }
                  className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="all">Semua Market Bisnis</option>
                  {businessLines.map((line) => (
                    <option key={line.key} value={line.key}>
                      {line.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 overflow-y-auto">
                {filteredProducts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Tidak ada produk atau layanan yang sesuai pencarian.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Produk Layanan</th>
                        <th className="px-4 py-2.5 font-medium">Market Bisnis</th>
                        <th className="px-4 py-2.5 text-right font-medium">Harga Satuan</th>
                        <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                      {filteredProducts.map((prod) => (
                        <tr
                          key={prod.id}
                          onClick={() => handleSelectStagingProduct(prod)}
                          className="cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50"
                        >
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#1D2129] dark:text-white">
                              {prod.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {prod.category}
                              {prod.deliveryDays ? ` · ${prod.deliveryDays}` : ''}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {prod.businessLineName}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap text-[#1D2129] dark:text-white">
                            {formatRupiah(prod.price)}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectStagingProduct(prod);
                              }}
                              className="rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                            >
                              Pilih
                            </button>
                          </td>
                        </tr>
                      ))}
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

  // ── Dedicated Page: Detail Sales Order (NO Modal Popup) ──────────────────────
  if (route.view === 'detail' && detailSo) {
    const matchedDetailCustomer = customerByEmail.get(detailSo.customerEmail.toLowerCase());
    const detailCustomerCode = detailSo.customerCode || matchedDetailCustomer?.userCode || '-';
    const detailCustomerRole = matchedDetailCustomer
      ? USER_ROLE_LABELS[matchedDetailCustomer.role]
      : '-';
    const detailCustomerAddress = formatUserAddressShort(matchedDetailCustomer?.address);
    const detailTotalQty = detailSo.items.reduce((sum, it) => sum + it.qty, 0);

    return (
      <div className="space-y-5">
        {/* Top Document Header (Info Only) */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Nomor Sales Order
              </div>
              <div className="font-mono-tabular mt-0.5 text-base font-bold text-[#1D2129] dark:text-white">
                {detailSo.soNumber}
              </div>
            </div>
            <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Tanggal SO
              </div>
              <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {formatDateShort(detailSo.soDate)}
              </div>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Status
            </div>
            <div className={`mt-0.5 text-xs font-bold ${SO_STATUS_COLORS[detailSo.status]}`}>
              {SO_STATUS_LABELS[detailSo.status]}
            </div>
          </div>
        </section>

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

        {/* Customer & Document Reference Cards */}
        <div className="grid grid-cols-1 gap-5 text-xs lg:grid-cols-12">
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Informasi Pelanggan
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <div>
                <div className="text-[11px] text-slate-400">Kode Pelanggan &amp; Role</div>
                <div className="mt-0.5 flex items-center gap-2">
                  <span className="font-mono-tabular font-bold text-[#1677FF]">
                    {detailCustomerCode}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {detailCustomerRole}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Nama Pelanggan</div>
                <div className="mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                  {detailSo.customerName}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Email</div>
                <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                  {detailSo.customerEmail}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">WhatsApp</div>
                <div className="font-mono-tabular mt-0.5 text-slate-600 dark:text-slate-300">
                  +{detailSo.customerPhone}
                </div>
              </div>
              <div className="sm:col-span-2">
                <div className="text-[11px] text-slate-400">Alamat</div>
                <div className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  {detailCustomerAddress}
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Referensi &amp; Penanggung Jawab
            </h3>
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Lini Bisnis Utama</span>
                <span className="font-medium text-[#1D2129] dark:text-white">
                  {detailSo.businessLineName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Partner / Channel</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {detailSo.partnerCode
                    ? `${detailSo.partnerCode}${detailSo.partnerName ? ` — ${detailSo.partnerName}` : ''}`
                    : 'Penjualan Reguler'}
                </span>
              </div>
              {detailSo.resellerName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Reseller Penginput</span>
                  <span className="font-medium text-[#1677FF] dark:text-blue-400">
                    {detailSo.resellerName}
                    {detailSo.resellerCode ? ` (${detailSo.resellerCode})` : ''}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Source</span>
                <span className="inline-flex items-center gap-1.5 text-right font-medium text-slate-700 dark:text-slate-200">
                  <span
                    className={
                      detailSo.source === 'wordpress'
                        ? 'text-[#1677FF] dark:text-blue-400'
                        : detailSo.source === 'checkout'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : undefined
                    }
                  >
                    {detailSo.source === 'wordpress'
                      ? 'Auto Sync'
                      : detailSo.source === 'checkout'
                        ? 'Checkout'
                        : 'Manual'}
                  </span>
                  {detailSo.wpPostId && (
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      · Post #{detailSo.wpPostId}
                    </span>
                  )}
                  {detailSo.wpPostUrl && /^https?:\/\//i.test(detailSo.wpPostUrl) && (
                    <a
                      href={detailSo.wpPostUrl}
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
              {detailSo.clientName && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Nama Mempelai</span>
                  <span className="text-right font-semibold text-[#1D2129] dark:text-white">
                    {detailSo.clientName}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Dibuat Oleh</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {detailSo.createdBy}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Referensi Invoice</span>
                {detailSo.linkedInvoiceNumber ? (
                  <button
                    type="button"
                    onClick={onNavigateToOrders}
                    className="font-mono-tabular font-semibold text-[#1677FF] hover:underline"
                  >
                    {detailSo.linkedInvoiceNumber}
                  </button>
                ) : (
                  <span className="text-slate-400">Belum terbit invoice</span>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Full-Width Item Details Table */}
        <section className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
              Rincian Item Penjualan
            </h3>
            <span className="font-mono-tabular text-xs text-slate-500">
              {detailSo.items.length} baris · {detailTotalQty} unit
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
                {detailSo.items.map((item, idx) => (
                  <tr
                    key={`${item.productId}-${idx}`}
                    className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                  >
                    <td className="font-mono-tabular px-5 py-3.5 text-slate-400">{idx + 1}</td>
                    <td className="px-4 py-3.5 font-medium text-[#1D2129] dark:text-white">
                      <div>{item.productName}</div>
                      {detailSo.clientName && (
                        <div className="mt-0.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          Mempelai: {detailSo.clientName}
                          {detailSo.wpPostId ? ` · WP #${detailSo.wpPostId}` : ''}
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
              Catatan &amp; Spesifikasi Order
            </h3>
            <p className="mt-3 leading-relaxed text-slate-600 dark:text-slate-300">
              {detailSo.notes ? detailSo.notes : 'Tidak ada catatan khusus untuk Sales Order ini.'}
            </p>
          </section>

          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Ringkasan Nilai Sales Order
            </h3>
            <div className="mt-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Jumlah Item / Unit</span>
                <span className="font-mono-tabular font-medium">
                  {detailSo.items.length} baris · {detailTotalQty} unit
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Subtotal Item</span>
                <span className="font-mono-tabular font-medium">
                  {formatRupiah(detailSo.subtotalAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">
                  {detailSo.voucherCode ? `Diskon (Voucher ${detailSo.voucherCode})` : 'Diskon (Rp)'}
                </span>
                <span className="font-mono-tabular font-medium text-[#1677FF]">
                  {detailSo.discountAmount > 0
                    ? `-${formatRupiah(detailSo.discountAmount)}`
                    : formatRupiah(0)}
                </span>
              </div>
              <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    Total Nilai SO
                  </span>
                  <span className="font-mono-tabular text-lg font-bold text-[#1677FF]">
                    {formatRupiah(detailSo.totalAmount)}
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
          {detailSo.status !== 'confirmed' &&
            detailSo.status !== 'invoiced' &&
            detailSo.status !== 'completed' && (
              <button
                type="button"
                onClick={() => handleOpenEditPage(detailSo)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Ubah SO</span>
              </button>
            )}
          {detailSo.status === 'pending' && (
            <button
              type="button"
              disabled={busyId === detailSo.id}
              onClick={async () => {
                setBusyId(detailSo.id);
                setFeedback(null);
                try {
                  const res = await apiFetch<{ salesOrder: SalesOrder }>(
                    `/api/sales-orders/${encodeURIComponent(detailSo.id)}`,
                    {
                      method: 'PATCH',
                      token: authToken,
                      body: JSON.stringify({ status: 'confirmed' }),
                    },
                  );
                  setFeedback({
                    type: 'success',
                    text: `Sales Order ${res.salesOrder.soNumber} berhasil disetujui (Confirmed).`,
                  });
                  await onRefresh();
                } catch (err) {
                  setFeedback({
                    type: 'error',
                    text: err instanceof Error ? err.message : 'Gagal menyetujui SO.',
                  });
                } finally {
                  setBusyId(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span>
                {busyId === detailSo.id ? 'Memproses...' : 'Approval (Setujui / Confirm)'}
              </span>
            </button>
          )}
          {!detailSo.linkedInvoiceNumber &&
            detailSo.status !== 'cancelled' &&
            detailSo.status !== 'pending' && (
              <button
                type="button"
                disabled={busyId === detailSo.id}
                onClick={() =>
                  onCreateInvoiceFromSo
                    ? onCreateInvoiceFromSo(detailSo.id)
                    : handleConvertToInvoice(detailSo)
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#52C41A] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>
                  {busyId === detailSo.id ? 'Memproses...' : 'Buat Faktur / Invoice'}
                </span>
              </button>
            )}
        </section>
      </div>
    );
  }

  // ── Dedicated Page: List Penjualan (SO) ──────────────────────────────────────
  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari no. SO (SO2026120001), pelanggan, produk, atau partner..."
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
              {businessLines.map((bl) => (
                <option key={bl.id} value={bl.key}>
                  {bl.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SalesOrderStatus)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status SO</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="invoiced">Sudah Invoice</option>
              <option value="completed">Selesai</option>
              <option value="cancelled">Dibatalkan</option>
            </select>

            <select
              value={sourceFilter}
              onChange={(e) =>
                setSourceFilter(e.target.value as 'all' | 'wordpress' | 'checkout' | 'manual')
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Source</option>
              <option value="wordpress">Auto Sync</option>
              <option value="checkout">Checkout</option>
              <option value="manual">Manual</option>
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleOpenCreatePage}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Buat Penjualan</span>
        </button>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedSalesOrders.length} dari {filteredSalesOrders.length} SO · Total aktif{' '}
          <span className="font-semibold text-[#1D2129] dark:text-white">
            {formatRupiah(metrics.totalValue)}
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

      {/* Sales Order Table */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedSalesOrders.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada Sales Order yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">No Sales Order</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Kode Pelanggan</th>
                  <th className="px-4 py-3 font-medium">Pelanggan</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedSalesOrders.map((so) => {
                  const isConfirmingDelete = confirmDeleteId === so.id;
                  const matchedCustomer = customerByEmail.get(so.customerEmail.toLowerCase());
                  const resolvedCustomerCode = so.customerCode || matchedCustomer?.userCode || '-';
                  const resolvedRoleLabel = matchedCustomer
                    ? USER_ROLE_LABELS[matchedCustomer.role]
                    : '-';
                  return (
                    <tr key={so.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenDetailPage(so)}
                          className="font-mono-tabular font-bold text-[#1677FF] hover:underline"
                        >
                          {so.soNumber}
                        </button>
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {formatDateShort(so.soDate)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 font-semibold text-[#1D2129] whitespace-nowrap dark:text-slate-200">
                        {resolvedCustomerCode}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">
                          {so.customerName}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          +{so.customerPhone}
                        </div>
                        {so.clientName && (
                          <div className="mt-0.5 text-[11px] font-medium text-[#1677FF] dark:text-blue-400">
                            Mempelai: {so.clientName}
                            {so.wpPostId ? ` · WP #${so.wpPostId}` : ''}
                          </div>
                        )}
                        {so.resellerName && (
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Reseller: {so.resellerName}
                            {so.resellerCode ? ` (${so.resellerCode})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {resolvedRoleLabel}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div
                          className={`font-medium ${
                            so.source === 'wordpress'
                              ? 'text-[#1677FF] dark:text-blue-400'
                              : so.source === 'checkout'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {so.source === 'wordpress'
                            ? 'Auto Sync'
                            : so.source === 'checkout'
                              ? 'Checkout'
                              : 'Manual'}
                        </div>
                        {so.wpPostId && (
                          <div className="font-mono-tabular text-[11px] text-slate-400">
                            #{so.wpPostId}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className={`font-medium ${SO_STATUS_COLORS[so.status]}`}>
                          {SO_STATUS_LABELS[so.status]}
                        </div>
                        {so.linkedInvoiceNumber && (
                          <button
                            type="button"
                            onClick={onNavigateToOrders}
                            className="font-mono-tabular text-[11px] text-[#1677FF] hover:underline"
                          >
                            {so.linkedInvoiceNumber}
                          </button>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === so.id}
                              onClick={() => handleDeleteSalesOrder(so)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#FF4D4F] text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                              title={`Konfirmasi hapus ${so.soNumber}`}
                              aria-label={`Konfirmasi hapus ${so.soNumber}`}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-500 hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                              title="Batal hapus"
                              aria-label="Batal hapus"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenDetailPage(so)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-600 transition-colors hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              title="Lihat Detail"
                              aria-label={`Lihat detail ${so.soNumber}`}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {so.status !== 'confirmed' &&
                              so.status !== 'invoiced' &&
                              so.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditPage(so)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-600 transition-colors hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                  title="Edit / Approval Sales Order"
                                  aria-label={`Edit ${so.soNumber}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                            {!so.linkedInvoiceNumber && so.status !== 'cancelled' && so.status !== 'pending' && (
                              <button
                                type="button"
                                disabled={busyId === so.id}
                                onClick={() =>
                                  onCreateInvoiceFromSo
                                    ? onCreateInvoiceFromSo(so.id)
                                    : handleConvertToInvoice(so)
                                }
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#52C41A] text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                                title="Buat Faktur / Invoice (lewat Tambah Invoice)"
                                aria-label={`Buat faktur invoice ${so.soNumber}`}
                              >
                                <FileCheck2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {so.status !== 'confirmed' &&
                              so.status !== 'invoiced' &&
                              so.status !== 'completed' && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSalesOrder(so)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-800 dark:hover:bg-red-950/40"
                                  title="Hapus Sales Order"
                                  aria-label={`Hapus ${so.soNumber}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                          </div>
                        )}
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
