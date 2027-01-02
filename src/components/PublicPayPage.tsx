import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  KeyRound,
  Loader2,
  LogIn,
  Moon,
  QrCode,
  Search,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  formatDateShort,
  formatDateTime,
  formatRupiah,
  isSafeMediaUrl,
  resolveMediaUrl,
} from '../lib/api.ts';
import type {
  CashBankAccount,
  InvoicePaymentStatus,
  NotificationLog,
  OrderRecord,
  PaymentSchemeType,
  PaymentStatus,
  PublicBusinessSettings,
  PublicUser,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';

export interface InitialOrderContext {
  order: OrderRecord;
  notificationLog?: NotificationLog | null;
  hasAccount?: boolean;
  verifiedPhone: string;
}

interface SalesInvoiceSummary {
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
  cancelReason?: string;
  items: Array<{
    productName: string;
    qty: number;
    unitPrice: number;
    subtotal: number;
  }>;
}

interface PublicPaymentHistoryItem {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  paymentType: PaymentSchemeType;
  paymentMethod: string;
  amount: number;
  status: InvoicePaymentStatus;
  proofUrl?: string;
  notes: string;
  rejectionReason?: string;
  createdAt: string;
  approvedAt?: string;
}

interface PublicPayPageProps {
  initialInvoiceNumber?: string;
  initialOrderContext?: InitialOrderContext | null;
  paymentMethods: CashBankAccount[];
  businessSettings?: PublicBusinessSettings | null;
  currentUser: PublicUser | null;
  authToken: string | null;
  isDark: boolean;
  onToggleTheme: () => void;
  onBackHome: () => void;
  onOpenLogin: () => void;
  onEnterPortal: () => void;
  onAuthenticated?: (token: string, user: PublicUser) => void;
  onInvoiceChange: (invoiceNumber?: string) => void;
}

const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; colorClass: string }> = {
  unpaid: { label: 'Belum Lunas', colorClass: 'text-[#FAAD14]' },
  submitted: { label: 'Menunggu Verifikasi', colorClass: 'text-[#1677FF]' },
  dp: { label: 'DP (Sebagian)', colorClass: 'text-[#1677FF]' },
  cicil: { label: 'Cicilan', colorClass: 'text-[#722ED1] dark:text-purple-400' },
  paid: { label: 'Lunas', colorClass: 'text-[#52C41A]' },
  refunded: { label: 'Refund', colorClass: 'text-[#FF4D4F]' },
  void: { label: 'Dibatalkan (Void)', colorClass: 'text-[#FF4D4F]' },
};

const PAY_HISTORY_META: Record<InvoicePaymentStatus, { label: string; colorClass: string }> = {
  pending: { label: 'Pending (Verifikasi)', colorClass: 'text-[#FAAD14]' },
  approved: { label: 'Disetujui', colorClass: 'text-[#52C41A]' },
  rejected: { label: 'Ditolak', colorClass: 'text-[#FF4D4F]' },
};

export function PublicPayPage({
  initialInvoiceNumber,
  initialOrderContext,
  paymentMethods,
  businessSettings,
  currentUser,
  authToken,
  isDark,
  onToggleTheme,
  onBackHome,
  onOpenLogin,
  onEnterPortal,
  onAuthenticated,
  onInvoiceChange,
}: PublicPayPageProps) {
  const brandName = businessSettings?.businessName || 'Media Creative Digital';
  const brandLogoUrl =
    businessSettings?.logoUrl && isSafeMediaUrl(businessSettings.logoUrl)
      ? businessSettings.logoUrl
      : '';
  const [invoiceInput, setInvoiceInput] = useState(initialInvoiceNumber ?? '');
  const [phoneInput, setPhoneInput] = useState(initialOrderContext?.verifiedPhone ?? '');
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState('');

  const [order, setOrder] = useState<OrderRecord | null>(initialOrderContext?.order ?? null);
  const [summary, setSummary] = useState<SalesInvoiceSummary | null>(null);
  const [history, setHistory] = useState<PublicPaymentHistoryItem[]>([]);
  const [hasAccount, setHasAccount] = useState<boolean>(
    Boolean(initialOrderContext?.hasAccount),
  );
  const [waLog, setWaLog] = useState<NotificationLog | null>(
    initialOrderContext?.notificationLog ?? null,
  );

  // Opsi 1 post-invoice account activation / quick login state
  const [authFormMode, setAuthFormMode] = useState<'register' | 'login'>(
    initialOrderContext?.hasAccount ? 'login' : 'register',
  );
  const [authEmailInput, setAuthEmailInput] = useState(
    initialOrderContext?.order.clientEmail ?? '',
  );
  const [authPassword, setAuthPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  // Submit proof form state
  const [selectedMethod, setSelectedMethod] = useState('');
  const [paymentType, setPaymentType] = useState<PaymentSchemeType>('lunas');
  const [amountInput, setAmountInput] = useState(() =>
    initialOrderContext?.order && initialOrderContext.order.totalAmount > 0
      ? String(initialOrderContext.order.totalAmount)
      : '',
  );
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [failedQrisIds, setFailedQrisIds] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!proofFile) {
      setProofPreviewUrl(null);
      return;
    }
    if (proofFile.type.startsWith('image/')) {
      const url = URL.createObjectURL(proofFile);
      setProofPreviewUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    }
    setProofPreviewUrl(null);
  }, [proofFile]);

  const effectiveStatus: PaymentStatus = summary?.paymentStatus ?? order?.paymentStatus ?? 'unpaid';
  const totalAmount = order?.totalAmount ?? 0;
  const paidAmount = summary?.paidAmount ?? (effectiveStatus === 'paid' ? totalAmount : 0);
  const remainingAmount =
    summary?.remainingAmount ?? Math.max(0, totalAmount - paidAmount);
  const canSubmitProof =
    Boolean(order) &&
    effectiveStatus !== 'paid' &&
    effectiveStatus !== 'void' &&
    effectiveStatus !== 'refunded' &&
    remainingAmount > 0;

  useEffect(() => {
    if (paymentMethods.length > 0 && !selectedMethod) {
      setSelectedMethod(paymentMethods[0].name);
    }
  }, [paymentMethods, selectedMethod]);

  const selectedAccount = paymentMethods.find((m) => m.name === selectedMethod) ?? null;
  const isSelectedQris = Boolean(
    selectedAccount &&
      (selectedAccount.accountType === 'qris' ||
        selectedAccount.bankLogoSlug === 'qris' ||
        selectedAccount.name.toLowerCase().includes('qris') ||
        selectedAccount.bankName.toLowerCase().includes('qris')),
  );
  const selectedQrisUrl = selectedAccount ? resolveMediaUrl(selectedAccount.qrisImageUrl) : '';
  const hasValidSelectedQris = Boolean(
    selectedAccount &&
      selectedQrisUrl &&
      isSafeMediaUrl(selectedQrisUrl) &&
      !failedQrisIds[selectedAccount.id],
  );

  async function runLookup(targetInv: string, phone: string, silentOnAuthError = false) {
    const cleanInv = targetInv.trim();
    if (!cleanInv) {
      setLookupError('Masukkan nomor invoice terlebih dahulu.');
      return;
    }
    setLoadingLookup(true);
    setLookupError('');
    try {
      const qs = phone.trim() ? `?phone=${encodeURIComponent(phone.trim())}` : '';
      const res = await apiFetch<{
        order: OrderRecord;
        salesInvoiceSummary?: SalesInvoiceSummary;
        paymentHistory?: PublicPaymentHistoryItem[];
        hasAccount?: boolean;
      }>(`/api/public/invoices/${encodeURIComponent(cleanInv)}${qs}`, {
        token: authToken ?? undefined,
      });
      setOrder(res.order);
      setSummary(res.salesInvoiceSummary ?? null);
      setHistory(Array.isArray(res.paymentHistory) ? res.paymentHistory : []);
      const accountExists = Boolean(res.hasAccount);
      setHasAccount(accountExists);
      setAuthFormMode(accountExists ? 'login' : 'register');
      setAuthEmailInput(res.order.clientEmail);
      setAuthError('');

      if (!phone.trim() && res.order.clientPhone) {
        setPhoneInput(res.order.clientPhone);
      }

      const nextRem =
        res.salesInvoiceSummary?.remainingAmount ??
        (res.order.paymentStatus === 'paid' ? 0 : res.order.totalAmount);
      setAmountInput(nextRem > 0 ? String(nextRem) : '');
      setPaymentType('lunas');
      if (res.order.paymentMethodName) {
        setSelectedMethod(res.order.paymentMethodName);
      }
      onInvoiceChange(res.order.invoiceNumber);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data invoice.';
      if (!silentOnAuthError) {
        setOrder(null);
        setSummary(null);
        setHistory([]);
        setLookupError(msg);
      } else {
        setLookupError('Masukkan nomor WhatsApp pemesan untuk menampilkan rincian tagihan.');
      }
    } finally {
      setLoadingLookup(false);
    }
  }

  useEffect(() => {
    const inv = initialInvoiceNumber?.trim();
    if (!inv) return;
    setInvoiceInput(inv);

    if (
      initialOrderContext &&
      initialOrderContext.order.invoiceNumber.toUpperCase() === inv.toUpperCase()
    ) {
      setOrder(initialOrderContext.order);
      setPhoneInput(initialOrderContext.verifiedPhone);
      setWaLog(initialOrderContext.notificationLog ?? null);
      const accountExists = Boolean(initialOrderContext.hasAccount);
      setHasAccount(accountExists);
      setAuthFormMode(accountExists ? 'login' : 'register');
      setAuthEmailInput(initialOrderContext.order.clientEmail);
      if (initialOrderContext.order.paymentMethodName) {
        setSelectedMethod(initialOrderContext.order.paymentMethodName);
      }
      if (initialOrderContext.order.totalAmount > 0) {
        setAmountInput(String(initialOrderContext.order.totalAmount));
      }
      setLookupError('');
      void runLookup(inv, initialOrderContext.verifiedPhone, true);
      return;
    }

    const effectivePhone = phoneInput.trim() || currentUser?.phone || '';
    if (authToken) {
      void runLookup(inv, effectivePhone, true);
    } else if (effectivePhone.length >= 6) {
      void runLookup(inv, effectivePhone, false);
    } else {
      setLookupError('Silakan masukkan nomor WhatsApp pemesan di bawah untuk membuka rincian tagihan.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialInvoiceNumber, initialOrderContext, authToken]);

  async function handleLookupSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitSuccess('');
    setSubmitError('');
    setWaLog(null);
    await runLookup(invoiceInput, phoneInput, false);
  }

  async function handlePostInvoiceAuth(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setAuthError('');
    if (authPassword.length < 6) {
      setAuthError('Password minimal 6 karakter.');
      return;
    }
    setAuthSubmitting(true);
    try {
      if (authFormMode === 'register') {
        const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name: order.clientName,
            email: order.clientEmail,
            phone: order.clientPhone,
            password: authPassword,
          }),
        });
        setAuthPassword('');
        setHasAccount(true);
        onAuthenticated?.(res.token, res.user);
      } else {
        const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: authEmailInput.trim() || order.clientEmail,
            password: authPassword,
          }),
        });
        setAuthPassword('');
        onAuthenticated?.(res.token, res.user);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal memproses autentikasi akun.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleSubmitProof(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    if (!proofFile) {
      setSubmitError('Pilih file bukti transfer (JPG, PNG, WEBP, atau PDF).');
      return;
    }
    const parsedAmount = Math.round(Number(amountInput.replace(/\D/g, '')) || 0);
    if (parsedAmount <= 0) {
      setSubmitError('Nominal pembayaran harus lebih dari Rp 0.');
      return;
    }
    if (parsedAmount > remainingAmount) {
      setSubmitError(
        `Nominal melebihi sisa tagihan (${formatRupiah(remainingAmount)}).`,
      );
      return;
    }

    const effectivePhone =
      phoneInput.trim() || order.clientPhone || currentUser?.phone || '';

    setSubmitting(true);
    setSubmitError('');
    setSubmitSuccess('');
    try {
      const formData = new FormData();
      formData.append('file', proofFile);
      formData.append('clientPhone', effectivePhone);
      formData.append('amount', String(parsedAmount));
      formData.append('paymentMethod', selectedMethod || 'Transfer Bank');
      formData.append('paymentType', paymentType);
      formData.append('paymentDate', paymentDate);
      if (notes.trim()) formData.append('notes', notes.trim());

      const data = await apiFetch<{
        error?: string;
        order?: OrderRecord;
        payment?: { paymentNumber: string; amount: number };
      }>(`/api/public/orders/${encodeURIComponent(order.id)}/payment-proof`, {
        method: 'POST',
        token: authToken || undefined,
        body: formData,
      });

      setProofFile(null);
      setNotes('');
      const payLabel = data.payment?.paymentNumber
        ? ` (${data.payment.paymentNumber})`
        : '';
      setSubmitSuccess(
        `Bukti pembayaran${payLabel} sebesar ${formatRupiah(parsedAmount)} berhasil dikirim dan berstatus Pending menunggu validasi admin.`,
      );
      await runLookup(order.invoiceNumber, effectivePhone, true);
    } catch (err) {
      let msg = err instanceof Error ? err.message : 'Gagal mengirim bukti pembayaran.';
      if (msg.includes('Invalid URL')) {
        msg = 'Terjadi kesalahan format URL server storage. Mohon hubungi admin.';
      }
      setSubmitError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function copyText(id: string, value: string) {
    navigator.clipboard?.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  }

  const statusInfo = PAYMENT_STATUS_META[effectiveStatus] ?? PAYMENT_STATUS_META.unpaid;

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-[#1D2129] dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-[#E6E8EC] bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Beranda</span>
            </button>
            <div className="flex items-center gap-2.5">
              {brandLogoUrl && (
                <img
                  src={brandLogoUrl}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 shrink-0 rounded-lg border border-[#E6E8EC] bg-white object-contain p-0.5 dark:border-slate-700"
                />
              )}
              <div>
                <div className="font-display text-sm font-bold leading-tight">
                  {brandName}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Cek Tagihan &amp; Konfirmasi Pembayaran
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Ubah tema"
              className="rounded-lg border border-[#E6E8EC] p-2 text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {currentUser ? (
              <button
                type="button"
                onClick={onEnterPortal}
                className="rounded-lg bg-[#1677FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9]"
              >
                Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                Masuk
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Search / Verification Card */}
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="font-display text-lg font-bold sm:text-xl">
            Cek Tagihan &amp; Bayar
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Masukkan nomor invoice dan nomor WhatsApp pemesan untuk melihat rincian tagihan, rekening pembayaran, serta mengunggah bukti transfer.
          </p>

          <form
            onSubmit={handleLookupSubmit}
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12"
          >
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Nomor Invoice
              </label>
              <input
                type="text"
                required
                value={invoiceInput}
                onChange={(e) => setInvoiceInput(e.target.value)}
                placeholder="Contoh: IN2026120001"
                className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                Nomor WhatsApp Pemesan {currentUser ? '(Opsional jika pemilik/admin)' : ''}
              </label>
              <input
                type="text"
                required={!currentUser}
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="Contoh: 0812xxxxxxxx"
                className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={loadingLookup}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
              >
                {loadingLookup ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                <span>{loadingLookup ? 'Mencari...' : 'Cek'}</span>
              </button>
            </div>
          </form>

          {lookupError && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {lookupError}
            </div>
          )}
        </section>

        {order && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left column: Invoice details + Payment history */}
            <div className="space-y-6 lg:col-span-7">
              <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      Nomor Invoice
                    </div>
                    <div className="font-mono-tabular mt-0.5 text-xl font-bold text-[#1677FF]">
                      #{order.invoiceNumber}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Status Tagihan</div>
                    <div className={`mt-0.5 text-sm font-bold ${statusInfo.colorClass}`}>
                      {statusInfo.label}
                    </div>
                  </div>
                </div>

                {effectiveStatus === 'void' && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    Invoice ini telah dibatalkan (Void).
                    {summary?.cancelReason ? ` Alasan: ${summary.cancelReason}` : ''}
                  </div>
                )}

                <dl className="mt-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-slate-500">Pemesan</dt>
                    <dd className="mt-0.5 font-semibold">{order.clientName}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Tanggal Invoice</dt>
                    <dd className="font-mono-tabular mt-0.5 font-medium">
                      {formatDateShort(summary?.invoiceDate || order.createdAt)}
                    </dd>
                  </div>
                  {summary?.dueDate && (
                    <div>
                      <dt className="text-slate-500">Jatuh Tempo</dt>
                      <dd className="font-mono-tabular mt-0.5 font-medium">
                        {formatDateShort(summary.dueDate)}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-5 overflow-x-auto rounded-lg border border-[#E6E8EC] dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
                      <tr>
                        <th className="px-3.5 py-2.5 font-medium">Layanan</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Qty</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Harga</th>
                        <th className="px-3.5 py-2.5 text-right font-medium">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                      {(summary?.items && summary.items.length > 0
                        ? summary.items
                        : order.items && order.items.length > 0
                          ? order.items.map((it) => ({
                              productName: it.productName,
                              qty: it.qty,
                              unitPrice: it.unitPrice,
                              subtotal: it.subtotal,
                            }))
                          : [
                              {
                                productName: order.productName,
                                qty: order.quantity,
                                unitPrice: order.unitPrice,
                                subtotal: order.unitPrice * order.quantity,
                              },
                            ]
                      ).map((it, idx) => (
                        <tr key={`${it.productName}-${idx}`}>
                          <td className="px-3.5 py-2.5 font-medium">{it.productName}</td>
                          <td className="font-mono-tabular px-3.5 py-2.5 text-right">
                            {it.qty}
                          </td>
                          <td className="font-mono-tabular px-3.5 py-2.5 text-right">
                            {formatRupiah(it.unitPrice)}
                          </td>
                          <td className="font-mono-tabular px-3.5 py-2.5 text-right font-semibold">
                            {formatRupiah(it.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 space-y-1.5 border-t border-[#E6E8EC] pt-4 text-xs dark:border-slate-800">
                  {order.discountAmount > 0 && (
                    <div className="flex items-center justify-between text-slate-500">
                      <span>
                        {order.voucherCode ? `Diskon Voucher (${order.voucherCode})` : 'Diskon'}
                      </span>
                      <span className="font-mono-tabular text-[#52C41A]">
                        − {formatRupiah(order.discountAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Total Tagihan</span>
                    <span className="font-mono-tabular font-semibold">
                      {formatRupiah(totalAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Sudah Dibayar (Disetujui)</span>
                    <span className="font-mono-tabular font-semibold text-[#52C41A]">
                      {formatRupiah(paidAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-dashed border-[#E6E8EC] pt-2 text-sm dark:border-slate-700">
                    <span className="font-semibold">Sisa Tagihan</span>
                    <span className="font-mono-tabular text-base font-bold text-[#1677FF]">
                      {formatRupiah(remainingAmount)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Payment History */}
              <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-sm font-semibold">
                  Riwayat Konfirmasi Pembayaran
                </h2>
                {history.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Belum ada konfirmasi pembayaran yang dikirim untuk invoice ini.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-[#E6E8EC] dark:divide-slate-800">
                    {history.map((item) => {
                      const meta = PAY_HISTORY_META[item.status] ?? PAY_HISTORY_META.pending;
                      return (
                        <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3 text-xs">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono-tabular font-bold">
                                {item.paymentNumber}
                              </span>
                              <span className={`font-semibold ${meta.colorClass}`}>
                                {item.status === 'approved' ? (
                                  <CheckCircle2 className="mr-0.5 inline h-3.5 w-3.5" />
                                ) : item.status === 'rejected' ? (
                                  <XCircle className="mr-0.5 inline h-3.5 w-3.5" />
                                ) : (
                                  <Clock className="mr-0.5 inline h-3.5 w-3.5" />
                                )}
                                {meta.label}
                              </span>
                            </div>
                            <div className="text-slate-500">
                              {item.paymentMethod} · {formatDateTime(item.createdAt)}
                            </div>
                            {item.notes && (
                              <div className="text-slate-500">Catatan: {item.notes}</div>
                            )}
                            {item.status === 'rejected' && item.rejectionReason && (
                              <div className="text-[#FF4D4F]">
                                Alasan ditolak: {item.rejectionReason}
                              </div>
                            )}
                          </div>
                          <div className="text-right">
                            <div className="font-mono-tabular font-bold">
                              {formatRupiah(item.amount)}
                            </div>
                            {item.proofUrl && isSafeMediaUrl(resolveMediaUrl(item.proofUrl)) && (
                              <a
                                href={resolveMediaUrl(item.proofUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#1677FF] hover:underline"
                              >
                                <span>Lihat Bukti</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {waLog && (
                <section className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <div className="font-semibold">
                    Invoice diterbitkan &amp; dikirim via WhatsApp (
                    {waLog.deliveryMode === 'fonnte_live' ? 'Terkirim' : 'Simulasi Preview'})
                  </div>
                  <p className="mt-0.5 text-[11px] opacity-90">
                    Tujuan +{waLog.recipientPhone} — {waLog.providerResponse}
                  </p>
                </section>
              )}

              {/* Opsi 1: Post-Invoice Portal Account Activation / Login */}
              <section className="rounded-lg border border-[#DCE8FA] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                {currentUser ? (
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-[#60A5FA]">
                        <UserCheck className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                          Terhubung ke Portal Pelanggan
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Masuk sebagai <strong>{currentUser.name}</strong> ({currentUser.email}). Pantau status pesanan &amp; seluruh tagihan Anda di dashboard.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onEnterPortal}
                      className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9]"
                    >
                      Buka Portal Pelanggan
                    </button>
                  </div>
                ) : authFormMode === 'register' && !hasAccount ? (
                  <form onSubmit={handlePostInvoiceAuth} className="space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-[#60A5FA]">
                        <KeyRound className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                          Simpan &amp; Pantau Pesanan di Portal Pelanggan
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Buat password untuk akun <span className="font-medium text-[#1D2129] dark:text-slate-200">{order.clientEmail}</span> agar langsung bisa melacak progres pengerjaan dan riwayat invoice.
                        </p>
                      </div>
                    </div>

                    {authError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                        {authError}
                      </div>
                    )}

                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Buat password (min. 6 karakter)"
                        className="flex-1 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                      <button
                        type="submit"
                        disabled={authSubmitting}
                        className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] disabled:opacity-60"
                      >
                        {authSubmitting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" />
                        )}
                        <span>Buat Akun &amp; Login</span>
                      </button>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Sudah punya akun sebelumnya?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthFormMode('login');
                          setAuthError('');
                        }}
                        className="font-semibold text-[#1677FF] hover:underline"
                      >
                        Login di sini
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handlePostInvoiceAuth} className="space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-[#60A5FA]">
                        <LogIn className="h-4 w-4" />
                      </div>
                      <div>
                        <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                          Login ke Portal Pelanggan
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {hasAccount
                            ? `Email ${order.clientEmail} sudah terdaftar. Login untuk melihat seluruh riwayat pesanan Anda.`
                            : 'Masuk ke akun Anda untuk mengelola pesanan dan tagihan di dashboard.'}
                        </p>
                      </div>
                    </div>

                    {authError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                        {authError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <input
                        type="email"
                        required
                        value={authEmailInput}
                        onChange={(e) => setAuthEmailInput(e.target.value)}
                        placeholder="Email akun"
                        className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none sm:col-span-5 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="password"
                        required
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Password"
                        className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none sm:col-span-4 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <button
                        type="submit"
                        disabled={authSubmitting}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] disabled:opacity-60 sm:col-span-3"
                      >
                        {authSubmitting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <LogIn className="h-3.5 w-3.5" />
                        )}
                        <span>Login</span>
                      </button>
                    </div>

                    {!hasAccount && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Belum punya akun?{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setAuthFormMode('register');
                            setAuthError('');
                          }}
                          className="font-semibold text-[#1677FF] hover:underline"
                        >
                          Buat password baru
                        </button>
                      </div>
                    )}
                  </form>
                )}
              </section>
            </div>

            {/* Right column: Payment methods + Upload Proof form */}
            <div className="space-y-6 lg:col-span-5">
              {paymentMethods.length > 0 && canSubmitProof && (
                <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="font-display text-sm font-semibold">
                    Rekening &amp; Metode Pembayaran
                  </h2>
                  <div className="mt-3 space-y-2.5">
                    {paymentMethods.map((m) => {
                      const isCardSelected = selectedMethod === m.name;
                      const isQrisCard =
                        m.accountType === 'qris' ||
                        m.bankLogoSlug === 'qris' ||
                        m.name.toLowerCase().includes('qris') ||
                        m.bankName.toLowerCase().includes('qris');
                      return (
                        <div
                          key={m.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedMethod(m.name)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedMethod(m.name);
                            }
                          }}
                          className={`cursor-pointer rounded-lg border p-3 text-xs transition ${
                            isCardSelected
                              ? 'border-[#1677FF] bg-[#F0F7FF]/60 dark:border-[#1677FF] dark:bg-[#1677FF]/10'
                              : 'border-[#E6E8EC] hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <BankLogoBadge
                                bankName={m.bankName}
                                bankLogoSlug={m.bankLogoSlug}
                                accountType={m.accountType}
                              />
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                                  <span>{m.name}</span>
                                  {isQrisCard && (
                                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                      <QrCode className="h-2.5 w-2.5" />
                                      QRIS
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono-tabular text-slate-600 dark:text-slate-300">
                                  {m.bankName} {m.accountNumber !== '-' ? m.accountNumber : ''}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  a.n. {m.accountHolder}
                                </div>
                              </div>
                            </div>
                            {m.accountNumber && m.accountNumber !== '-' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyText(m.id, m.accountNumber);
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-[#E6E8EC] bg-white px-2 py-1 text-[11px] hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
                              >
                                {copiedId === m.id ? (
                                  <Check className="h-3 w-3 text-[#52C41A]" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{copiedId === m.id ? 'Tersalin' : 'Salin'}</span>
                              </button>
                            )}
                          </div>
                          {isQrisCard && !isCardSelected && (
                            <div className="mt-2 text-[11px] font-medium text-[#1677FF]">
                              Klik untuk menampilkan kode QRIS
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {businessSettings?.paymentNote && (
                    <p className="mt-3 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                      {businessSettings.paymentNote}
                    </p>
                  )}
                </section>
              )}

              <section className="rounded-xl border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-sm font-semibold">
                  Kirim Bukti Bayar
                </h2>

                {submitSuccess && (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                    {submitSuccess}
                  </div>
                )}

                {effectiveStatus === 'paid' ? (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Tagihan ini sudah Lunas. Terima kasih atas pembayaran Anda.</span>
                  </div>
                ) : !canSubmitProof ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Konfirmasi pembayaran tidak tersedia untuk status tagihan saat ini.
                  </p>
                ) : (
                  <form onSubmit={handleSubmitProof} className="mt-4 space-y-3 text-xs">
                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300">
                        Metode Pembayaran
                      </label>
                      <select
                        value={selectedMethod}
                        onChange={(e) => setSelectedMethod(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        {paymentMethods.map((m) => (
                          <option key={m.id} value={m.name}>
                            {m.name} ({m.bankName})
                          </option>
                        ))}
                        {paymentMethods.length === 0 && (
                          <option value="Transfer Bank">Transfer Bank</option>
                        )}
                      </select>
                    </div>

                    {isSelectedQris && selectedAccount && (
                      <div className="rounded-xl border border-[#DCE8FA] bg-[#F5F9FF] p-4 dark:border-slate-700 dark:bg-slate-800/70">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D2129] dark:text-white">
                            <QrCode className="h-4 w-4 text-[#1677FF]" />
                            <span>Scan {selectedAccount.name}</span>
                          </div>
                          {hasValidSelectedQris && (
                            <a
                              href={selectedQrisUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1677FF] hover:underline"
                            >
                              <span>Ukuran penuh</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        {hasValidSelectedQris ? (
                          <div className="mt-3 flex flex-col items-center">
                            <a
                              href={selectedQrisUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block rounded-xl border border-[#E6E8EC] bg-white p-2.5 shadow-sm transition hover:border-[#1677FF] dark:border-slate-600"
                            >
                              <img
                                src={selectedQrisUrl}
                                alt={`QRIS ${selectedAccount.name}`}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedQrisIds((prev) => ({
                                    ...prev,
                                    [selectedAccount.id]: true,
                                  }))
                                }
                                className="max-h-72 w-auto max-w-[240px] rounded-lg bg-white object-contain"
                              />
                            </a>
                            <div className="mt-2.5 space-y-0.5 text-center text-[11px] text-slate-600 dark:text-slate-300">
                              <div>
                                a.n. <strong>{selectedAccount.accountHolder}</strong>
                                {selectedAccount.accountNumber &&
                                selectedAccount.accountNumber !== '-'
                                  ? ` · NMID ${selectedAccount.accountNumber}`
                                  : ''}
                              </div>
                              <div>
                                Nominal:{' '}
                                <strong className="font-mono-tabular text-[#1677FF]">
                                  {formatRupiah(
                                    Number(amountInput) > 0
                                      ? Number(amountInput)
                                      : remainingAmount,
                                  )}
                                </strong>
                              </div>
                              <p className="pt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                Scan melalui e-wallet atau mobile banking, lalu unggah bukti bayar di bawah.
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-2.5 rounded-lg border border-dashed border-[#DCE8FA] bg-white px-3 py-3 text-center text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                            {selectedAccount.qrisImageUrl
                              ? 'Gambar QRIS gagal dimuat. Silakan coba muat ulang atau pilih metode transfer bank.'
                              : 'Gambar QRIS belum diunggah oleh admin. Silakan pilih metode transfer bank atau hubungi admin.'}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-300">
                          Jenis Pembayaran
                        </label>
                        <select
                          value={paymentType}
                          onChange={(e) => {
                            const next = e.target.value as PaymentSchemeType;
                            setPaymentType(next);
                            if (next === 'lunas') {
                              setAmountInput(String(remainingAmount));
                            }
                          }}
                          className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                        >
                          <option value="lunas">Pelunasan (Lunas)</option>
                          <option value="dp">DP (Uang Muka)</option>
                          <option value="cicil">Cicilan</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-slate-600 dark:text-slate-300">
                          Tanggal Transfer
                        </label>
                        <input
                          type="date"
                          required
                          value={paymentDate}
                          onChange={(e) => setPaymentDate(e.target.value)}
                          className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300">
                        Nominal Transfer (Rp)
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={remainingAmount}
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        placeholder={String(remainingAmount)}
                        className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
                      />
                      <div className="mt-1 text-[11px] text-slate-500">
                        Maks. sisa tagihan: <span className="font-mono-tabular font-medium">{formatRupiah(remainingAmount)}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300">
                        Bukti Transfer (JPG, PNG, WEBP, PDF)
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,application/pdf,.heic,.heif"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          setProofFile(file);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />

                      {proofFile ? (
                        <div className="mt-1 flex items-center justify-between gap-3 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {proofPreviewUrl ? (
                              <img
                                src={proofPreviewUrl}
                                alt="Pratinjau Bukti"
                                className="h-12 w-12 shrink-0 rounded-md border border-[#E6E8EC] object-cover dark:border-slate-700"
                              />
                            ) : (
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[#E6E8EC] bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800">
                                <FileText className="h-6 w-6 text-[#1677FF]" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-[#1D2129] dark:text-white">
                                {proofFile.name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {(proofFile.size / 1024).toFixed(1)} KB
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="rounded-md border border-[#E6E8EC] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            >
                              Ganti
                            </button>
                            <button
                              type="button"
                              onClick={() => setProofFile(null)}
                              className="rounded-md p-1 text-[#FF4D4F] hover:bg-red-50 dark:hover:bg-red-950/30"
                              aria-label="Hapus file bukti"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#E6E8EC] bg-[#FAFAFB] px-3 py-4 text-xs text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300"
                        >
                          <Upload className="h-4 w-4" />
                          <span>Pilih file bukti transfer (klik di sini)</span>
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block font-medium text-slate-600 dark:text-slate-300">
                        Catatan (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Contoh: Transfer dari rekening a.n. Budi"
                        className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>

                    {submitError && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                        {submitError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                    >
                      {submitting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{submitting ? 'Mengirim Bukti...' : 'Kirim Bukti Bayar'}</span>
                    </button>
                    <p className="text-[11px] text-slate-500">
                      Pembayaran yang dikirim akan tercatat sebagai <strong>Pending</strong> dan divalidasi oleh admin sebelum status tagihan diperbarui.
                    </p>
                  </form>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
