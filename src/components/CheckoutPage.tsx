import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Layers,
  Loader2,
  Minus,
  Moon,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Sun,
  Ticket,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  apiFetch,
  formatRupiah,
  getBillingSchemeLabel,
  getBillingSchemeSuffix,
  isSafeMediaUrl,
  resolveMediaUrl,
} from '../lib/api.ts';
import type { CartItem } from '../lib/cart.ts';
import { normalizeVoucherCode } from '../lib/voucher.ts';
import type {
  CashBankAccount,
  NotificationLog,
  OrderRecord,
  Product,
  PublicBusinessSettings,
  PublicUser,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';

interface CheckoutPageProps {
  items: CartItem[];
  products: Product[];
  partnerCodes: Array<{ code: string; name: string }>;
  paymentMethods: CashBankAccount[];
  businessSettings?: PublicBusinessSettings | null;
  currentUser: PublicUser | null;
  authToken: string | null;
  isDark: boolean;
  isDirectMode: boolean;
  onToggleTheme: () => void;
  onAddItem: (productId: string, quantity?: number) => void;
  onUpdateItemQty: (productId: string, qty: number) => void;
  onRemoveItem: (productId: string) => void;
  onBackToCatalog: () => void;
  onOpenLogin: () => void;
  onOrderCreated: (payload: {
    order: OrderRecord;
    notificationLog: NotificationLog;
    hasAccount: boolean;
    verifiedPhone: string;
    clearedCart: boolean;
  }) => void;
}

type CheckoutStep = 1 | 2 | 3;

const CHECKOUT_STEPS: Array<{ step: CheckoutStep; label: string }> = [
  { step: 1, label: 'Pesanan' },
  { step: 2, label: 'Data Pemesan' },
  { step: 3, label: 'Pembayaran' },
];

export function CheckoutPage({
  items,
  products,
  partnerCodes,
  paymentMethods,
  businessSettings,
  currentUser,
  authToken,
  isDark,
  isDirectMode,
  onToggleTheme,
  onAddItem,
  onUpdateItemQty,
  onRemoveItem,
  onBackToCatalog,
  onOpenLogin,
  onOrderCreated,
}: CheckoutPageProps) {
  const brandName = businessSettings?.businessName?.trim() || 'Media Creative Digital';
  const brandLogoUrl =
    businessSettings?.logoUrl && isSafeMediaUrl(businessSettings.logoUrl)
      ? businessSettings.logoUrl
      : '';

  const [step, setStep] = useState<CheckoutStep>(1);
  const [notes, setNotes] = useState('');
  const [partnerCode, setPartnerCode] = useState(currentUser?.partnerCode || '');
  const [clientName, setClientName] = useState(currentUser?.name || '');
  const [clientEmail, setClientEmail] = useState(currentUser?.email || '');
  const [clientPhone, setClientPhone] = useState(currentUser?.phone || '');
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState('');
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    name: string;
    discountAmount: number;
    finalAmount: number;
  } | null>(null);
  const [voucherLoading, setVoucherLoading] = useState(false);
  const [voucherError, setVoucherError] = useState('');
  const [stepError, setStepError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const [addProductModalOpen, setAddProductModalOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [selectedLineFilter, setSelectedLineFilter] = useState('all');
  const [failedQrisIds, setFailedQrisIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!currentUser) return;
    setClientName((prev) => prev || currentUser.name || '');
    setClientEmail((prev) => prev || currentUser.email || '');
    setClientPhone((prev) => prev || currentUser.phone || '');
    if (currentUser.partnerCode) {
      setPartnerCode((prev) => prev || currentUser.partnerCode || '');
    }
  }, [currentUser]);

  const catalogPaymentMethods = useMemo(
    () => paymentMethods.filter((m) => m.isActive && m.showInCatalog),
    [paymentMethods],
  );

  useEffect(() => {
    if (!selectedPaymentMethodId && catalogPaymentMethods.length > 0) {
      setSelectedPaymentMethodId(catalogPaymentMethods[0].id);
    }
  }, [catalogPaymentMethods, selectedPaymentMethodId]);

  const resolvedRows = useMemo(() => {
    return items
      .map((item) => {
        const product = products.find((p) => p.id === item.productId && p.isActive);
        if (!product) return null;
        const maxQty = product.trackStock ? Math.max(1, product.stock ?? 1) : 100;
        const qty = Math.max(1, Math.min(maxQty, item.quantity));
        return {
          product,
          qty,
          subtotal: product.price * qty,
        };
      })
      .filter((row): row is { product: Product; qty: number; subtotal: number } => Boolean(row));
  }, [items, products]);

  const totalQty = useMemo(
    () => resolvedRows.reduce((sum, r) => sum + r.qty, 0),
    [resolvedRows],
  );
  const totalAmount = useMemo(
    () => resolvedRows.reduce((sum, r) => sum + r.subtotal, 0),
    [resolvedRows],
  );
  const voucherDiscountAmount = appliedVoucher
    ? Math.min(totalAmount, appliedVoucher.discountAmount)
    : 0;
  const finalAmount = Math.max(0, totalAmount - voucherDiscountAmount);

  const itemsSignature = useMemo(
    () => resolvedRows.map((r) => `${r.product.id}:${r.qty}`).join(','),
    [resolvedRows],
  );

  const selectedQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of resolvedRows) {
      map.set(row.product.id, row.qty);
    }
    return map;
  }, [resolvedRows]);

  const activeCatalogProducts = useMemo(
    () => products.filter((p) => p.isActive),
    [products],
  );

  const businessLineTabs = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const p of activeCatalogProducts) {
      if (p.businessLineName && !seen.has(p.businessLineName)) {
        seen.add(p.businessLineName);
        list.push(p.businessLineName);
      }
    }
    return list;
  }, [activeCatalogProducts]);

  const filteredModalProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return activeCatalogProducts.filter((p) => {
      if (selectedLineFilter !== 'all' && p.businessLineName !== selectedLineFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.businessLineName.toLowerCase().includes(q)
      );
    });
  }, [activeCatalogProducts, productSearch, selectedLineFilter]);

  useEffect(() => {
    if (!appliedVoucher?.code) return;
    if (resolvedRows.length === 0) {
      setAppliedVoucher(null);
      return;
    }
    let cancelled = false;
    apiFetch<{
      valid: true;
      code: string;
      name: string;
      discountAmount: number;
      finalAmount: number;
    }>('/api/public/vouchers/validate', {
      method: 'POST',
      body: JSON.stringify({
        code: appliedVoucher.code,
        items: resolvedRows.map((r) => ({ productId: r.product.id, quantity: r.qty })),
      }),
    })
      .then((res) => {
        if (cancelled) return;
        setAppliedVoucher({
          code: res.code,
          name: res.name,
          discountAmount: res.discountAmount,
          finalAmount: res.finalAmount,
        });
        setVoucherError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setAppliedVoucher(null);
        setVoucherError(
          err instanceof Error
            ? err.message
            : 'Voucher tidak lagi memenuhi syarat untuk item terpilih.',
        );
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSignature]);

  async function handleApplyVoucher() {
    const cleanCode = normalizeVoucherCode(voucherInput);
    if (!cleanCode) {
      setVoucherError('Masukkan kode voucher terlebih dahulu.');
      return;
    }
    if (resolvedRows.length === 0) {
      setVoucherError('Pilih minimal satu produk terlebih dahulu.');
      return;
    }
    setVoucherError('');
    setVoucherLoading(true);
    try {
      const res = await apiFetch<{
        valid: true;
        code: string;
        name: string;
        discountAmount: number;
        finalAmount: number;
      }>('/api/public/vouchers/validate', {
        method: 'POST',
        body: JSON.stringify({
          code: cleanCode,
          items: resolvedRows.map((r) => ({ productId: r.product.id, quantity: r.qty })),
        }),
      });
      setAppliedVoucher({
        code: res.code,
        name: res.name,
        discountAmount: res.discountAmount,
        finalAmount: res.finalAmount,
      });
      setVoucherInput(res.code);
    } catch (err) {
      setAppliedVoucher(null);
      setVoucherError(err instanceof Error ? err.message : 'Kode voucher tidak valid.');
    } finally {
      setVoucherLoading(false);
    }
  }

  const matchedPartner = useMemo(() => {
    const clean = partnerCode.trim().toUpperCase();
    if (!clean) return null;
    return partnerCodes.find((p) => p.code.toUpperCase() === clean) || null;
  }, [partnerCode, partnerCodes]);

  const selectedMethod = useMemo(
    () =>
      catalogPaymentMethods.find((m) => m.id === selectedPaymentMethodId) ||
      catalogPaymentMethods[0] ||
      null,
    [catalogPaymentMethods, selectedPaymentMethodId],
  );

  function goToStep(target: CheckoutStep) {
    setStepError('');
    if (target > 1 && resolvedRows.length === 0) {
      setStepError('Keranjang masih kosong. Silakan pilih produk terlebih dahulu.');
      return;
    }
    if (target > 2) {
      if (!clientName.trim() || !clientEmail.trim() || !clientPhone.trim()) {
        setStepError('Nama, email invoice, dan nomor WhatsApp wajib diisi.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clientEmail.trim())) {
        setStepError('Format email invoice belum valid.');
        return;
      }
      if (clientPhone.replace(/\D/g, '').length < 9) {
        setStepError('Masukkan nomor WhatsApp aktif minimal 9 digit.');
        return;
      }
    }
    setStep(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    if (resolvedRows.length === 0) {
      setStepError('Pilih minimal satu produk untuk melanjutkan.');
      return;
    }
    if (!clientName.trim() || !clientEmail.trim() || !clientPhone.trim()) {
      setStepError('Lengkapi data pemesan terlebih dahulu.');
      setStep(2);
      return;
    }
    setStepError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        order: OrderRecord;
        notificationLog: NotificationLog;
        hasAccount?: boolean;
      }>('/api/public/orders', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          items: resolvedRows.map((r) => ({
            productId: r.product.id,
            quantity: r.qty,
          })),
          clientName: clientName.trim(),
          clientEmail: clientEmail.trim(),
          clientPhone: clientPhone.trim(),
          partnerCode: partnerCode.trim() || undefined,
          voucherCode: appliedVoucher?.code || undefined,
          paymentMethodId: selectedMethod?.id || undefined,
          notes: notes.trim(),
        }),
      });
      onOrderCreated({
        order: res.order,
        notificationLog: res.notificationLog,
        hasAccount: Boolean(res.hasAccount),
        verifiedPhone: res.order.clientPhone || clientPhone.trim(),
        clearedCart: !isDirectMode,
      });
    } catch (err) {
      setStepError(err instanceof Error ? err.message : 'Gagal membuat pesanan.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-[#1D2129] transition-colors dark:bg-[#0F172A] dark:text-[#F8FAFC]">
      <header className="sticky top-0 z-20 border-b border-[#E6E8EC] bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-[#0F172A]/95">
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {brandLogoUrl && (
                <img
                  src={brandLogoUrl}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 shrink-0 rounded-lg border border-[#E6E8EC] bg-white object-contain p-0.5 dark:border-slate-700"
                />
              )}
              <div className="min-w-0">
                <div className="truncate font-display text-sm font-bold text-[#1D2129] sm:text-base dark:text-white">
                  Checkout
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {brandName}
                </div>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {!currentUser && (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex min-h-[36px] items-center rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-[#1D2129] whitespace-nowrap transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                Login
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {resolvedRows.length === 0 ? (
          <div className="mx-auto max-w-lg rounded-lg border border-[#E6E8EC] bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-[#60A5FA]">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <h1 className="mt-4 font-display text-lg font-bold">Keranjang Masih Kosong</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Pilih produk atau paket layanan dari katalog terlebih dahulu untuk melanjutkan ke halaman checkout.
            </p>
            <button
              type="button"
              onClick={onBackToCatalog}
              className="mt-5 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9]"
            >
              <span>Lihat Katalog</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Stepper Progress Bar */}
            <nav
              aria-label="Tahapan checkout"
              className="rounded-lg border border-[#E6E8EC] bg-white p-2 sm:p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <ol className="grid grid-cols-3 items-stretch gap-1.5 sm:gap-4">
                {CHECKOUT_STEPS.map((item) => {
                  const isDone = step > item.step;
                  const isCurrent = step === item.step;
                  const canJump = item.step <= step;
                  return (
                    <li key={item.step} className="flex">
                      <button
                        type="button"
                        disabled={!canJump}
                        title={isDone ? `Kembali ke tahap ${item.label}` : undefined}
                        onClick={() => {
                          if (canJump) {
                            setStepError('');
                            setStep(item.step);
                          }
                        }}
                        className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center transition-colors sm:flex-row sm:justify-start sm:gap-2.5 sm:px-3.5 sm:py-2.5 sm:text-left ${
                          isCurrent
                            ? 'border-[#1677FF] bg-[#EEF5FF]/70 text-[#1677FF] dark:border-[#60A5FA] dark:bg-blue-950/40 dark:text-[#60A5FA]'
                            : isDone
                              ? 'cursor-pointer border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:border-emerald-300 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'border-[#E6E8EC] bg-[#FAFAFB] text-slate-400 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-500'
                        }`}
                      >
                        <span
                          className={`font-mono-tabular inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold sm:h-6 sm:w-6 sm:text-xs ${
                            isCurrent
                              ? 'bg-[#1677FF] text-white dark:bg-[#3B82F6]'
                              : isDone
                                ? 'bg-[#52C41A] text-white'
                                : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {isDone ? <Check className="h-3 w-3 sm:h-3.5 sm:w-3.5" /> : item.step}
                        </span>
                        <span className="text-[11px] font-semibold leading-tight sm:text-sm sm:leading-normal">
                          {item.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>

            {/* Mobile Accordion Order Summary (Option 1: Top collapsible bar for comfortable thumb reach) */}
            <div className="lg:hidden rounded-lg border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                aria-expanded={mobileSummaryOpen}
                onClick={() => setMobileSummaryOpen((prev) => !prev)}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/50"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-[#60A5FA]">
                    <ShoppingBag className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D2129] dark:text-white">
                      <span>Ringkasan Pesanan</span>
                      <span className="font-mono-tabular text-[11px] font-normal text-slate-500 dark:text-slate-400">
                        ({totalQty} item)
                      </span>
                    </div>
                    <div className="truncate text-[11px]">
                      {voucherDiscountAmount > 0 && appliedVoucher ? (
                        <span className="font-medium text-[#52C41A]">
                          Voucher {appliedVoucher.code} · Hemat {formatRupiah(voucherDiscountAmount)}
                        </span>
                      ) : (
                        <span className="text-[#1677FF] dark:text-[#60A5FA]">
                          {mobileSummaryOpen
                            ? 'Ketuk untuk sembunyikan rincian'
                            : 'Lihat item & pakai kode voucher'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right">
                    {voucherDiscountAmount > 0 && (
                      <div className="font-mono-tabular text-[10px] text-slate-400 line-through">
                        {formatRupiah(totalAmount)}
                      </div>
                    )}
                    <div className="font-mono-tabular text-sm font-bold text-[#1677FF] dark:text-[#60A5FA]">
                      {formatRupiah(finalAmount)}
                    </div>
                  </div>
                  {mobileSummaryOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500" />
                  )}
                </div>
              </button>

              {mobileSummaryOpen && (
                <div className="border-t border-[#E6E8EC] p-4 dark:border-slate-800">
                  <div className="space-y-3">
                    {resolvedRows.map(({ product, qty, subtotal }) => (
                      <div key={product.id} className="flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {qty} × {formatRupiah(product.price)} ·{' '}
                            {getBillingSchemeLabel(product.billingScheme)}
                          </div>
                        </div>
                        <div className="font-mono-tabular shrink-0 font-semibold text-[#1D2129] dark:text-white">
                          {formatRupiah(subtotal)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Mobile Voucher Promo Box */}
                  <div className="mt-4 border-t border-[#E6E8EC] pt-3.5 dark:border-slate-800">
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                      <Ticket className="h-3.5 w-3.5 text-[#1677FF]" />
                      <span>Kode Voucher Promo (Opsional)</span>
                    </label>
                    {appliedVoucher ? (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                        <div className="min-w-0">
                          <div className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-300">
                            {appliedVoucher.code}
                          </div>
                          <div className="truncate text-[11px] text-emerald-600 dark:text-emerald-400">
                            {appliedVoucher.name} · Hemat {formatRupiah(voucherDiscountAmount)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedVoucher(null);
                            setVoucherInput('');
                            setVoucherError('');
                          }}
                          aria-label="Hapus voucher"
                          className="rounded p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex gap-2">
                        <input
                          type="text"
                          value={voucherInput}
                          onChange={(e) => {
                            setVoucherInput(e.target.value.toUpperCase());
                            if (voucherError) setVoucherError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleApplyVoucher();
                            }
                          }}
                          placeholder="Masukkan kode voucher"
                          className="font-mono-tabular h-8 min-w-0 flex-1 rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs uppercase focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          disabled={voucherLoading || !voucherInput.trim()}
                          onClick={() => void handleApplyVoucher()}
                          className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-[#1677FF] bg-[#EEF5FF] px-3 text-xs font-semibold text-[#1677FF] transition-colors hover:bg-[#DCE8FA] disabled:opacity-50 dark:border-[#60A5FA] dark:bg-blue-950/40 dark:text-[#60A5FA]"
                        >
                          {voucherLoading ? 'Cek...' : 'Terapkan'}
                        </button>
                      </div>
                    )}
                    {voucherError && (
                      <p className="mt-1.5 text-[11px] text-[#FF4D4F]">{voucherError}</p>
                    )}
                  </div>

                  <div className="mt-4 space-y-2 border-t border-[#E6E8EC] pt-3.5 text-xs dark:border-slate-800">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>Subtotal ({totalQty} paket)</span>
                      <span className="font-mono-tabular">{formatRupiah(totalAmount)}</span>
                    </div>
                    {voucherDiscountAmount > 0 && appliedVoucher && (
                      <div className="flex items-center justify-between text-[#52C41A]">
                        <span>Diskon Voucher ({appliedVoucher.code})</span>
                        <span className="font-mono-tabular font-semibold">
                          − {formatRupiah(voucherDiscountAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-dashed border-[#E6E8EC] pt-2.5 text-sm font-bold text-[#1D2129] dark:border-slate-700 dark:text-white">
                      <span>Total Tagihan</span>
                      <span className="font-mono-tabular text-base text-[#1677FF] dark:text-[#60A5FA]">
                        {formatRupiah(finalAmount)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Main Multi-Step Form */}
              <div className="space-y-4 lg:col-span-7">
                {stepError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                    {stepError}
                  </div>
                )}

                {step === 1 && (
                  <section className="space-y-5 rounded-lg border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
                      <div className="min-w-0">
                        <h1 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
                          1. Tinjau Pesanan &amp; Catatan
                        </h1>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Periksa daftar produk pilihan Anda, atur jumlah, dan tambahkan catatan kebutuhan proyek.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setProductSearch('');
                          setSelectedLineFilter('all');
                          setAddProductModalOpen(true);
                        }}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#1677FF] bg-[#EEF5FF] px-3 text-xs font-semibold text-[#1677FF] whitespace-nowrap transition-colors hover:bg-[#DCE8FA] dark:border-[#60A5FA] dark:bg-blue-950/40 dark:text-[#60A5FA] dark:hover:bg-blue-950/70"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Tambah Produk Lain</span>
                      </button>
                    </div>

                    <div className="divide-y divide-[#E6E8EC] rounded-lg border border-[#E6E8EC] dark:divide-slate-800 dark:border-slate-800">
                      {resolvedRows.map(({ product, qty, subtotal }) => (
                        <div
                          key={product.id}
                          className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="h-14 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#EEF5FF] dark:border-slate-700 dark:bg-slate-800">
                              {isSafeMediaUrl(product.thumbnailUrl) ? (
                                <img
                                  src={product.thumbnailUrl}
                                  alt={product.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-[#1677FF]">
                                  <Layers className="h-4 w-4" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {product.businessLineName} · {product.category}
                              </div>
                              <div className="truncate font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                                {product.name}
                              </div>
                              <div className="font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
                                {formatRupiah(product.price)}
                                {getBillingSchemeSuffix(product.billingScheme)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 sm:justify-end">
                            <div className="inline-flex items-center rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] dark:border-slate-700 dark:bg-slate-800">
                              <button
                                type="button"
                                onClick={() => onUpdateItemQty(product.id, qty - 1)}
                                disabled={qty <= 1}
                                aria-label={`Kurangi jumlah ${product.name}`}
                                className="inline-flex h-8 w-8 items-center justify-center text-slate-600 hover:text-[#1677FF] disabled:opacity-40 dark:text-slate-300"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="font-mono-tabular min-w-[2rem] text-center text-xs font-semibold">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => onUpdateItemQty(product.id, qty + 1)}
                                disabled={
                                  product.trackStock
                                    ? qty >= Math.max(1, product.stock ?? 1)
                                    : qty >= 100
                                }
                                aria-label={`Tambah jumlah ${product.name}`}
                                className="inline-flex h-8 w-8 items-center justify-center text-slate-600 hover:text-[#1677FF] disabled:opacity-40 dark:text-slate-300"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="font-mono-tabular min-w-[92px] text-right text-sm font-semibold text-[#1D2129] dark:text-white">
                              {formatRupiah(subtotal)}
                            </div>

                            {(!isDirectMode || resolvedRows.length > 1) && (
                              <button
                                type="button"
                                onClick={() => onRemoveItem(product.id)}
                                aria-label={`Hapus ${product.name}`}
                                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-[#FF4D4F] dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Catatan Kebutuhan Proyek (Opsional)
                      </label>
                      <textarea
                        rows={3}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Tanggal acara, nama domain yang diinginkan, atau detail fitur tambahan..."
                        className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Kode Partner / Reseller (Opsional)
                      </label>
                      <input
                        type="text"
                        value={partnerCode}
                        onChange={(e) => setPartnerCode(e.target.value)}
                        placeholder="Misal: PARTNER-NWO"
                        className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm uppercase focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                      {partnerCode.trim() && (
                        <p
                          className={`mt-1 text-[11px] ${
                            matchedPartner
                              ? 'text-[#52C41A]'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {matchedPartner
                            ? `Terhubung dengan partner: ${matchedPartner.name}`
                            : 'Kode partner tidak terdaftar (pesanan tetap diproses reguler)'}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={onBackToCatalog}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Beranda</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => goToStep(2)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9]"
                      >
                        <span>Lanjut ke Data Pemesan</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </section>
                )}

                {step === 2 && (
                  <section className="space-y-4 rounded-lg border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                    <div className="border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
                      <h2 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
                        2. Data Pemesan &amp; Penerima Invoice
                      </h2>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Invoice resmi dan link pembayaran akan dikirim langsung ke WhatsApp serta email Anda tanpa wajib membuat akun terlebih dahulu.
                      </p>
                    </div>

                    {currentUser ? (
                      <div className="flex items-center gap-2.5 rounded-lg border border-[#DCE8FA] bg-[#EEF5FF] px-3.5 py-2.5 text-xs text-[#1D2129] dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                        <UserCheck className="h-4 w-4 shrink-0 text-[#1677FF]" />
                        <span>
                          Terhubung sebagai <strong>{currentUser.name}</strong> ({currentUser.email}).
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                        <span>Sudah punya akun Portal Pelanggan?</span>
                        <button
                          type="button"
                          onClick={onOpenLogin}
                          className="font-semibold text-[#1677FF] hover:underline dark:text-[#60A5FA]"
                        >
                          Login untuk isi otomatis
                        </button>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Nama Lengkap / Nama Perusahaan
                      </label>
                      <input
                        type="text"
                        required
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="Contoh: PT Maju Bersama atau Budi Santoso"
                        className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Email Invoice
                        </label>
                        <input
                          type="email"
                          required
                          value={clientEmail}
                          onChange={(e) => setClientEmail(e.target.value)}
                          placeholder="email@domain.com"
                          className="mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Nomor WhatsApp Aktif
                        </label>
                        <input
                          type="tel"
                          required
                          value={clientPhone}
                          onChange={(e) => setClientPhone(e.target.value)}
                          placeholder="081234567890"
                          className="font-mono-tabular mt-1.5 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => goToStep(1)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Kembali</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => goToStep(3)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9]"
                      >
                        <span>Lanjut ke Pembayaran</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </section>
                )}

                {step === 3 && (
                  <form
                    onSubmit={handleSubmitOrder}
                    className="space-y-5 rounded-lg border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
                      <h2 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
                        3. Metode Pembayaran &amp; Konfirmasi
                      </h2>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Pilih rekening tujuan atau QRIS yang ingin dilampirkan pada invoice resmi Anda.
                      </p>
                    </div>

                    {catalogPaymentMethods.length === 0 ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                        Belum ada metode pembayaran yang diaktifkan di katalog. Pesanan tetap dapat diterbitkan dan detail rekening akan dikirimkan oleh admin.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {catalogPaymentMethods.map((method) => {
                          const isSelected = selectedMethod?.id === method.id;
                          return (
                            <label
                              key={method.id}
                              className={`block cursor-pointer rounded-lg border p-3.5 transition-colors ${
                                isSelected
                                  ? 'border-[#1677FF] bg-[#EEF5FF]/60 dark:border-[#60A5FA] dark:bg-blue-950/30'
                                  : 'border-[#E6E8EC] bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <input
                                    type="radio"
                                    name="paymentMethod"
                                    value={method.id}
                                    checked={isSelected}
                                    onChange={() => setSelectedPaymentMethodId(method.id)}
                                    className="h-4 w-4 accent-[#1677FF]"
                                  />
                                  <BankLogoBadge
                                    bankLogoSlug={method.bankLogoSlug}
                                    bankName={method.bankName}
                                    accountType={method.accountType}
                                    size="sm"
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[#1D2129] sm:text-sm dark:text-white">
                                      {method.name}
                                    </div>
                                    <div className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                                      {method.bankName}
                                      {method.accountNumber && method.accountNumber !== '-'
                                        ? ` · ${method.accountNumber}`
                                        : ''}{' '}
                                      · a.n. {method.accountHolder}
                                    </div>
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="mt-1 h-4 w-4 shrink-0 text-[#1677FF]" />
                                )}
                              </div>

                              {isSelected && method.instructions && (
                                <p className="mt-2.5 border-t border-[#DCE8FA] pt-2 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                                  {method.instructions}
                                </p>
                              )}

                              {isSelected &&
                                (method.accountType === 'qris' || method.bankLogoSlug === 'qris') &&
                                (() => {
                                  const resolvedQrisUrl = resolveMediaUrl(method.qrisImageUrl);
                                  const hasValidQris =
                                    Boolean(resolvedQrisUrl) &&
                                    isSafeMediaUrl(resolvedQrisUrl) &&
                                    !failedQrisIds[method.id];
                                  if (hasValidQris) {
                                    return (
                                      <div className="mt-3 flex flex-col gap-3 rounded-lg border border-[#E6E8EC] bg-white p-3.5 sm:flex-row sm:items-center dark:border-slate-700 dark:bg-slate-800">
                                        <img
                                          src={resolvedQrisUrl}
                                          alt={`QRIS ${method.name}`}
                                          referrerPolicy="no-referrer"
                                          onError={() =>
                                            setFailedQrisIds((prev) => ({
                                              ...prev,
                                              [method.id]: true,
                                            }))
                                          }
                                          className="mx-auto h-44 w-44 shrink-0 rounded-lg border border-[#E6E8EC] bg-white object-contain p-1.5 sm:mx-0 sm:h-40 sm:w-40 dark:border-slate-700"
                                        />
                                        <div className="space-y-1 text-center text-[11px] leading-relaxed text-slate-500 sm:text-left dark:text-slate-400">
                                          <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#1D2129] sm:justify-start dark:text-white">
                                            <QrCode className="h-3.5 w-3.5 text-[#1677FF]" />
                                            <span>QRIS {method.name}</span>
                                          </div>
                                          <div>
                                            a.n. <strong className="text-[#1D2129] dark:text-slate-200">{method.accountHolder}</strong>
                                            {method.accountNumber && method.accountNumber !== '-'
                                              ? ` · NMID ${method.accountNumber}`
                                              : ''}
                                          </div>
                                          <p>
                                            Scan kode QRIS di samping melalui e-wallet atau mobile banking Anda. Gambar QRIS ini juga otomatis dilampirkan pada invoice setelah klik <strong>Buat Pesanan</strong>.
                                          </p>
                                        </div>
                                      </div>
                                    );
                                  }
                                  return (
                                    <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-dashed border-[#E6E8EC] bg-[#FAFAFB] px-3 py-2.5 text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                                      <QrCode className="h-4 w-4 shrink-0 text-slate-400" />
                                      <span>
                                        Gambar QRIS belum tersedia dari dashboard Kas &amp; Bank. Anda tetap dapat membuat pesanan dan melihat instruksi pembayaran pada halaman invoice.
                                      </span>
                                    </div>
                                  );
                                })()}
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {/* Confirm buyer details */}
                    <div className="rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-4 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                      <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-2 dark:border-slate-700">
                        <span className="font-semibold text-[#1D2129] dark:text-white">
                          Konfirmasi Data Pemesan
                        </span>
                        <button
                          type="button"
                          onClick={() => goToStep(2)}
                          className="text-[11px] font-medium text-[#1677FF] hover:underline"
                        >
                          Ubah
                        </button>
                      </div>
                      <dl className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <dt className="text-slate-500">Nama</dt>
                          <dd className="font-medium text-[#1D2129] dark:text-white">
                            {clientName}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">WhatsApp</dt>
                          <dd className="font-mono-tabular font-medium text-[#1D2129] dark:text-white">
                            {clientPhone}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Email Invoice</dt>
                          <dd className="font-medium text-[#1D2129] dark:text-white">
                            {clientEmail}
                          </dd>
                        </div>
                        {matchedPartner && (
                          <div>
                            <dt className="text-slate-500">Partner</dt>
                            <dd className="font-mono-tabular font-medium text-[#1D2129] dark:text-white">
                              {matchedPartner.code}
                            </dd>
                          </div>
                        )}
                      </dl>
                      {notes.trim() && (
                        <div className="mt-2.5 border-t border-[#E6E8EC] pt-2 dark:border-slate-700">
                          <span className="text-slate-500">Catatan: </span>
                          <span className="text-[#1D2129] dark:text-slate-200">{notes}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => goToStep(2)}
                        disabled={submitting}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Kembali</span>
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
                      >
                        {submitting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Memproses...</span>
                          </>
                        ) : (
                          <>
                            <CreditCard className="h-3.5 w-3.5" />
                            <span>Buat Pesanan</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Sticky Right Column: Ringkasan Pesanan (Desktop) */}
              <aside className="hidden lg:block lg:col-span-5">
                <div className="sticky top-24 rounded-lg border border-[#E6E8EC] bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
                    <h2 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                      Ringkasan Pesanan
                    </h2>
                    <span className="font-mono-tabular text-xs text-slate-500">
                      {totalQty} item
                    </span>
                  </div>

                  <div className="mt-4 space-y-3">
                    {resolvedRows.map(({ product, qty, subtotal }) => (
                      <div key={product.id} className="flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {qty} × {formatRupiah(product.price)} ·{' '}
                            {getBillingSchemeLabel(product.billingScheme)}
                          </div>
                        </div>
                        <div className="font-mono-tabular shrink-0 font-semibold text-[#1D2129] dark:text-white">
                          {formatRupiah(subtotal)}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Voucher Promo Box */}
                  <div className="mt-4 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                      <Ticket className="h-3.5 w-3.5 text-[#1677FF]" />
                      <span>Kode Voucher Promo (Opsional)</span>
                    </label>
                    {appliedVoucher ? (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                        <div className="min-w-0">
                          <div className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-300">
                            {appliedVoucher.code}
                          </div>
                          <div className="truncate text-[11px] text-emerald-600 dark:text-emerald-400">
                            {appliedVoucher.name} · Hemat {formatRupiah(voucherDiscountAmount)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedVoucher(null);
                            setVoucherInput('');
                            setVoucherError('');
                          }}
                          aria-label="Hapus voucher"
                          className="rounded p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex gap-2">
                        <input
                          type="text"
                          value={voucherInput}
                          onChange={(e) => {
                            setVoucherInput(e.target.value.toUpperCase());
                            if (voucherError) setVoucherError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleApplyVoucher();
                            }
                          }}
                          placeholder="Masukkan kode voucher"
                          className="font-mono-tabular h-8 min-w-0 flex-1 rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs uppercase focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                        <button
                          type="button"
                          disabled={voucherLoading || !voucherInput.trim()}
                          onClick={() => void handleApplyVoucher()}
                          className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-[#1677FF] bg-[#EEF5FF] px-3 text-xs font-semibold text-[#1677FF] transition-colors hover:bg-[#DCE8FA] disabled:opacity-50 dark:border-[#60A5FA] dark:bg-blue-950/40 dark:text-[#60A5FA]"
                        >
                          {voucherLoading ? 'Cek...' : 'Terapkan'}
                        </button>
                      </div>
                    )}
                    {voucherError && (
                      <p className="mt-1.5 text-[11px] text-[#FF4D4F]">{voucherError}</p>
                    )}
                  </div>

                  <div className="mt-4 space-y-2 border-t border-[#E6E8EC] pt-4 text-xs dark:border-slate-800">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>Subtotal ({totalQty} paket)</span>
                      <span className="font-mono-tabular">{formatRupiah(totalAmount)}</span>
                    </div>
                    {voucherDiscountAmount > 0 && appliedVoucher && (
                      <div className="flex items-center justify-between text-[#52C41A]">
                        <span>Diskon Voucher ({appliedVoucher.code})</span>
                        <span className="font-mono-tabular font-semibold">
                          − {formatRupiah(voucherDiscountAmount)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-dashed border-[#E6E8EC] pt-2.5 text-sm font-bold text-[#1D2129] dark:border-slate-700 dark:text-white">
                      <span>Total Tagihan</span>
                      <span className="font-mono-tabular text-base text-[#1677FF] dark:text-[#60A5FA]">
                        {formatRupiah(finalAmount)}
                      </span>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}
      </main>

      {/* Modal Popup List Produk */}
      {addProductModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-add-product-title"
          onClick={() => setAddProductModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-xl border border-[#E6E8EC] bg-white shadow-xl sm:max-w-2xl sm:rounded-lg dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
              <div>
                <h2
                  id="checkout-add-product-title"
                  className="font-display text-sm font-bold text-[#1D2129] sm:text-base dark:text-white"
                >
                  Pilih Produk Tambahan
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tambahkan paket atau layanan lain ke pesanan Anda tanpa meninggalkan halaman ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddProductModalOpen(false)}
                aria-label="Tutup daftar produk"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E6E8EC] text-slate-500 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search & Business Line Filter */}
            <div className="space-y-2.5 border-b border-[#E6E8EC] bg-[#FAFAFB] px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Cari nama produk, kategori, atau lini bisnis..."
                  className="h-9 w-full rounded-lg border border-[#E6E8EC] bg-white pl-9 pr-3 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              {businessLineTabs.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedLineFilter('all')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      selectedLineFilter === 'all'
                        ? 'bg-[#1677FF] text-white'
                        : 'border border-[#E6E8EC] bg-white text-slate-600 hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Semua
                  </button>
                  {businessLineTabs.map((lineName) => (
                    <button
                      key={lineName}
                      type="button"
                      onClick={() => setSelectedLineFilter(lineName)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        selectedLineFilter === lineName
                          ? 'bg-[#1677FF] text-white'
                          : 'border border-[#E6E8EC] bg-white text-slate-600 hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {lineName}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Product List */}
            <div className="min-h-0 flex-1 divide-y divide-[#E6E8EC] overflow-y-auto dark:divide-slate-800">
              {filteredModalProducts.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada produk yang sesuai dengan pencarian Anda.
                </div>
              ) : (
                filteredModalProducts.map((product) => {
                  const selectedQty = selectedQtyByProductId.get(product.id) ?? 0;
                  const outOfStock = Boolean(product.trackStock && (product.stock ?? 0) <= 0);
                  const reachedMax = Boolean(
                    product.trackStock && selectedQty >= Math.max(0, product.stock ?? 0),
                  );
                  return (
                    <div
                      key={product.id}
                      className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-[#FAFAFB] sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/40"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="h-12 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#EEF5FF] dark:border-slate-700 dark:bg-slate-800">
                          {isSafeMediaUrl(product.thumbnailUrl) ? (
                            <img
                              src={product.thumbnailUrl}
                              alt={product.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#1677FF]">
                              <Layers className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {product.businessLineName} · {product.category}
                          </div>
                          <div className="truncate font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                            {product.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono-tabular font-bold text-[#1677FF] dark:text-[#60A5FA]">
                              {formatRupiah(product.price)}
                              {getBillingSchemeSuffix(product.billingScheme)}
                            </span>
                            {product.trackStock && (
                              <span
                                className={`text-[11px] ${
                                  outOfStock ? 'text-[#FF4D4F]' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {outOfStock ? 'Stok habis' : `Stok: ${product.stock ?? 0}`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-2">
                        {selectedQty > 0 && (
                          <span className="font-mono-tabular rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                            Di pesanan: {selectedQty}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={outOfStock || reachedMax}
                          onClick={() => onAddItem(product.id, 1)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1677FF] px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0958D9] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{selectedQty > 0 ? 'Tambah +1' : 'Tambah'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between gap-3 border-t border-[#E6E8EC] bg-[#FAFAFB] px-5 py-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                  {totalQty} item
                </span>{' '}
                · Total{' '}
                <span className="font-mono-tabular font-bold text-[#1677FF] dark:text-[#60A5FA]">
                  {formatRupiah(finalAmount)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAddProductModalOpen(false)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9]"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Selesai</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
