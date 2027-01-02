import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  Pencil,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  CashBankAccount,
  InvoicePaymentRecord,
  InvoicePaymentStatus,
  PaymentSchemeType,
  PaymentStatus,
  PublicUser,
  SalesInvoice,
  UserRole,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export interface PaymentRouteState {
  view: 'list' | 'create' | 'detail';
  paymentId?: string;
}

interface PaymentSectionProps {
  mode: 'billing_list' | 'receive_payment';
  route: PaymentRouteState;
  authToken: string;
  currentUser: PublicUser;
  salesInvoices: SalesInvoice[];
  payments: InvoicePaymentRecord[];
  cashBankAccounts: CashBankAccount[];
  customers: PublicUser[];
  businessLines: BusinessLine[];
  onRefresh: () => Promise<void>;
  onNavigateRoute: (route: PaymentRouteState) => void;
}

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'Belum Lunas',
  submitted: 'Menunggu Verifikasi',
  dp: 'DP',
  cicil: 'Cicilan',
  paid: 'Lunas',
  refunded: 'Refund',
  void: 'Dibatalkan (Void)',
};

const PAYMENT_STATUS_COLORS: Record<PaymentStatus, string> = {
  unpaid: 'text-[#FAAD14]',
  submitted: 'text-[#1677FF]',
  dp: 'text-[#1677FF]',
  cicil: 'text-[#722ED1] dark:text-purple-400',
  paid: 'text-[#52C41A]',
  refunded: 'text-[#FF4D4F]',
  void: 'text-[#FF4D4F]',
};

const SCHEME_LABELS: Record<PaymentSchemeType, string> = {
  dp: 'DP (Uang Muka)',
  cicil: 'Cicilan',
  lunas: 'Pelunasan (Lunas)',
};

const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  partner_group: 'Partner Grup',
  partner: 'Partner',
  client: 'Client',
};

const DEFAULT_FALLBACK_METHODS = ['Transfer BCA', 'Transfer Mandiri', 'QRIS', 'Kas Tunai Kantor'];

const PAYMENT_RECORD_STATUS_LABELS: Record<InvoicePaymentStatus, string> = {
  pending: 'Pending',
  approved: 'Disetujui',
  rejected: 'Ditolak',
};

const PAYMENT_RECORD_STATUS_COLORS: Record<InvoicePaymentStatus, string> = {
  pending: 'text-[#FAAD14]',
  approved: 'text-[#52C41A]',
  rejected: 'text-[#FF4D4F]',
};

function getPaymentStatus(p: InvoicePaymentRecord): InvoicePaymentStatus {
  return p.status ?? 'approved';
}

function getInvoiceAmounts(inv: SalesInvoice) {
  const paid = Math.max(0, inv.paidAmount ?? (inv.paymentStatus === 'paid' ? inv.totalAmount : 0));
  const remaining = Math.max(0, inv.remainingAmount ?? inv.totalAmount - paid);
  return { paid, remaining };
}

export function PaymentSection({
  mode,
  route,
  authToken,
  currentUser,
  salesInvoices,
  payments,
  cashBankAccounts,
  customers,
  businessLines,
  onRefresh,
  onNavigateRoute,
}: PaymentSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  // List Tagihan filters
  const [billSearch, setBillSearch] = useState('');
  const [billLineFilter, setBillLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [billStatusFilter, setBillStatusFilter] = useState<'all' | 'unpaid' | 'dp' | 'cicil'>('all');
  const [billDateFrom, setBillDateFrom] = useState('');
  const [billDateTo, setBillDateTo] = useState('');
  const [billPageSize, setBillPageSize] = useState(10);

  // Terima Pembayaran filters
  const [paySearch, setPaySearch] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState<'all' | InvoicePaymentStatus>('all');
  const [payTypeFilter, setPayTypeFilter] = useState<'all' | PaymentSchemeType>('all');
  const [payMethodFilter, setPayMethodFilter] = useState<'all' | string>('all');
  const [payDateFrom, setPayDateFrom] = useState('');
  const [payDateTo, setPayDateTo] = useState('');
  const [payPageSize, setPayPageSize] = useState(10);

  // Edit / Approval / Reject state for pending payments
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editType, setEditType] = useState<PaymentSchemeType>('lunas');
  const [editMethod, setEditMethod] = useState('');
  const [editAmount, setEditAmount] = useState<number>(0);
  const [editNotes, setEditNotes] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [approveSendWa, setApproveSendWa] = useState(true);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const canValidatePayment = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  const dashboardAccounts = useMemo(
    () => cashBankAccounts.filter((acc) => acc.isActive && acc.showInDashboard),
    [cashBankAccounts],
  );

  const dashboardMethodOptions = useMemo(() => {
    if (dashboardAccounts.length > 0) {
      return dashboardAccounts.map((acc) => acc.name);
    }
    return DEFAULT_FALLBACK_METHODS;
  }, [dashboardAccounts]);

  const filterMethodOptions = useMemo(() => {
    const set = new Set<string>([
      ...cashBankAccounts.map((acc) => acc.name),
      ...payments.map((p) => p.paymentMethod),
    ]);
    return Array.from(set).filter(Boolean);
  }, [cashBankAccounts, payments]);

  const canEditTransactionDate = currentUser.role === 'super_admin';

  // Form state for Terima Pembayaran -> Create
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentType, setPaymentType] = useState<PaymentSchemeType>('dp');
  const [paymentMethod, setPaymentMethod] = useState(
    () => dashboardMethodOptions[0] || DEFAULT_FALLBACK_METHODS[0],
  );
  const [amountInput, setAmountInput] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [sendWhatsapp, setSendWhatsapp] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Invoice Picker Modal state
  const [invoicePickerOpen, setInvoicePickerOpen] = useState(false);
  const [invoicePickerSearch, setInvoicePickerSearch] = useState('');
  const [methodDropdownOpen, setMethodDropdownOpen] = useState(false);
  const methodDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!methodDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (methodDropdownRef.current && !methodDropdownRef.current.contains(e.target as Node)) {
        setMethodDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [methodDropdownOpen]);

  // Lock background page scroll whenever modal is open
  useEffect(() => {
    if (!invoicePickerOpen) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [invoicePickerOpen]);

  const customerByEmail = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of customers) {
      map.set(u.email.toLowerCase(), u);
    }
    return map;
  }, [customers]);

  // Invoices with outstanding balance (Belum Lunas, Cicilan, DP)
  const outstandingInvoices = useMemo(
    () =>
      salesInvoices.filter((inv) => {
        if (
          inv.paymentStatus === 'paid' ||
          inv.paymentStatus === 'refunded' ||
          inv.paymentStatus === 'void'
        ) {
          return false;
        }
        const { remaining } = getInvoiceAmounts(inv);
        return remaining > 0;
      }),
    [salesInvoices],
  );

  const selectedInvoice = useMemo(
    () => outstandingInvoices.find((inv) => inv.id === selectedInvoiceId) || null,
    [outstandingInvoices, selectedInvoiceId],
  );

  useEffect(() => {
    if (mode !== 'receive_payment' || route.view !== 'create') return;
    setSelectedInvoiceId('');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setPaymentType('dp');
    setPaymentMethod(dashboardMethodOptions[0] || DEFAULT_FALLBACK_METHODS[0]);
    setAmountInput(0);
    setNotes('');
    setSendWhatsapp(true);
    setFormError('');
  }, [mode, route.view, dashboardMethodOptions]);

  // ── Mode 1: List Tagihan (Read-Only, ZERO Actions) ─────────────────────────
  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return outstandingInvoices.filter((inv) => {
      const matchLine = billLineFilter === 'all' || inv.businessLineKey === billLineFilter;
      const matchStatus =
        billStatusFilter === 'all' ||
        (billStatusFilter === 'unpaid' &&
          (inv.paymentStatus === 'unpaid' || inv.paymentStatus === 'submitted')) ||
        inv.paymentStatus === billStatusFilter;
      const matchFrom = !billDateFrom || inv.invoiceDate >= billDateFrom;
      const matchTo = !billDateTo || inv.invoiceDate <= billDateTo;
      const matchedCust = customerByEmail.get(inv.customerEmail.toLowerCase());
      const roleLabel = matchedCust ? USER_ROLE_LABELS[matchedCust.role] : '';
      const matchSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.soNumber.toLowerCase().includes(q) ||
        (inv.customerCode || '').toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerEmail.toLowerCase().includes(q) ||
        roleLabel.toLowerCase().includes(q);
      return matchLine && matchStatus && matchFrom && matchTo && matchSearch;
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
  }, [
    outstandingInvoices,
    billSearch,
    billLineFilter,
    billStatusFilter,
    billDateFrom,
    billDateTo,
    customerByEmail,
  ]);

  const displayedBills = useMemo(
    () => filteredBills.slice(0, billPageSize),
    [filteredBills, billPageSize],
  );

  const billTotals = useMemo(() => {
    let totalTagihan = 0;
    let totalMasuk = 0;
    let totalSisa = 0;
    for (const inv of filteredBills) {
      const { paid, remaining } = getInvoiceAmounts(inv);
      totalTagihan += inv.totalAmount;
      totalMasuk += paid;
      totalSisa += remaining;
    }
    return { totalTagihan, totalMasuk, totalSisa };
  }, [filteredBills]);

  // ── Mode 2: Terima Pembayaran helpers ──────────────────────────────────────
  const filteredPickerInvoices = useMemo(() => {
    const q = invoicePickerSearch.trim().toLowerCase();
    return outstandingInvoices.filter((inv) => {
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.soNumber.toLowerCase().includes(q) ||
        (inv.customerCode || '').toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerEmail.toLowerCase().includes(q)
      );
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
  }, [outstandingInvoices, invoicePickerSearch]);

  const pendingPaymentsCount = useMemo(
    () => payments.filter((p) => getPaymentStatus(p) === 'pending').length,
    [payments],
  );

  const filteredPayments = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    return payments.filter((p) => {
      const status = getPaymentStatus(p);
      const matchStatus = payStatusFilter === 'all' || status === payStatusFilter;
      const matchType = payTypeFilter === 'all' || p.paymentType === payTypeFilter;
      const matchMethod = payMethodFilter === 'all' || p.paymentMethod === payMethodFilter;
      const matchFrom = !payDateFrom || p.paymentDate >= payDateFrom;
      const matchTo = !payDateTo || p.paymentDate <= payDateTo;
      const matchSearch =
        !q ||
        p.paymentNumber.toLowerCase().includes(q) ||
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.soNumber.toLowerCase().includes(q) ||
        (p.customerCode || '').toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q);
      return matchStatus && matchType && matchMethod && matchFrom && matchTo && matchSearch;
    }).sort((a, b) =>
      compareNewestFirst(
        a.paymentDate,
        b.paymentDate,
        a.createdAt,
        b.createdAt,
        a.paymentNumber,
        b.paymentNumber,
      ),
    );
  }, [payments, paySearch, payStatusFilter, payTypeFilter, payMethodFilter, payDateFrom, payDateTo]);

  const displayedPayments = useMemo(
    () => filteredPayments.slice(0, payPageSize),
    [filteredPayments, payPageSize],
  );

  const totalReceivedFiltered = useMemo(
    () =>
      filteredPayments
        .filter((p) => getPaymentStatus(p) === 'approved')
        .reduce((s, p) => s + p.amount, 0),
    [filteredPayments],
  );

  const detailPayment = useMemo(() => {
    if (mode !== 'receive_payment' || route.view !== 'detail' || !route.paymentId) return null;
    return payments.find((p) => p.id === route.paymentId) || null;
  }, [mode, route.view, route.paymentId, payments]);

  useEffect(() => {
    setEditingPaymentId(null);
    setEditError('');
    setRejectOpen(false);
    setRejectReason('');
    setRejectError('');
    setApproveSendWa(true);
  }, [route.view, route.paymentId]);

  function handleSelectInvoiceForPayment(inv: SalesInvoice) {
    const { paid, remaining } = getInvoiceAmounts(inv);
    setSelectedInvoiceId(inv.id);
    const defaultType: PaymentSchemeType = paid > 0 ? 'cicil' : 'dp';
    setPaymentType(defaultType);
    setAmountInput(defaultType === 'dp' ? Math.round(remaining * 0.5) : remaining);
    setInvoicePickerOpen(false);
    setFormError('');
  }

  function handlePaymentTypeChange(nextType: PaymentSchemeType) {
    setPaymentType(nextType);
    if (!selectedInvoice) return;
    const { remaining } = getInvoiceAmounts(selectedInvoice);
    if (nextType === 'lunas') {
      setAmountInput(remaining);
    } else if (nextType === 'dp' && amountInput >= remaining) {
      setAmountInput(Math.round(remaining * 0.5));
    } else if (nextType === 'cicil' && amountInput <= 0) {
      setAmountInput(Math.round(remaining * 0.5));
    }
  }

  async function handleSubmitPayment(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!selectedInvoice) {
      setFormError('Pilih faktur tagihan terlebih dahulu.');
      return;
    }
    const { remaining } = getInvoiceAmounts(selectedInvoice);
    const effectiveAmount = paymentType === 'lunas' ? remaining : Math.round(amountInput || 0);
    if (effectiveAmount <= 0) {
      setFormError('Nominal pembayaran harus lebih dari Rp 0.');
      return;
    }
    if (effectiveAmount > remaining) {
      setFormError(`Nominal tidak boleh melebihi sisa tagihan (${formatRupiah(remaining)}).`);
      return;
    }

    const ok = await confirm({
      title: 'Konfirmasi Simpan Pembayaran',
      message: `Simpan penerimaan pembayaran sebesar ${formatRupiah(effectiveAmount)} untuk faktur ${selectedInvoice.invoiceNumber}?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await apiFetch<{
        payment: InvoicePaymentRecord;
        salesInvoice: SalesInvoice;
      }>('/api/payments', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          invoiceId: selectedInvoice.id,
          paymentDate: canEditTransactionDate ? paymentDate : new Date().toISOString().slice(0, 10),
          paymentType,
          paymentMethod,
          amount: effectiveAmount,
          notes,
          sendWhatsapp,
        }),
      });
      const savedMsg = `Pembayaran ${res.payment.paymentNumber} sebesar ${formatRupiah(res.payment.amount)} untuk ${res.payment.invoiceNumber} berhasil dicatat.`;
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
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan penerimaan pembayaran.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePayment(p: InvoicePaymentRecord) {
    const ok = await confirm({
      title: 'Konfirmasi Hapus Penerimaan Pembayaran',
      message: `Batalkan/hapus penerimaan pembayaran ${p.paymentNumber} sebesar ${formatRupiah(p.amount)}? Saldo tagihan ${p.invoiceNumber} akan diperbarui.`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Tidak',
      variant: 'delete',
    });
    if (!ok) return;
    setBusyId(p.id);
    setConfirmDeleteId(null);
    setFeedback(null);
    try {
      await apiFetch(`/api/payments/${encodeURIComponent(p.id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      const deletedMsg = `Penerimaan ${p.paymentNumber} dibatalkan dan saldo tagihan ${p.invoiceNumber} diperbarui.`;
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
        text: err instanceof Error ? err.message : 'Gagal membatalkan penerimaan pembayaran.',
      });
    } finally {
      setBusyId(null);
    }
  }

  function startEditPayment(p: InvoicePaymentRecord) {
    setEditingPaymentId(p.id);
    setEditDate(p.paymentDate);
    setEditType(p.paymentType);
    setEditMethod(p.paymentMethod);
    setEditAmount(p.amount);
    setEditNotes(p.notes || '');
    setEditError('');
    setRejectOpen(false);
  }

  async function handleSaveEditPayment(e: FormEvent, p: InvoicePaymentRecord) {
    e.preventDefault();
    setEditError('');
    const roundedAmount = Math.round(editAmount || 0);
    if (roundedAmount <= 0) {
      setEditError('Nominal pembayaran harus lebih dari Rp 0.');
      return;
    }
    setEditSaving(true);
    try {
      await apiFetch(`/api/payments/${encodeURIComponent(p.id)}`, {
        method: 'PUT',
        token: authToken,
        body: JSON.stringify({
          paymentDate: editDate,
          paymentType: editType,
          paymentMethod: editMethod,
          amount: roundedAmount,
          notes: editNotes,
        }),
      });
      await onRefresh();
      setEditingPaymentId(null);
      setFeedback({
        type: 'success',
        text: `Data pembayaran ${p.paymentNumber} diperbarui. Silakan lanjutkan Approval jika sudah sesuai.`,
      });
    } catch (err) {
      loading.stop();
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui data pembayaran.');
    } finally {
      setEditSaving(false);
    }
  }

  async function handleApprovePayment(p: InvoicePaymentRecord) {
    const ok = await confirm({
      title: 'Konfirmasi Approval Pembayaran',
      message: `Setujui pembayaran ${p.paymentNumber} sebesar ${formatRupiah(p.amount)} untuk invoice ${p.invoiceNumber}? Saldo tagihan, status order, dan laporan keuangan akan diperbarui.`,
      confirmLabel: 'Ya, Setujui',
      cancelLabel: 'Batal',
      variant: 'save',
    });
    if (!ok) return;
    setBusyId(p.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/payments/${encodeURIComponent(p.id)}/approve`, {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({ sendWhatsapp: approveSendWa }),
      });
      const msg = `Pembayaran ${p.paymentNumber} (${formatRupiah(p.amount)}) telah disetujui.`;
      await onRefresh();
      setEditingPaymentId(null);
      setRejectOpen(false);
      setFeedback({ type: 'success', text: msg });
      await showAlert({
        title: 'Pembayaran Disetujui',
        message: msg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyetujui pembayaran.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectPayment(p: InvoicePaymentRecord) {
    const cleanReason = rejectReason.trim();
    if (!cleanReason) {
      setRejectError('Isi alasan penolakan agar pelanggan mengetahui perbaikannya.');
      return;
    }
    setRejectError('');
    setBusyId(p.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/payments/${encodeURIComponent(p.id)}/reject`, {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({ reason: cleanReason }),
      });
      const msg = `Pembayaran ${p.paymentNumber} ditolak. Status tagihan ${p.invoiceNumber} telah diperbarui.`;
      await onRefresh();
      setRejectOpen(false);
      setRejectReason('');
      setEditingPaymentId(null);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      loading.stop();
      setRejectError(err instanceof Error ? err.message : 'Gagal menolak pembayaran.');
    } finally {
      setBusyId(null);
    }
  }

  // ── Render: LIST TAGIHAN (Strictly Read-Only, No Actions) ──────────────────
  if (mode === 'billing_list') {
    return (
      <div className="space-y-4">
        <PageFilterBar
          searchQuery={billSearch}
          onSearchChange={setBillSearch}
          searchPlaceholder="Cari no. invoice (IN2026120001), no. SO, kode pelanggan, nama, atau role..."
          dateFrom={billDateFrom}
          dateTo={billDateTo}
          onDateFromChange={setBillDateFrom}
          onDateToChange={setBillDateTo}
          pageSize={billPageSize}
          onPageSizeChange={setBillPageSize}
          filters={
            <>
              <select
                value={billLineFilter}
                onChange={(e) => setBillLineFilter(e.target.value as 'all' | BusinessLineKey)}
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">Semua Market Bisnis</option>
                {businessLines.map((bl) => (
                  <option key={bl.id} value={bl.key}>
                    {bl.name}
                  </option>
                ))}
              </select>

              <select
                value={billStatusFilter}
                onChange={(e) =>
                  setBillStatusFilter(e.target.value as 'all' | 'unpaid' | 'dp' | 'cicil')
                }
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">Semua Tagihan Aktif (Belum Lunas / DP / Cicilan)</option>
                <option value="unpaid">Belum Lunas</option>
                <option value="dp">DP</option>
                <option value="cicil">Cicilan</option>
              </select>
            </>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Menampilkan daftar faktur aktif yang masih memiliki sisa tagihan (Belum Lunas, DP, atau Cicilan).
          </div>
          <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
            {displayedBills.length} dari {filteredBills.length} faktur · Total Tagihan{' '}
            <span className="font-semibold text-[#1D2129] dark:text-white">
              {formatRupiah(billTotals.totalTagihan)}
            </span>{' '}
            · Sisa{' '}
            <span className="font-semibold text-[#FAAD14]">
              {formatRupiah(billTotals.totalSisa)}
            </span>
          </div>
        </div>

        {/* Read-Only Table — NO Aksi column & NO interactive actions */}
        <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
          {displayedBills.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada tagihan aktif. Seluruh faktur sudah lunas atau belum ada faktur yang diterbitkan.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">No Invoice</th>
                    <th className="px-4 py-3 font-medium">Tanggal</th>
                    <th className="px-4 py-3 font-medium">Jatuh Tempo</th>
                    <th className="px-4 py-3 font-medium">No Sales Order</th>
                    <th className="px-4 py-3 font-medium">Pelanggan</th>
                    <th className="px-4 py-3 font-medium">Role</th>
                    <th className="px-4 py-3 text-right font-medium">Total Tagihan</th>
                    <th className="px-4 py-3 text-right font-medium">Sudah Dibayar</th>
                    <th className="px-4 py-3 text-right font-medium">Sisa Tagihan</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                  {displayedBills.map((inv) => {
                    const { paid, remaining } = getInvoiceAmounts(inv);
                    const matchedCustomer = customerByEmail.get(inv.customerEmail.toLowerCase());
                    const resolvedRoleLabel = matchedCustomer
                      ? USER_ROLE_LABELS[matchedCustomer.role]
                      : '-';
                    return (
                      <tr key={inv.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                        <td className="font-mono-tabular px-5 py-3 font-bold whitespace-nowrap text-[#1D2129] dark:text-white">
                          {inv.invoiceNumber}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatDateShort(inv.invoiceDate)}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatDateShort(inv.dueDate)}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {inv.soNumber}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {inv.customerName}
                          </div>
                          <div className="font-mono-tabular text-[11px] text-slate-400">
                            {inv.customerCode || matchedCustomer?.userCode || '-'} · +
                            {inv.customerPhone}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {resolvedRoleLabel}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {formatRupiah(inv.totalAmount)}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap text-[#52C41A]">
                          {formatRupiah(paid)}
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap text-[#FAAD14]">
                          {formatRupiah(remaining)}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${PAYMENT_STATUS_COLORS[inv.paymentStatus]}`}
                          >
                            {PAYMENT_STATUS_LABELS[inv.paymentStatus]}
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
      </div>
    );
  }

  // ── Render: TERIMA PEMBAYARAN -> CREATE FORM ───────────────────────────────
  if (route.view === 'create') {
    const invAmounts = selectedInvoice ? getInvoiceAmounts(selectedInvoice) : { paid: 0, remaining: 0 };
    const effectiveAmount =
      paymentType === 'lunas' ? invAmounts.remaining : Math.max(0, Math.round(amountInput || 0));
    const remainingAfter = Math.max(0, invAmounts.remaining - effectiveAmount);
    const resultingStatusLabel = !selectedInvoice
      ? '-'
      : remainingAfter === 0 && effectiveAmount > 0
      ? 'Lunas'
      : paymentType === 'dp'
      ? 'DP'
      : 'Cicilan';

    const matchedCust = selectedInvoice
      ? customerByEmail.get(selectedInvoice.customerEmail.toLowerCase())
      : undefined;
    const customerRoleLabel = matchedCust ? USER_ROLE_LABELS[matchedCust.role] : '-';
    const previewYm = paymentDate
      ? `${paymentDate.slice(0, 4)}${paymentDate.slice(5, 7)}`
      : `${new Date().getFullYear()}${String(new Date().getMonth() + 1).padStart(2, '0')}`;

    return (
      <div className="space-y-5">
        <form onSubmit={handleSubmitPayment} className="space-y-5">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          {/* Card 1: Pilih Faktur & Metadata Penerimaan */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Faktur Tagihan &amp; Detail Penerimaan Pembayaran
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Ambil Data Faktur / Tagihan
                </label>
                <div className="relative mt-1.5 flex items-center">
                  <input
                    type="text"
                    readOnly
                    value={
                      selectedInvoice
                        ? `${selectedInvoice.invoiceNumber} — ${selectedInvoice.customerName} (Sisa ${formatRupiah(invAmounts.remaining)})`
                        : ''
                    }
                    onClick={() => {
                      setInvoicePickerSearch('');
                      setInvoicePickerOpen(true);
                    }}
                    placeholder="Klik ikon cari untuk pilih faktur tagihan..."
                    className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-2 pr-10 pl-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setInvoicePickerSearch('');
                      setInvoicePickerOpen(true);
                    }}
                    title="Cari faktur tagihan"
                    aria-label="Cari faktur tagihan"
                    className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {outstandingInvoices.length > 0
                    ? `${outstandingInvoices.length} faktur aktif siap menerima pembayaran.`
                    : 'Tidak ada faktur dengan sisa tagihan saat ini.'}
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  No. Pembayaran
                </label>
                <input
                  type="text"
                  readOnly
                  value={`Otomatis (PAY${previewYm}...)`}
                  className="font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tanggal Bayar
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  disabled={!canEditTransactionDate}
                  readOnly={!canEditTransactionDate}
                  onChange={(e) => {
                    if (!canEditTransactionDate) return;
                    setPaymentDate(e.target.value);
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

              <div ref={methodDropdownRef} className="relative sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Metode Pembayaran (Kas &amp; Bank)
                </label>
                {(() => {
                  const selectedAccount = dashboardAccounts.find((a) => a.name === paymentMethod);
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setMethodDropdownOpen((o) => !o)}
                        aria-expanded={methodDropdownOpen}
                        className="mt-1.5 flex w-full items-center justify-between gap-2 rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-left text-xs transition-colors hover:border-[#1677FF] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <BankLogoBadge
                            bankLogoSlug={selectedAccount?.bankLogoSlug}
                            bankName={selectedAccount?.bankName || paymentMethod}
                            accountType={selectedAccount?.accountType}
                            size="sm"
                          />
                          <span className="truncate font-medium text-[#1D2129] dark:text-white">
                            {paymentMethod}
                          </span>
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                            methodDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>

                      {methodDropdownOpen && (
                        <div className="absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                          {dashboardAccounts.length > 0
                            ? dashboardAccounts.map((acc) => {
                                const selected = paymentMethod === acc.name;
                                return (
                                  <button
                                    key={acc.id}
                                    type="button"
                                    onClick={() => {
                                      setPaymentMethod(acc.name);
                                      setMethodDropdownOpen(false);
                                    }}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                      selected
                                        ? 'bg-[#E6F4FF] font-semibold text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                        : 'text-[#1D2129] hover:bg-[#F5F6F8] dark:text-slate-200 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <BankLogoBadge
                                        bankLogoSlug={acc.bankLogoSlug}
                                        bankName={acc.bankName}
                                        accountType={acc.accountType}
                                        size="sm"
                                      />
                                      <span className="min-w-0">
                                        <span className="block truncate font-medium">{acc.name}</span>
                                        <span className="font-mono-tabular block truncate text-[11px] font-normal text-slate-500">
                                          {acc.bankName}
                                          {acc.accountNumber && acc.accountNumber !== '-'
                                            ? ` · ${acc.accountNumber}`
                                            : ''}
                                        </span>
                                      </span>
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                  </button>
                                );
                              })
                            : dashboardMethodOptions.map((m) => {
                                const selected = paymentMethod === m;
                                return (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => {
                                      setPaymentMethod(m);
                                      setMethodDropdownOpen(false);
                                    }}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                      selected
                                        ? 'bg-[#E6F4FF] font-semibold text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                        : 'text-[#1D2129] hover:bg-[#F5F6F8] dark:text-slate-200 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <BankLogoBadge bankName={m} size="sm" />
                                      <span className="truncate">{m}</span>
                                    </span>
                                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                  </button>
                                );
                              })}
                        </div>
                      )}

                      {selectedAccount && (
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {selectedAccount.bankName}
                          {selectedAccount.accountNumber && selectedAccount.accountNumber !== '-'
                            ? ` · ${selectedAccount.accountNumber}`
                            : ''}{' '}
                          ({selectedAccount.accountHolder})
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          </section>

          {/* Card 2: Rincian Faktur & Saldo Tagihan */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Informasi Tagihan &amp; Pelanggan
            </h2>

            {!selectedInvoice ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Silakan pilih Faktur / Invoice di atas untuk memuat informasi pelanggan, total tagihan, dan sisa pembayaran.
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-4">
                <div>
                  <div className="text-[11px] text-slate-400">No Invoice &amp; SO</div>
                  <div className="font-mono-tabular mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {selectedInvoice.invoiceNumber} · {selectedInvoice.soNumber}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Pelanggan &amp; Role</div>
                  <div className="mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {selectedInvoice.customerName}{' '}
                    <span className="font-normal text-slate-400">({customerRoleLabel})</span>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Total Tagihan</div>
                  <div className="font-mono-tabular mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {formatRupiah(selectedInvoice.totalAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Sudah Dibayar / Sisa Tagihan</div>
                  <div className="font-mono-tabular mt-0.5 font-semibold">
                    <span className="text-[#52C41A]">{formatRupiah(invAmounts.paid)}</span>
                    <span className="mx-1.5 text-slate-300">/</span>
                    <span className="text-[#FAAD14]">{formatRupiah(invAmounts.remaining)}</span>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Card 3: Skema & Nominal Pembayaran */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Skema &amp; Nominal Pembayaran Masuk
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Jenis Pembayaran
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(['dp', 'cicil', 'lunas'] as PaymentSchemeType[]).map((scheme) => (
                    <button
                      key={scheme}
                      type="button"
                      onClick={() => handlePaymentTypeChange(scheme)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        paymentType === scheme
                          ? 'border-[#1677FF] bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                          : 'border-[#E6E8EC] bg-white text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {scheme === 'dp' ? 'DP' : scheme === 'cicil' ? 'Cicilan' : 'Pelunasan'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nominal Pembayaran (Rp)
                </label>
                <input
                  type="number"
                  min={1}
                  max={invAmounts.remaining || undefined}
                  step={1}
                  readOnly={paymentType === 'lunas'}
                  value={effectiveAmount || ''}
                  onChange={(e) => setAmountInput(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="Masukkan nominal pembayaran..."
                  className={`font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] px-3 py-2 text-xs font-semibold focus:border-[#1677FF] focus:outline-none dark:border-slate-700 ${
                    paymentType === 'lunas'
                      ? 'bg-[#F5F6F8] text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      : 'bg-white dark:bg-slate-800'
                  }`}
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Status Setelah Bayar
                </label>
                <input
                  type="text"
                  readOnly
                  value={resultingStatusLabel}
                  className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-bold text-[#1677FF] dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </section>

          {/* Bottom Split Row */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="space-y-3 rounded-xl border border-[#E6E8EC] bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <label className="block text-sm font-semibold text-[#1D2129] dark:text-white">
                Catatan / Referensi Bukti Transfer
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Mutasi masuk BCA tgl 27 Des a.n. Raka Putra, DP tahap 1..."
                className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={sendWhatsapp}
                  onChange={(e) => setSendWhatsapp(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
                <span>Kirim pemberitahuan pembayaran diterima via WhatsApp (Fonnte)</span>
              </label>
            </section>

            <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="border-b border-[#E6E8EC] pb-3 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
                Ringkasan Penerimaan Pembayaran
              </h2>
              <div className="mt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Sisa Tagihan Awal</span>
                  <span className="font-mono-tabular font-medium">
                    {formatRupiah(invAmounts.remaining)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Nominal Diterima Sekarang</span>
                  <span className="font-mono-tabular font-semibold text-[#52C41A]">
                    {formatRupiah(effectiveAmount)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Status Faktur Menjadi</span>
                  <span className="font-semibold text-[#1677FF]">{resultingStatusLabel}</span>
                </div>
                <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#1D2129] dark:text-white">
                      Sisa Tagihan Akhir
                    </span>
                    <span className="font-mono-tabular text-lg font-bold text-[#FAAD14]">
                      {formatRupiah(remainingAfter)}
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
              onClick={() => onNavigateRoute({ view: 'list' })}
              className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !selectedInvoice}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Banknote className="h-3.5 w-3.5" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Penerimaan Pembayaran'}</span>
            </button>
          </section>
        </form>

        {/* Invoice Picker Modal */}
        {invoicePickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Pilih Faktur Tagihan"
            onClick={() => setInvoicePickerOpen(false)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    Pilih Faktur Tagihan (Belum Lunas / DP / Cicilan)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pilih faktur yang masih memiliki sisa tagihan untuk dicatat pembayarannya
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInvoicePickerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="Tutup popup faktur"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="border-b border-[#E6E8EC] bg-[#FAFAFB] px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    value={invoicePickerSearch}
                    onChange={(e) => setInvoicePickerSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setInvoicePickerOpen(false);
                      else if (e.key === 'Enter') e.preventDefault();
                    }}
                    placeholder="Cari no. invoice (IN2026120001), no. SO, kode pelanggan, atau nama pelanggan..."
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pr-3 pl-8 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto">
                {filteredPickerInvoices.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Tidak ada faktur aktif yang masih memiliki sisa tagihan.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">No Invoice</th>
                        <th className="px-4 py-2.5 font-medium">Pelanggan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Total</th>
                        <th className="px-4 py-2.5 text-right font-medium">Sisa Tagihan</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                      {filteredPickerInvoices.map((inv) => {
                        const { remaining } = getInvoiceAmounts(inv);
                        return (
                          <tr
                            key={inv.id}
                            onClick={() => handleSelectInvoiceForPayment(inv)}
                            className="cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50"
                          >
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="font-mono-tabular font-bold text-[#1677FF]">
                                {inv.invoiceNumber}
                              </div>
                              <div className="font-mono-tabular text-[11px] text-slate-400">
                                {inv.soNumber}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#1D2129] dark:text-white">
                                {inv.customerName}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {inv.customerCode || '-'} · +{inv.customerPhone}
                              </div>
                            </td>
                            <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {formatRupiah(inv.totalAmount)}
                            </td>
                            <td className="font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap text-[#FAAD14]">
                              {formatRupiah(remaining)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`font-semibold ${PAYMENT_STATUS_COLORS[inv.paymentStatus]}`}
                              >
                                {PAYMENT_STATUS_LABELS[inv.paymentStatus]}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectInvoiceForPayment(inv);
                                }}
                                className="rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                              >
                                Pilih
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

  // ── Render: TERIMA PEMBAYARAN -> DETAIL KWITANSI & VALIDASI ────────────────
  if (route.view === 'detail' && detailPayment) {
    const detailStatus = getPaymentStatus(detailPayment);
    const isPending = detailStatus === 'pending';
    const isEditing = editingPaymentId === detailPayment.id;
    const linkedInvoice = salesInvoices.find(
      (inv) =>
        inv.id === detailPayment.invoiceId ||
        inv.invoiceNumber.toUpperCase() === detailPayment.invoiceNumber.toUpperCase(),
    );
    const invAmounts = linkedInvoice ? getInvoiceAmounts(linkedInvoice) : null;
    const resolvedProof = resolveMediaUrl(detailPayment.proofUrl);
    const safeProofUrl =
      resolvedProof && isSafeMediaUrl(resolvedProof)
        ? resolvedProof
        : undefined;
    const isPdfProof = safeProofUrl ? /\.pdf($|\?)/i.test(safeProofUrl) : false;

    return (
      <div className="space-y-5">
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

        {/* Top Receipt Header (Info Only) */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-4 sm:gap-6">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Nomor Penerimaan
              </div>
              <div className="font-mono-tabular mt-0.5 text-base font-bold text-[#1D2129] dark:text-white">
                {detailPayment.paymentNumber}
              </div>
            </div>
            <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Tanggal Pembayaran
              </div>
              <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {formatDateShort(detailPayment.paymentDate)}
              </div>
            </div>
            <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Metode Bayar
              </div>
              <div className="mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {detailPayment.paymentMethod}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 text-left sm:text-right">
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Status Validasi
              </div>
              <div
                className={`mt-0.5 inline-flex items-center gap-1 text-xs font-bold ${PAYMENT_RECORD_STATUS_COLORS[detailStatus]}`}
              >
                {detailStatus === 'approved' ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : detailStatus === 'rejected' ? (
                  <XCircle className="h-3.5 w-3.5" />
                ) : (
                  <Clock className="h-3.5 w-3.5" />
                )}
                <span>{PAYMENT_RECORD_STATUS_LABELS[detailStatus]}</span>
              </div>
            </div>
            <span className="hidden h-8 w-px bg-[#E6E8EC] sm:inline-block dark:bg-slate-800" />
            <div>
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Jenis Pembayaran
              </div>
              <div className="mt-0.5 text-xs font-bold text-[#1677FF]">
                {SCHEME_LABELS[detailPayment.paymentType]}
              </div>
            </div>
          </div>
        </section>

        {isPending && (
          <div className="no-print rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
            Pembayaran ini berstatus <strong>Pending</strong> dan belum masuk ke saldo kas atau laporan keuangan. Periksa kesesuaian nominal pada bukti transfer; klik <strong>Edit</strong> bila perlu koreksi, lalu klik <strong>Approval / Setujui</strong>.
          </div>
        )}

        {detailStatus === 'rejected' && detailPayment.rejectionReason && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            <strong>Alasan Penolakan:</strong> {detailPayment.rejectionReason}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 text-xs lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
                Informasi Pelanggan &amp; Referensi Faktur
              </h3>
              <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] text-slate-400">Pelanggan</div>
                  <div className="mt-0.5 font-semibold text-[#1D2129] dark:text-white">
                    {detailPayment.customerCode ? `${detailPayment.customerCode} · ` : ''}
                    {detailPayment.customerName}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">No Invoice / SO</div>
                  <div className="font-mono-tabular mt-0.5 font-semibold text-[#1677FF]">
                    {detailPayment.invoiceNumber} · {detailPayment.soNumber}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Email &amp; WhatsApp</div>
                  <div className="mt-0.5 text-slate-600 dark:text-slate-300">
                    {detailPayment.customerEmail} · +{detailPayment.customerPhone}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">
                    {isPending ? 'Diajukan Oleh' : 'Diterima / Disetujui Oleh'}
                  </div>
                  <div className="mt-0.5 font-medium text-slate-700 dark:text-slate-200">
                    {detailPayment.approvedBy || detailPayment.submittedBy || detailPayment.receivedBy}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[11px] text-slate-400">Catatan Pembayaran</div>
                  <div className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-300">
                    {detailPayment.notes || 'Tidak ada catatan tambahan.'}
                  </div>
                </div>
              </div>
            </section>

            {/* Inline Edit Form for Pending Payment */}
            {isEditing && isPending && canValidatePayment && (
              <form
                onSubmit={(e) => void handleSaveEditPayment(e, detailPayment)}
                className="no-print space-y-4 rounded-xl border border-[#1677FF]/40 bg-[#F8FBFF] p-5 dark:border-blue-800/60 dark:bg-blue-950/20"
              >
                <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-2.5 dark:border-slate-700">
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    Koreksi Data Pembayaran Pending
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingPaymentId(null)}
                    className="rounded p-1 text-slate-400 hover:bg-black/5 hover:text-slate-600"
                    aria-label="Tutup form edit"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {editError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    {editError}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Nominal Transfer Valid (Rp)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={invAmounts?.remaining || undefined}
                      value={editAmount || ''}
                      onChange={(e) => setEditAmount(Math.max(0, Number(e.target.value) || 0))}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-semibold focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Tanggal Bayar
                    </label>
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Jenis Pembayaran
                    </label>
                    <select
                      value={editType}
                      onChange={(e) => setEditType(e.target.value as PaymentSchemeType)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option value="lunas">Pelunasan (Lunas)</option>
                      <option value="dp">DP (Uang Muka)</option>
                      <option value="cicil">Cicilan</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Metode Bayar (Kas &amp; Bank)
                    </label>
                    <select
                      value={editMethod}
                      onChange={(e) => setEditMethod(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    >
                      {!filterMethodOptions.includes(editMethod) && editMethod && (
                        <option value={editMethod}>{editMethod}</option>
                      )}
                      {filterMethodOptions.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Catatan Validasi / Referensi Mutasi
                    </label>
                    <textarea
                      rows={2}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPaymentId(null)}
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{editSaving ? 'Menyimpan...' : 'Simpan Koreksi'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Inline Reject Form */}
            {rejectOpen && isPending && canValidatePayment && (
              <div className="no-print space-y-3 rounded-xl border border-red-200 bg-red-50/70 p-5 dark:border-red-900/60 dark:bg-red-950/25">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-red-700 dark:text-red-300">
                    Tolak Bukti Pembayaran
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setRejectOpen(false);
                      setRejectError('');
                    }}
                    className="rounded p-1 text-red-400 hover:bg-black/5"
                    aria-label="Tutup form tolak"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {rejectError && (
                  <p className="text-xs font-medium text-red-600 dark:text-red-300">
                    {rejectError}
                  </p>
                )}
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Contoh: Nominal pada bukti transfer Rp 150.000 tidak sesuai atau gambar buram."
                  className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs focus:border-red-400 focus:outline-none dark:border-red-800 dark:bg-slate-900"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRejectOpen(false);
                      setRejectError('');
                    }}
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={busyId === detailPayment.id}
                    onClick={() => void handleRejectPayment(detailPayment)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Konfirmasi Tolak</span>
                  </button>
                </div>
              </div>
            )}

            {/* Bukti Bayar Preview */}
            <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-2.5 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                  Bukti Pembayaran Pelanggan
                </h3>
                {safeProofUrl && (
                  <a
                    href={safeProofUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1677FF] hover:underline"
                  >
                    <span>Buka File Asli</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <div className="mt-4">
                {!safeProofUrl ? (
                  <div className="rounded-lg border border-dashed border-[#E6E8EC] p-6 text-center text-xs text-slate-400 dark:border-slate-700">
                    Tidak ada lampiran bukti transfer (pencatatan manual oleh admin).
                  </div>
                ) : isPdfProof ? (
                  <div className="flex items-center justify-between rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-700 dark:bg-slate-800/50">
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      Lampiran Bukti Pembayaran (PDF)
                    </span>
                    <a
                      href={safeProofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1677FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9]"
                    >
                      <span>Lihat PDF</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : (
                  <a href={safeProofUrl} target="_blank" rel="noreferrer" className="block">
                    <img
                      src={safeProofUrl}
                      alt={`Bukti bayar ${detailPayment.paymentNumber}`}
                      className="max-h-96 w-full rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] object-contain dark:border-slate-700 dark:bg-slate-950"
                    />
                  </a>
                )}
              </div>
            </section>
          </div>

          <section className="h-fit rounded-xl border border-[#E6E8EC] bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="border-b border-[#E6E8EC] pb-2.5 text-sm font-semibold text-[#1D2129] dark:border-slate-800 dark:text-white">
              Rincian Nominal &amp; Pembanding Tagihan
            </h3>
            <div className="mt-3.5 space-y-2.5">
              {linkedInvoice && invAmounts && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Total Tagihan Invoice</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatRupiah(linkedInvoice.totalAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Sudah Disetujui Sebelumnya</span>
                    <span className="font-mono-tabular font-medium text-[#52C41A]">
                      {formatRupiah(invAmounts.paid)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Sisa Tagihan Saat Ini</span>
                    <span className="font-mono-tabular font-semibold text-[#FAAD14]">
                      {formatRupiah(invAmounts.remaining)}
                    </span>
                  </div>
                  <div className="border-t border-dashed border-[#E6E8EC] pt-2.5 dark:border-slate-700" />
                </>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">
                  {isPending ? 'Nominal Klaim Transfer' : 'Nominal Diterima Ini'}
                </span>
                <span
                  className={`font-mono-tabular text-base font-bold ${
                    isPending
                      ? 'text-[#FAAD14]'
                      : detailStatus === 'rejected'
                      ? 'text-[#FF4D4F] line-through'
                      : 'text-[#52C41A]'
                  }`}
                >
                  {formatRupiah(detailPayment.amount)}
                </span>
              </div>
              {!isPending && (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Total Akumulasi Terbayar</span>
                    <span className="font-mono-tabular font-medium">
                      {formatRupiah(detailPayment.totalPaidAfter)}
                    </span>
                  </div>
                  <div className="border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#1D2129] dark:text-white">
                        Sisa Tagihan Faktur
                      </span>
                      <span
                        className={`font-mono-tabular text-lg font-bold ${
                          detailPayment.remainingAfter === 0 ? 'text-[#52C41A]' : 'text-[#FAAD14]'
                        }`}
                      >
                        {detailPayment.remainingAfter === 0
                          ? 'LUNAS'
                          : formatRupiah(detailPayment.remainingAfter)}
                      </span>
                    </div>
                  </div>
                </>
              )}

              {isPending && canValidatePayment && (
                <div className="no-print border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={approveSendWa}
                      onChange={(e) => setApproveSendWa(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                    />
                    <span>Kirim konfirmasi pembayaran via WhatsApp saat Approval</span>
                  </label>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Bottom Action Bar */}
        <section className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateRoute({ view: 'list' })}
              className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Kembali
            </button>
            {!isPending && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Cetak Kwitansi</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPending && canValidatePayment && !isEditing && (
              <>
                <button
                  type="button"
                  onClick={() => startEditPayment(detailPayment)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === detailPayment.id}
                  onClick={() => {
                    setRejectOpen(true);
                    setRejectError('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60 dark:border-red-900/60 dark:bg-slate-900 dark:hover:bg-red-950/30"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>Tolak</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === detailPayment.id}
                  onClick={() => void handleApprovePayment(detailPayment)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#52C41A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#389E0D] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Approval / Setujui</span>
                </button>
              </>
            )}

            {!isEditing && (
              <button
                type="button"
                disabled={busyId === detailPayment.id}
                onClick={() => handleDeletePayment(detailPayment)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60 dark:border-red-900/60 dark:bg-slate-900 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isPending ? 'Hapus' : 'Batalkan Penerimaan'}</span>
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  // ── Render: TERIMA PEMBAYARAN -> LIST RIWAYAT PENERIMAAN ──────────────────
  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={paySearch}
        onSearchChange={setPaySearch}
        searchPlaceholder="Cari no. pembayaran (PAY2026120001), no. invoice, no. SO, atau pelanggan..."
        dateFrom={payDateFrom}
        dateTo={payDateTo}
        onDateFromChange={setPayDateFrom}
        onDateToChange={setPayDateTo}
        pageSize={payPageSize}
        onPageSizeChange={setPayPageSize}
        filters={
          <>
            <select
              value={payStatusFilter}
              onChange={(e) =>
                setPayStatusFilter(e.target.value as 'all' | InvoicePaymentStatus)
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status</option>
              <option value="pending">Pending ({pendingPaymentsCount})</option>
              <option value="approved">Disetujui</option>
              <option value="rejected">Ditolak</option>
            </select>

            <select
              value={payTypeFilter}
              onChange={(e) => setPayTypeFilter(e.target.value as 'all' | PaymentSchemeType)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Jenis Pembayaran</option>
              <option value="dp">DP</option>
              <option value="cicil">Cicilan</option>
              <option value="lunas">Pelunasan (Lunas)</option>
            </select>

            <select
              value={payMethodFilter}
              onChange={(e) => setPayMethodFilter(e.target.value)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Metode Bayar</option>
              {filterMethodOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              onNavigateRoute({ view: 'create' });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Terima Pembayaran</span>
          </button>
          {pendingPaymentsCount > 0 && (
            <button
              type="button"
              onClick={() =>
                setPayStatusFilter((prev) => (prev === 'pending' ? 'all' : 'pending'))
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                payStatusFilter === 'pending'
                  ? 'border-[#FAAD14] bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-amber-200 bg-white text-[#FAAD14] hover:bg-amber-50 dark:border-amber-900/60 dark:bg-slate-900'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{pendingPaymentsCount} Menunggu Validasi</span>
            </button>
          )}
        </div>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedPayments.length} dari {filteredPayments.length} transaksi ·{' '}
          {outstandingInvoices.length} faktur menunggak · Total Disetujui{' '}
          <span className="font-semibold text-[#52C41A]">
            {formatRupiah(totalReceivedFiltered)}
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

      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedPayments.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada penerimaan pembayaran yang tercatat. Klik{' '}
            <button
              type="button"
              onClick={() => onNavigateRoute({ view: 'create' })}
              className="font-semibold text-[#1677FF] hover:underline"
            >
              Terima Pembayaran
            </button>{' '}
            untuk mencatat DP, Cicilan, atau Pelunasan faktur.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">No Pembayaran</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">No Invoice</th>
                  <th className="px-4 py-3 font-medium">Pelanggan</th>
                  <th className="px-4 py-3 font-medium">Jenis</th>
                  <th className="px-4 py-3 font-medium">Metode</th>
                  <th className="px-4 py-3 text-right font-medium">Nominal</th>
                  <th className="px-4 py-3 text-right font-medium">Sisa Tagihan</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedPayments.map((p) => {
                  const isConfirmingDelete = confirmDeleteId === p.id;
                  const rowStatus = getPaymentStatus(p);
                  return (
                    <tr key={p.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onNavigateRoute({ view: 'detail', paymentId: p.id })}
                          className="font-mono-tabular font-bold text-[#1677FF] hover:underline"
                        >
                          {p.paymentNumber}
                        </button>
                        {p.proofUrl && (
                          <div className="text-[10px] text-slate-400">Ada bukti bayar</div>
                        )}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {formatDateShort(p.paymentDate)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-200">
                        {p.invoiceNumber}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#1D2129] dark:text-white">
                          {p.customerName}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {p.customerCode || '-'} · +{p.customerPhone}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-semibold text-[#1677FF]">
                        {p.paymentType === 'dp'
                          ? 'DP'
                          : p.paymentType === 'cicil'
                          ? 'Cicilan'
                          : 'Lunas'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {p.paymentMethod}
                      </td>
                      <td
                        className={`font-mono-tabular px-4 py-3 text-right font-semibold whitespace-nowrap ${
                          rowStatus === 'pending'
                            ? 'text-[#FAAD14]'
                            : rowStatus === 'rejected'
                            ? 'text-[#FF4D4F] line-through'
                            : 'text-[#52C41A]'
                        }`}
                      >
                        {formatRupiah(p.amount)}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap">
                        {rowStatus !== 'approved' ? (
                          <span className="text-slate-400">-</span>
                        ) : p.remainingAfter === 0 ? (
                          <span className="font-semibold text-[#52C41A]">Lunas</span>
                        ) : (
                          <span className="font-semibold text-[#FAAD14]">
                            {formatRupiah(p.remainingAfter)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${PAYMENT_RECORD_STATUS_COLORS[rowStatus]}`}
                        >
                          {PAYMENT_RECORD_STATUS_LABELS[rowStatus]}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={() => handleDeletePayment(p)}
                              title="Konfirmasi batalkan penerimaan"
                              aria-label="Konfirmasi batalkan penerimaan"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              title="Batal"
                              aria-label="Batal"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-500 hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateRoute({ view: 'detail', paymentId: p.id })
                              }
                              title={
                                rowStatus === 'pending'
                                  ? 'Validasi, edit & approval'
                                  : 'Lihat kwitansi pembayaran'
                              }
                              aria-label={
                                rowStatus === 'pending'
                                  ? 'Validasi, edit & approval'
                                  : 'Lihat kwitansi pembayaran'
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              {rowStatus === 'pending' ? (
                                <Pencil className="h-3.5 w-3.5 text-[#FAAD14]" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePayment(p)}
                              title={
                                rowStatus === 'pending' ? 'Hapus pengajuan' : 'Batalkan penerimaan'
                              }
                              aria-label={
                                rowStatus === 'pending' ? 'Hapus pengajuan' : 'Batalkan penerimaan'
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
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
