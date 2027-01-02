import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Pencil,
  Plus,
  Power,
  Shuffle,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah } from '../lib/api.ts';
import {
  getJakartaTodayDateStr,
  isVoucherExpired,
  isVoucherQuotaExhausted,
  isVoucherScheduled,
  normalizeVoucherCode,
} from '../lib/voucher.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  PublicUser,
  VoucherDiscountType,
  VoucherRecord,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface VoucherSectionProps {
  authToken: string;
  currentUser: PublicUser;
  vouchers: VoucherRecord[];
  businessLines: BusinessLine[];
  onRefresh: () => Promise<void>;
}

type VoucherStatusFilter = 'all' | 'active' | 'inactive' | 'expired' | 'scheduled';

function getVoucherStatusMeta(
  voucher: VoucherRecord,
  todayStr: string,
): { key: Exclude<VoucherStatusFilter, 'all'>; label: string; colorClass: string } {
  if (!voucher.isActive) {
    return {
      key: 'inactive',
      label: 'Nonaktif',
      colorClass: 'text-slate-500 dark:text-slate-400',
    };
  }
  if (isVoucherExpired(voucher, todayStr) || isVoucherQuotaExhausted(voucher)) {
    return {
      key: 'expired',
      label: isVoucherQuotaExhausted(voucher) ? 'Kuota Habis' : 'Kedaluwarsa',
      colorClass: 'text-[#FF4D4F]',
    };
  }
  if (isVoucherScheduled(voucher, todayStr)) {
    return {
      key: 'scheduled',
      label: 'Terjadwal',
      colorClass: 'text-[#FAAD14]',
    };
  }
  return {
    key: 'active',
    label: 'Aktif',
    colorClass: 'text-[#52C41A]',
  };
}

function generateRandomVoucherCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 5; i += 1) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `MCD-${suffix}`;
}

export function VoucherSection({
  authToken,
  currentUser,
  vouchers,
  businessLines,
  onRefresh,
}: VoucherSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();

  const canManage = currentUser.role === 'super_admin' || currentUser.role === 'admin';
  const todayStr = getJakartaTodayDateStr();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<VoucherStatusFilter>('all');
  const [pageSize, setPageSize] = useState(10);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingVoucher, setEditingVoucher] = useState<VoucherRecord | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<VoucherDiscountType>('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [minPurchaseAmount, setMinPurchaseAmount] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [selectedLines, setSelectedLines] = useState<BusinessLineKey[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!modalOpen) return;
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
      window.removeEventListener('keydown', handleKey);
    };
  }, [modalOpen, saving]);

  const kpi = useMemo(() => {
    let activeCount = 0;
    let expiredOrExhaustedCount = 0;
    let totalUsed = 0;
    for (const v of vouchers) {
      totalUsed += Math.max(0, v.usedCount || 0);
      const st = getVoucherStatusMeta(v, todayStr).key;
      if (st === 'active') activeCount += 1;
      if (st === 'expired') expiredOrExhaustedCount += 1;
    }
    return {
      total: vouchers.length,
      activeCount,
      expiredOrExhaustedCount,
      totalUsed,
    };
  }, [vouchers, todayStr]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vouchers.filter((v) => {
      const statusKey = getVoucherStatusMeta(v, todayStr).key;
      const matchStatus = statusFilter === 'all' || statusKey === statusFilter;
      const matchQ =
        !q ||
        v.code.toLowerCase().includes(q) ||
        v.name.toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q);
      return matchStatus && matchQ;
    }).sort((a, b) =>
      compareNewestFirst(a.createdAt, b.createdAt, a.updatedAt, b.updatedAt, a.code, b.code),
    );
  }, [vouchers, searchQuery, statusFilter, todayStr]);

  const visibleRows = useMemo(() => filtered.slice(0, pageSize), [filtered, pageSize]);

  function openCreateModal() {
    setEditingVoucher(null);
    setCode(generateRandomVoucherCode());
    setName('');
    setDescription('');
    setDiscountType('percent');
    setDiscountValue('10');
    setMaxDiscountAmount('');
    setMinPurchaseAmount('');
    setUsageLimit('');
    setSelectedLines([]);
    setStartDate('');
    setEndDate('');
    setIsActive(true);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(voucher: VoucherRecord) {
    setEditingVoucher(voucher);
    setCode(voucher.code);
    setName(voucher.name);
    setDescription(voucher.description || '');
    setDiscountType(voucher.discountType);
    setDiscountValue(String(voucher.discountValue));
    setMaxDiscountAmount(
      voucher.maxDiscountAmount && voucher.maxDiscountAmount > 0
        ? String(voucher.maxDiscountAmount)
        : '',
    );
    setMinPurchaseAmount(
      voucher.minPurchaseAmount > 0 ? String(voucher.minPurchaseAmount) : '',
    );
    setUsageLimit(
      voucher.usageLimit && voucher.usageLimit > 0 ? String(voucher.usageLimit) : '',
    );
    setSelectedLines(voucher.businessLineKeys ? [...voucher.businessLineKeys] : []);
    setStartDate(voucher.startDate || '');
    setEndDate(voucher.endDate || '');
    setIsActive(voucher.isActive);
    setFormError('');
    setModalOpen(true);
  }

  function toggleBusinessLine(key: BusinessLineKey) {
    setSelectedLines((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  async function handleCopyCode(targetCode: string) {
    try {
      await navigator.clipboard.writeText(targetCode);
      setCopiedCode(targetCode);
      window.setTimeout(() => {
        setCopiedCode((curr) => (curr === targetCode ? null : curr));
      }, 1500);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setFormError('');

    const cleanCode = normalizeVoucherCode(code);
    if (!cleanCode || !/^[A-Z0-9_-]{3,32}$/.test(cleanCode)) {
      setFormError('Kode voucher harus 3-32 karakter (huruf, angka, tanda - atau _).');
      return;
    }
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Nama voucher wajib diisi.');
      return;
    }
    const numValue = Math.round(Number(discountValue) || 0);
    if (numValue <= 0) {
      setFormError('Nilai diskon harus lebih dari 0.');
      return;
    }
    if (discountType === 'percent' && numValue > 100) {
      setFormError('Diskon persentase tidak boleh lebih dari 100%.');
      return;
    }
    if (startDate && endDate && endDate < startDate) {
      setFormError('Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.');
      return;
    }

    const parsedMaxDiscount =
      discountType === 'percent' && Number(maxDiscountAmount) > 0
        ? Math.round(Number(maxDiscountAmount))
        : null;
    const parsedMinPurchase =
      Number(minPurchaseAmount) > 0 ? Math.round(Number(minPurchaseAmount)) : 0;
    const parsedUsageLimit =
      Number(usageLimit) > 0 ? Math.round(Number(usageLimit)) : null;

    setSaving(true);
    try {
      if (editingVoucher) {
        await apiFetch<{ voucher: VoucherRecord }>(`/api/vouchers/${editingVoucher.id}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            code: cleanCode,
            name: cleanName,
            description: description.trim(),
            discountType,
            discountValue: numValue,
            maxDiscountAmount: parsedMaxDiscount,
            minPurchaseAmount: parsedMinPurchase,
            usageLimit: parsedUsageLimit,
            businessLineKeys: selectedLines,
            startDate: startDate || null,
            endDate: endDate || null,
            isActive,
          }),
        });
      } else {
        await apiFetch<{ voucher: VoucherRecord }>('/api/vouchers', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify({
            code: cleanCode,
            name: cleanName,
            description: description.trim(),
            discountType,
            discountValue: numValue,
            maxDiscountAmount: parsedMaxDiscount ?? undefined,
            minPurchaseAmount: parsedMinPurchase,
            usageLimit: parsedUsageLimit ?? undefined,
            businessLineKeys: selectedLines,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            isActive,
          }),
        });
      }

      setModalOpen(false);
      await onRefresh();
      await showAlert({
        variant: 'success',
        title: editingVoucher ? 'Voucher Diperbarui' : 'Voucher Ditambahkan',
        message: `Voucher ${cleanCode} siap digunakan pada transaksi penjualan dan checkout.`,
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan voucher.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(voucher: VoucherRecord) {
    if (!canManage) return;
    setBusyId(voucher.id);
    try {
      await apiFetch(`/api/vouchers/${voucher.id}`, {
        method: 'PATCH',
        token: authToken,
        body: JSON.stringify({ isActive: !voucher.isActive }),
      });
      await onRefresh();
    } catch (err) {
      await showAlert({
        variant: 'error',
        title: 'Gagal Mengubah Status',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan saat memperbarui voucher.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(voucher: VoucherRecord) {
    if (!canManage) return;
    const ok = await confirm({
      title: `Hapus Voucher ${voucher.code}?`,
      message:
        'Kode voucher yang dihapus tidak lagi dapat digunakan oleh pelanggan di halaman Checkout maupun Sales Order.',
      confirmLabel: 'Hapus Voucher',
      cancelLabel: 'Batal',
      variant: 'delete',
    });
    if (!ok) return;

    loading.start('Menghapus voucher...');
    try {
      await apiFetch(`/api/vouchers/${voucher.id}`, {
        method: 'DELETE',
        token: authToken,
      });
      await onRefresh();
      loading.stop();
      await showAlert({
        variant: 'success',
        title: 'Voucher Dihapus',
        message: `Voucher ${voucher.code} berhasil dihapus.`,
      });
    } catch (err) {
      loading.stop();
      await showAlert({
        variant: 'error',
        title: 'Gagal Menghapus Voucher',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan saat menghapus voucher.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#1D2129] dark:text-white">
            Voucher Penjualan
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Kelola kode promo diskon persentase atau potongan nominal untuk Checkout katalog dan Sales Order.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[#0958D9]"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Voucher</span>
          </button>
        )}
      </div>

      {/* KPI Ringkasan */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Voucher</div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-bold text-[#1D2129] dark:text-white">
            {kpi.total}
          </div>
        </div>
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Voucher Aktif</div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-bold text-[#52C41A]">
            {kpi.activeCount}
          </div>
        </div>
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Klaim / Dipakai</div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-bold text-[#1677FF]">
            {kpi.totalUsed}
          </div>
        </div>
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Kedaluwarsa / Habis</div>
          <div className="font-mono-tabular mt-1.5 text-2xl font-bold text-[#FAAD14]">
            {kpi.expiredOrExhaustedCount}
          </div>
        </div>
      </div>

      {/* Filter & Pencarian */}
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode voucher atau nama promo..."
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as VoucherStatusFilter)}
              aria-label="Filter status voucher"
              className="min-h-[36px] rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="scheduled">Terjadwal</option>
              <option value="inactive">Nonaktif</option>
              <option value="expired">Kedaluwarsa / Kuota Habis</option>
            </select>
          </div>
        }
      />

      {/* Tabel Voucher */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {visibleRows.length === 0 ? (
          <div className="p-10 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-[#EEF5FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-[#60A5FA]">
              <Ticket className="h-5 w-5" />
            </div>
            <h2 className="mt-3 font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              {vouchers.length === 0 ? 'Belum Ada Voucher Promo' : 'Voucher Tidak Ditemukan'}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              {vouchers.length === 0
                ? 'Buat voucher diskon pertama Anda agar pelanggan dapat memasukkan kode promo di halaman Checkout maupun Sales Order.'
                : 'Coba ubah kata kunci pencarian atau filter status untuk melihat voucher lainnya.'}
            </p>
            {vouchers.length === 0 && canManage && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9]"
              >
                <Plus className="h-4 w-4" />
                <span>Buat Voucher Pertama</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Kode Voucher</th>
                  <th className="px-4 py-3">Nama Promo</th>
                  <th className="px-4 py-3 text-right">Diskon</th>
                  <th className="px-4 py-3">Ketentuan</th>
                  <th className="px-4 py-3 text-right">Pemakaian</th>
                  <th className="px-4 py-3">Masa Berlaku</th>
                  <th className="px-4 py-3">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {visibleRows.map((voucher) => {
                  const statusMeta = getVoucherStatusMeta(voucher, todayStr);
                  const lineNames =
                    voucher.businessLineKeys && voucher.businessLineKeys.length > 0
                      ? voucher.businessLineKeys
                          .map(
                            (k) => businessLines.find((b) => b.key === k)?.name || k,
                          )
                          .join(', ')
                      : 'Semua lini bisnis';

                  return (
                    <tr
                      key={voucher.id}
                      className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-tabular font-bold text-[#1677FF] dark:text-[#60A5FA]">
                            {voucher.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyCode(voucher.code)}
                            title="Salin kode voucher"
                            className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#1677FF] dark:hover:bg-slate-800"
                          >
                            {copiedCode === voucher.code ? (
                              <Check className="h-3 w-3 text-[#52C41A]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-[#1D2129] dark:text-white">
                          {voucher.name}
                        </div>
                        {voucher.description && (
                          <div className="mt-0.5 line-clamp-2 max-w-[240px] text-[11px] text-slate-500 dark:text-slate-400">
                            {voucher.description}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right align-top">
                        <div className="font-mono-tabular font-bold text-[#1D2129] dark:text-white">
                          {voucher.discountType === 'percent'
                            ? `${voucher.discountValue}%`
                            : formatRupiah(voucher.discountValue)}
                        </div>
                        {voucher.discountType === 'percent' &&
                          voucher.maxDiscountAmount &&
                          voucher.maxDiscountAmount > 0 && (
                            <div className="font-mono-tabular mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              Maks. {formatRupiah(voucher.maxDiscountAmount)}
                            </div>
                          )}
                      </td>

                      <td className="px-4 py-3 align-top text-[11px] text-slate-600 dark:text-slate-300">
                        <div>
                          Min. belanja:{' '}
                          <span className="font-mono-tabular font-semibold">
                            {voucher.minPurchaseAmount > 0
                              ? formatRupiah(voucher.minPurchaseAmount)
                              : 'Tanpa minimum'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                          Berlaku: {lineNames}
                        </div>
                      </td>

                      <td className="font-mono-tabular px-4 py-3 text-right align-top font-semibold text-[#1D2129] dark:text-white">
                        {voucher.usedCount || 0}
                        {voucher.usageLimit && voucher.usageLimit > 0
                          ? ` / ${voucher.usageLimit}`
                          : ' / ∞'}
                      </td>

                      <td className="font-mono-tabular px-4 py-3 align-top text-[11px] text-slate-600 dark:text-slate-300">
                        {!voucher.startDate && !voucher.endDate ? (
                          <span>Selamanya</span>
                        ) : (
                          <span>
                            {voucher.startDate ? formatDateShort(voucher.startDate) : 'Sekarang'}
                            {' – '}
                            {voucher.endDate ? formatDateShort(voucher.endDate) : 'Tanpa batas'}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top">
                        <span className={`font-semibold ${statusMeta.colorClass}`}>
                          {statusMeta.label}
                        </span>
                      </td>

                      {canManage && (
                        <td className="px-4 py-3 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={busyId === voucher.id}
                              onClick={() => void handleToggleActive(voucher)}
                              title={voucher.isActive ? 'Nonaktifkan voucher' : 'Aktifkan voucher'}
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#1677FF] disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(voucher)}
                              title="Edit voucher"
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(voucher)}
                              title="Hapus voucher"
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-[#FF4D4F] dark:text-slate-400 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="voucher-modal-title"
          onClick={() => {
            if (!saving) setModalOpen(false);
          }}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-[#1677FF]" />
                <h2
                  id="voucher-modal-title"
                  className="font-display text-base font-bold text-[#1D2129] dark:text-white"
                >
                  {editingVoucher ? `Edit Voucher ${editingVoucher.code}` : 'Tambah Voucher Baru'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                aria-label="Tutup modal voucher"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Kode Voucher *
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="HEMAT20"
                      className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm font-bold uppercase focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setCode(generateRandomVoucherCode())}
                      title="Buat kode acak"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-2.5 py-2 text-[11px] font-medium text-slate-600 hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      <span>Acak</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Nama Promo *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Promo Awal Tahun 20%"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300">
                  Deskripsi (Opsional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Potongan spesial untuk pembelian paket undangan & aplikasi"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Tipe Diskon *
                  </label>
                  <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-1 dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setDiscountType('percent')}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        discountType === 'percent'
                          ? 'bg-white text-[#1677FF] shadow-sm dark:bg-slate-700 dark:text-[#60A5FA]'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                      }`}
                    >
                      Persentase (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountType('nominal')}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        discountType === 'nominal'
                          ? 'bg-white text-[#1677FF] shadow-sm dark:bg-slate-700 dark:text-[#60A5FA]'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                      }`}
                    >
                      Nominal (Rp)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    {discountType === 'percent' ? 'Besaran Diskon (%) *' : 'Nominal Potongan (Rp) *'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={discountType === 'percent' ? 100 : undefined}
                    required
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder={discountType === 'percent' ? '20' : '50000'}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {discountType === 'percent' && (
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300">
                      Maks. Potongan (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={maxDiscountAmount}
                      onChange={(e) => setMaxDiscountAmount(e.target.value)}
                      placeholder="Tanpa batas"
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Min. Belanja (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={minPurchaseAmount}
                    onChange={(e) => setMinPurchaseAmount(e.target.value)}
                    placeholder="0"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Kuota Pemakaian
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={usageLimit}
                    onChange={(e) => setUsageLimit(e.target.value)}
                    placeholder="Tanpa batas"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Tanggal Mulai (Opsional)
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300">
                    Tanggal Berakhir (Opsional)
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="font-medium text-slate-700 dark:text-slate-300">
                    Berlaku Untuk Lini Bisnis
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {selectedLines.length === 0
                      ? 'Semua lini bisnis'
                      : `${selectedLines.length} lini dipilih`}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {businessLines.map((bl) => {
                    const active = selectedLines.includes(bl.key);
                    return (
                      <button
                        key={bl.id}
                        type="button"
                        onClick={() => toggleBusinessLine(bl.key)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-[#1677FF] bg-[#EEF5FF] text-[#1677FF] dark:border-[#60A5FA] dark:bg-blue-950/50 dark:text-[#60A5FA]'
                            : 'border-[#E6E8EC] bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {bl.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <div className="font-semibold text-[#1D2129] dark:text-white">
                    Aktifkan Voucher
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Voucher aktif dapat langsung diklaim pelanggan saat Checkout atau Sales Order.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
              </label>

              <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="min-h-[38px] rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[38px] rounded-lg bg-[#1677FF] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingVoucher ? 'Simpan Perubahan' : 'Simpan Voucher'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
