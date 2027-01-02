import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  Landmark,
  Lock,
  Pencil,
  Plus,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateShort, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import {
  FINLOGO_GROUP_LABELS,
  FINLOGO_OPTIONS,
  resolveFinLogo,
  type FinLogoGroup,
} from '../lib/finlogos.ts';
import type { CashBankAccount, CashBankAccountType, PublicUser } from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface CashBankSectionProps {
  authToken: string;
  currentUser: PublicUser;
  accounts: CashBankAccount[];
  onRefresh: () => Promise<void>;
}

const ACCOUNT_TYPE_LABELS: Record<CashBankAccountType, string> = {
  bank: 'Bank Transfer',
  qris: 'QRIS',
  ewallet: 'E-Wallet',
  virtual_account: 'Virtual Account',
  cash: 'Kas Tunai',
};

const EMPTY_FORM = {
  code: '',
  name: '',
  accountType: 'bank' as CashBankAccountType,
  bankName: '',
  bankLogoSlug: '',
  accountNumber: '',
  accountHolder: 'Media Creative Digital',
  instructions: '',
  qrisImageUrl: '',
  showInDashboard: true,
  showInCatalog: false,
  isActive: true,
};

export function CashBankSection({
  authToken,
  currentUser,
  accounts,
  onRefresh,
}: CashBankSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | CashBankAccountType>('all');
  const [channelFilter, setChannelFilter] = useState<'all' | 'dashboard' | 'catalog'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [pageSize, setPageSize] = useState(10);

  const [detailAccount, setDetailAccount] = useState<CashBankAccount | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<CashBankAccount | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingQris, setUploadingQris] = useState(false);

  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState<CashBankAccount | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [bankDropdownOpen, setBankDropdownOpen] = useState(false);
  const [bankSearch, setBankSearch] = useState('');
  const [manualBankMode, setManualBankMode] = useState(false);
  const bankDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!bankDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (bankDropdownRef.current && !bankDropdownRef.current.contains(e.target as Node)) {
        setBankDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [bankDropdownOpen]);

  const canManage = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  // Lock background page scroll while any modal is open
  useEffect(() => {
    if (!formOpen && !detailAccount && !confirmDeleteAccount) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [formOpen, detailAccount, confirmDeleteAccount]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      const matchType = typeFilter === 'all' || acc.accountType === typeFilter;
      const matchChannel =
        channelFilter === 'all' ||
        (channelFilter === 'dashboard' && acc.showInDashboard) ||
        (channelFilter === 'catalog' && acc.showInCatalog);
      const matchStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && acc.isActive) ||
        (statusFilter === 'inactive' && !acc.isActive);
      const matchSearch =
        !q ||
        acc.code.toLowerCase().includes(q) ||
        acc.name.toLowerCase().includes(q) ||
        acc.bankName.toLowerCase().includes(q) ||
        acc.accountNumber.toLowerCase().includes(q) ||
        acc.accountHolder.toLowerCase().includes(q);
      return matchType && matchChannel && matchStatus && matchSearch;
    });
  }, [accounts, searchQuery, typeFilter, channelFilter, statusFilter]);

  const displayedAccounts = useMemo(
    () => filteredAccounts.slice(0, pageSize),
    [filteredAccounts, pageSize],
  );

  const summaryCounts = useMemo(() => {
    const total = accounts.length;
    const activeDashboard = accounts.filter((a) => a.isActive && a.showInDashboard).length;
    const activeCatalog = accounts.filter((a) => a.isActive && a.showInCatalog).length;
    return { total, activeDashboard, activeCatalog };
  }, [accounts]);

  const nextAutoCode = useMemo(() => {
    let maxNum = accounts.length;
    for (const acc of accounts) {
      const m = /^KB(\d+)$/i.exec(acc.code.trim());
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    return `KB${String(maxNum + 1).padStart(3, '0')}`;
  }, [accounts]);

  const allowedGroupsForType = useMemo<FinLogoGroup[]>(() => {
    switch (form.accountType) {
      case 'bank':
        return ['bank'];
      case 'ewallet':
        return ['ewallet'];
      case 'qris':
        return ['qris'];
      case 'virtual_account':
        return ['bank', 'gateway'];
      case 'cash':
      default:
        return [];
    }
  }, [form.accountType]);

  const filteredFinLogos = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return FINLOGO_OPTIONS.filter((opt) => {
      if (!allowedGroupsForType.includes(opt.group)) return false;
      if (!q) return true;
      return (
        opt.name.toLowerCase().includes(q) ||
        opt.slug.toLowerCase().includes(q) ||
        opt.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [bankSearch, allowedGroupsForType]);

  function deriveMethodName(accountType: CashBankAccountType, bankName: string): string {
    const clean = bankName.trim();
    if (!clean) return ACCOUNT_TYPE_LABELS[accountType];
    const lower = clean.toLowerCase();
    if (accountType === 'bank') {
      const stripped = clean.replace(/^bank\s+/i, '').trim();
      return lower.startsWith('transfer') ? clean : `Transfer ${stripped || clean}`;
    }
    if (accountType === 'qris') {
      return lower.includes('qris') ? clean : `QRIS ${clean}`;
    }
    if (accountType === 'virtual_account') {
      return lower.includes('va') || lower.includes('virtual account')
        ? clean
        : `${clean} VA`;
    }
    return clean;
  }

  function handleCategoryChange(nextType: CashBankAccountType) {
    setBankDropdownOpen(false);
    setBankSearch('');
    const nextGroups: FinLogoGroup[] =
      nextType === 'bank'
        ? ['bank']
        : nextType === 'ewallet'
          ? ['ewallet']
          : nextType === 'qris'
            ? ['qris']
            : nextType === 'virtual_account'
              ? ['bank', 'gateway']
              : [];

    if (nextType === 'cash') {
      setManualBankMode(true);
      setForm((f) => ({
        ...f,
        accountType: nextType,
        bankLogoSlug: '',
        bankName:
          f.bankLogoSlug && FINLOGO_OPTIONS.some((o) => o.slug === f.bankLogoSlug)
            ? ''
            : f.bankName,
      }));
      return;
    }

    setManualBankMode(false);
    setForm((f) => {
      const currentOpt = FINLOGO_OPTIONS.find(
        (o) =>
          o.slug === f.bankLogoSlug ||
          o.name.toLowerCase() === f.bankName.trim().toLowerCase(),
      );
      const keepCurrent = currentOpt ? nextGroups.includes(currentOpt.group) : false;
      return {
        ...f,
        accountType: nextType,
        bankName: keepCurrent ? f.bankName : '',
        bankLogoSlug: keepCurrent ? f.bankLogoSlug : '',
      };
    });
  }

  function openCreateModal() {
    setEditingAccount(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setBankDropdownOpen(false);
    setBankSearch('');
    setManualBankMode(false);
    setFormOpen(true);
  }

  function openEditModal(acc: CashBankAccount) {
    const resolved = resolveFinLogo(acc.bankLogoSlug, acc.bankName, acc.accountType);
    setEditingAccount(acc);
    setForm({
      code: acc.code,
      name: acc.name,
      accountType: acc.accountType,
      bankName: acc.bankName,
      bankLogoSlug: acc.bankLogoSlug || resolved?.slug || '',
      accountNumber: acc.accountNumber,
      accountHolder: acc.accountHolder,
      instructions: acc.instructions || '',
      qrisImageUrl: acc.qrisImageUrl || '',
      showInDashboard: acc.showInDashboard,
      showInCatalog: acc.showInCatalog,
      isActive: acc.isActive,
    });
    setFormError('');
    setBankDropdownOpen(false);
    setBankSearch('');
    setManualBankMode(
      acc.accountType === 'cash' || (!resolved && Boolean(acc.bankName)),
    );
    setFormOpen(true);
  }

  async function handleUploadQrisImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    if (file.size > 10 * 1024 * 1024) {
      setFormError('Ukuran file gambar QRIS maksimal 10 MB.');
      e.target.value = '';
      return;
    }
    setUploadingQris(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('scope', 'brand');
      fd.append('variant', 'qris');
      const res = await apiFetch<{ asset?: { url?: string }; url?: string }>('/api/media/upload', {
        method: 'POST',
        token: authToken,
        body: fd,
      });
      const uploadedUrl = res?.asset?.url || res?.url;
      if (!uploadedUrl) {
        throw new Error('Server tidak mengembalikan URL gambar QRIS yang valid.');
      }
      setForm((f) => ({ ...f, qrisImageUrl: uploadedUrl }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengunggah gambar QRIS.');
    } finally {
      setUploadingQris(false);
      e.target.value = '';
    }
  }

  async function handleSubmitForm(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setFormError('');
    if (!form.bankName.trim()) {
      setFormError(
        form.accountType === 'cash'
          ? 'Nama akun kas wajib diisi.'
          : 'Silakan pilih Nama Bank / Penyedia terlebih dahulu.',
      );
      return;
    }
    const resolvedName = deriveMethodName(form.accountType, form.bankName);
    const ok = await confirm({
      title: editingAccount ? 'Konfirmasi Simpan Perubahan' : 'Konfirmasi Simpan Kas & Bank',
      message: editingAccount
        ? `Apakah Anda yakin ingin menyimpan perubahan metode pembayaran "${resolvedName}"?`
        : `Apakah Anda yakin ingin menyimpan metode pembayaran baru "${resolvedName}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const { code: _ignoredCode, ...restForm } = form;
      const payload = {
        ...restForm,
        name: resolvedName,
        bankLogoSlug: form.accountType === 'cash' ? '' : form.bankLogoSlug,
        qrisImageUrl: form.accountType === 'qris' ? form.qrisImageUrl.trim() : '',
      };
      if (editingAccount) {
        await apiFetch<{ account: CashBankAccount }>(
          `/api/cash-banks/${encodeURIComponent(editingAccount.id)}`,
          {
            method: 'PATCH',
            token: authToken,
            body: JSON.stringify(payload),
          },
        );
        setFeedback({
          type: 'success',
          text: `Metode pembayaran ${resolvedName} berhasil diperbarui.`,
        });
      } else {
        await apiFetch<{ account: CashBankAccount }>('/api/cash-banks', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify(payload),
        });
        setFeedback({
          type: 'success',
          text: `Metode pembayaran ${resolvedName} berhasil ditambahkan.`,
        });
      }
      const savedMsg = editingAccount
        ? `Metode pembayaran "${resolvedName}" berhasil diperbarui.`
        : `Metode pembayaran "${resolvedName}" berhasil ditambahkan.`;
      setFormOpen(false);
      await onRefresh();
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan data Kas & Bank.');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickToggle(acc: CashBankAccount, field: 'isActive') {
    if (!canManage) return;
    setBusyId(acc.id);
    setFeedback(null);
    try {
      await apiFetch<{ account: CashBankAccount }>(
        `/api/cash-banks/${encodeURIComponent(acc.id)}`,
        {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({ [field]: !acc[field] }),
        },
      );
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengubah pengaturan Kas & Bank.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteAccount || !canManage) return;
    loading.start('Menghapus data...');
    setBusyId(confirmDeleteAccount.id);
    setFeedback(null);
    try {
      await apiFetch<{ ok: boolean }>(
        `/api/cash-banks/${encodeURIComponent(confirmDeleteAccount.id)}`,
        {
          method: 'DELETE',
          token: authToken,
        },
      );
      const deletedName = confirmDeleteAccount.name;
      setFeedback({
        type: 'success',
        text: `Akun ${deletedName} telah dihapus.`,
      });
      if (detailAccount?.id === confirmDeleteAccount.id) {
        setDetailAccount(null);
      }
      setConfirmDeleteAccount(null);
      await onRefresh();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: `Metode pembayaran "${deletedName}" telah dihapus.`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus data Kas & Bank.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
                Kas &amp; Bank (Metode Pembayaran)
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Kelola akun kas, rekening bank, QRIS, dan e-wallet yang tampil sebagai pilihan metode pembayaran di <strong>Dashboard</strong> (Terima Pembayaran) maupun <strong>Katalog Publik</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-right">
            <div>
              <div className="text-[11px] text-slate-400">Total Akun</div>
              <div className="font-mono-tabular text-sm font-bold text-[#1D2129] dark:text-white">
                {summaryCounts.total} akun
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Aktif di Dashboard</div>
              <div className="font-mono-tabular text-sm font-bold text-[#1677FF]">
                {summaryCounts.activeDashboard} metode
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Aktif di Katalog</div>
              <div className="font-mono-tabular text-sm font-bold text-[#52C41A]">
                {summaryCounts.activeCatalog} metode
              </div>
            </div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
              : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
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

      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode, metode, bank, atau nomor rekening..."
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | CashBankAccountType)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              aria-label="Filter jenis akun"
            >
              <option value="all">Semua Jenis</option>
              <option value="bank">Bank Transfer</option>
              <option value="qris">QRIS</option>
              <option value="ewallet">E-Wallet</option>
              <option value="virtual_account">Virtual Account</option>
              <option value="cash">Kas Tunai</option>
            </select>

            <select
              value={channelFilter}
              onChange={(e) =>
                setChannelFilter(e.target.value as 'all' | 'dashboard' | 'catalog')
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              aria-label="Filter channel tampil"
            >
              <option value="all">Semua Channel</option>
              <option value="dashboard">Tampil di Dashboard</option>
              <option value="catalog">Tampil di Katalog</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
              }
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              aria-label="Filter status akun"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {canManage ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Kas &amp; Bank</span>
          </button>
        ) : (
          <div />
        )}

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedAccounts.length} dari {filteredAccounts.length} akun ·{' '}
          {summaryCounts.activeDashboard} aktif Dashboard · {summaryCounts.activeCatalog} aktif Katalog
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedAccounts.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500">
            Belum ada akun Kas &amp; Bank yang sesuai filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Kode</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Metode Pembayaran</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Jenis</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Bank / No. Rekening</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Atas Nama</th>
                  <th className="px-4 py-3 text-center font-semibold whitespace-nowrap">Dashboard</th>
                  <th className="px-4 py-3 text-center font-semibold whitespace-nowrap">Katalog</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 text-center font-semibold whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedAccounts.map((acc) => {
                  const isBusy = busyId === acc.id;
                  return (
                    <tr
                      key={acc.id}
                      className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/40"
                    >
                      <td className="font-mono-tabular px-4 py-3 font-semibold text-[#1677FF] whitespace-nowrap">
                        {acc.code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2129] dark:text-white">
                          {acc.name}
                        </div>
                        {acc.instructions && (
                          <div className="mt-0.5 line-clamp-1 max-w-[240px] text-[11px] text-slate-500">
                            {acc.instructions}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {ACCOUNT_TYPE_LABELS[acc.accountType]}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <BankLogoBadge
                            bankLogoSlug={acc.bankLogoSlug}
                            bankName={acc.bankName}
                            accountType={acc.accountType}
                            size="sm"
                          />
                          <div>
                            <div className="font-medium text-[#1D2129] dark:text-slate-200">
                              {acc.bankName}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-slate-500">
                              {acc.accountNumber}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {acc.accountHolder}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {acc.showInDashboard ? (
                          <span className="inline-flex items-center gap-1 font-medium text-[#1677FF] dark:text-blue-400">
                            <Check className="h-3.5 w-3.5" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">Nonaktif</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {acc.showInCatalog ? (
                          <span className="inline-flex items-center gap-1 font-medium text-[#52C41A] dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5" />
                            <span>Aktif</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">Nonaktif</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!canManage || isBusy}
                          onClick={() => handleQuickToggle(acc, 'isActive')}
                          className={`font-semibold transition-colors ${
                            acc.isActive
                              ? 'text-[#52C41A] hover:underline'
                              : 'text-slate-400 hover:underline'
                          }`}
                        >
                          {acc.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailAccount(acc)}
                            title="Detail Kas & Bank"
                            aria-label={`Detail ${acc.name}`}
                            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:hover:bg-blue-950/50 dark:hover:text-blue-400"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(acc)}
                                title="Edit Kas & Bank"
                                aria-label={`Edit ${acc.name}`}
                                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:hover:bg-blue-950/50 dark:hover:text-blue-400"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteAccount(acc)}
                                title="Hapus Kas & Bank"
                                aria-label={`Hapus ${acc.name}`}
                                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-[#FF4D4F] dark:hover:bg-red-950/50 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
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

      {/* Modal Detail Kas & Bank */}
      {detailAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
              <div>
                <div className="font-mono-tabular text-xs font-semibold text-[#1677FF]">
                  {detailAccount.code} · {ACCOUNT_TYPE_LABELS[detailAccount.accountType]}
                </div>
                <h2 className="mt-1 font-display text-lg font-bold text-[#1D2129] dark:text-white">
                  {detailAccount.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailAccount(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-[#E6E8EC] p-3 dark:border-slate-800">
                <div className="text-slate-400">Bank / Penyedia</div>
                <div className="mt-1.5 flex items-center gap-2 font-semibold text-[#1D2129] dark:text-white">
                  <BankLogoBadge
                    bankLogoSlug={detailAccount.bankLogoSlug}
                    bankName={detailAccount.bankName}
                    accountType={detailAccount.accountType}
                    size="sm"
                  />
                  <span>{detailAccount.bankName}</span>
                </div>
              </div>
              <div className="rounded-lg border border-[#E6E8EC] p-3 dark:border-slate-800">
                <div className="text-slate-400">Nomor Rekening / ID</div>
                <div className="font-mono-tabular mt-1 font-semibold text-[#1D2129] dark:text-white">
                  {detailAccount.accountNumber}
                </div>
              </div>
              <div className="rounded-lg border border-[#E6E8EC] p-3 dark:border-slate-800">
                <div className="text-slate-400">Atas Nama</div>
                <div className="mt-1 font-semibold text-[#1D2129] dark:text-white">
                  {detailAccount.accountHolder}
                </div>
              </div>
              <div className="rounded-lg border border-[#E6E8EC] p-3 dark:border-slate-800">
                <div className="text-slate-400">Status &amp; Diperbarui</div>
                <div className="mt-1 font-semibold text-[#1D2129] dark:text-white">
                  <span className={detailAccount.isActive ? 'text-[#52C41A]' : 'text-slate-400'}>
                    {detailAccount.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>{' '}
                  · {formatDateShort(detailAccount.updatedAt)}
                </div>
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-[#E6E8EC] p-3 text-xs dark:border-slate-800">
              <div className="text-slate-400">Penggunaan Channel Metode Pembayaran</div>
              <div className="mt-1.5 flex flex-wrap gap-4 font-medium">
                <span
                  className={
                    detailAccount.showInDashboard ? 'text-[#1677FF]' : 'text-slate-400'
                  }
                >
                  Dashboard (Terima Pembayaran):{' '}
                  {detailAccount.showInDashboard ? 'Aktif' : 'Tidak Tampil'}
                </span>
                <span
                  className={
                    detailAccount.showInCatalog ? 'text-[#52C41A]' : 'text-slate-400'
                  }
                >
                  Katalog Publik (Checkout &amp; Invoice):{' '}
                  {detailAccount.showInCatalog ? 'Aktif' : 'Tidak Tampil'}
                </span>
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-[#E6E8EC] p-3 text-xs dark:border-slate-800">
              <div className="text-slate-400">Instruksi Pembayaran</div>
              <p className="mt-1 text-slate-700 dark:text-slate-300">
                {detailAccount.instructions || 'Tidak ada instruksi tambahan.'}
              </p>
            </div>

            {detailAccount.accountType === 'qris' && (
              <div className="mt-3 rounded-lg border border-[#E6E8EC] p-3 text-xs dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-slate-400">
                  <QrCode className="h-3.5 w-3.5" />
                  <span>Gambar QRIS (Katalog &amp; Invoice)</span>
                </div>
                {isSafeMediaUrl(resolveMediaUrl(detailAccount.qrisImageUrl)) ? (
                  <div className="mt-2.5 flex justify-center rounded-lg border border-[#E6E8EC] bg-white p-3 dark:border-slate-700">
                    <img
                      src={resolveMediaUrl(detailAccount.qrisImageUrl)}
                      alt={`QRIS ${detailAccount.name}`}
                      referrerPolicy="no-referrer"
                      className="max-h-56 w-auto rounded object-contain"
                    />
                  </div>
                ) : (
                  <p className="mt-1.5 text-slate-400">
                    Belum ada gambar QRIS yang diunggah.
                  </p>
                )}
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDetailAccount(null)}
                className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Tutup
              </button>
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailAccount;
                      setDetailAccount(null);
                      openEditModal(target);
                    }}
                    className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]"
                  >
                    Edit Kas &amp; Bank
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAccount(detailAccount)}
                    className="rounded-lg border border-red-200 px-4 py-2 text-xs font-semibold text-[#FF4D4F] hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/30"
                  >
                    Hapus
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Kas & Bank */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
                  {editingAccount ? `Edit ${editingAccount.name}` : 'Tambah Kas & Bank'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Tentukan detail rekening dan visibilitas metode pembayaran untuk Dashboard dan Katalog.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup form"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="mt-4 space-y-3.5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <span>Kode Akun (Otomatis)</span>
                    <Lock className="h-3 w-3 text-slate-400" />
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={editingAccount ? editingAccount.code : `${nextAutoCode} (Otomatis)`}
                    className="font-mono-tabular mt-1 w-full cursor-not-allowed rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-bold text-[#1677FF] dark:border-slate-700 dark:bg-slate-800/60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Kategori <span className="text-[#FF4D4F]">*</span>
                  </label>
                  <select
                    value={form.accountType}
                    onChange={(e) => handleCategoryChange(e.target.value as CashBankAccountType)}
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="bank">Bank Transfer</option>
                    <option value="qris">QRIS</option>
                    <option value="ewallet">E-Wallet</option>
                    <option value="virtual_account">Virtual Account</option>
                    <option value="cash">Kas Tunai</option>
                  </select>
                </div>
              </div>

              <div ref={bankDropdownRef} className="relative">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {form.accountType === 'cash'
                      ? 'Nama Akun Kas'
                      : form.accountType === 'ewallet'
                        ? 'Penyedia E-Wallet'
                        : form.accountType === 'qris'
                          ? 'Penyedia QRIS'
                          : 'Nama Bank / Penyedia'}{' '}
                    <span className="text-[#FF4D4F]">*</span>
                  </label>
                  {manualBankMode && form.accountType !== 'cash' && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualBankMode(false);
                        setBankDropdownOpen(true);
                      }}
                      className="text-[11px] font-medium text-[#1677FF] hover:underline"
                    >
                      Pilih dari daftar logo
                    </button>
                  )}
                </div>

                {manualBankMode || form.accountType === 'cash' ? (
                  <input
                    type="text"
                    required
                    value={form.bankName}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        bankName: e.target.value,
                        bankLogoSlug: '',
                      }))
                    }
                    placeholder={
                      form.accountType === 'cash'
                        ? 'Contoh: Kas Tunai Kantor / Kas Operasional'
                        : form.accountType === 'ewallet'
                          ? 'Contoh: Nama E-Wallet lain...'
                          : 'Contoh: Nama Bank / Penyedia lain...'
                    }
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setBankDropdownOpen((o) => !o)}
                      className="mt-1 flex w-full items-center justify-between gap-2 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-left text-xs transition-colors hover:border-[#1677FF] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                      aria-expanded={bankDropdownOpen}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <BankLogoBadge
                          bankLogoSlug={form.bankLogoSlug}
                          bankName={form.bankName}
                          accountType={form.accountType}
                          size="sm"
                        />
                        <span
                          className={`truncate ${
                            form.bankName
                              ? 'font-medium text-[#1D2129] dark:text-white'
                              : 'text-slate-400'
                          }`}
                        >
                          {form.bankName ||
                            (form.accountType === 'ewallet'
                              ? 'Pilih E-Wallet...'
                              : form.accountType === 'qris'
                                ? 'Pilih Penyedia QRIS...'
                                : form.accountType === 'virtual_account'
                                  ? 'Pilih Bank / Payment Gateway VA...'
                                  : 'Pilih Bank...')}
                        </span>
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${
                          bankDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {bankDropdownOpen && (
                      <div className="absolute right-0 left-0 z-30 mt-1 overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
                        <div className="border-b border-[#E6E8EC] p-2 dark:border-slate-800">
                          <div className="relative flex items-center">
                            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                            <input
                              type="text"
                              autoFocus
                              value={bankSearch}
                              onChange={(e) => setBankSearch(e.target.value)}
                              placeholder={
                                form.accountType === 'ewallet'
                                  ? 'Cari GoPay, OVO, DANA, ShopeePay...'
                                  : form.accountType === 'qris'
                                    ? 'Cari QRIS, BI-FAST...'
                                    : form.accountType === 'virtual_account'
                                      ? 'Cari BCA, Mandiri, Midtrans, Xendit...'
                                      : 'Cari BCA, Mandiri, BRI, BNI, BSI...'
                              }
                              className="w-full rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] py-1.5 pr-2.5 pl-8 text-xs focus:border-[#1677FF] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                            />
                          </div>
                        </div>

                        <div className="max-h-56 overflow-y-auto p-1">
                          {filteredFinLogos.length === 0 ? (
                            <div className="px-3 py-3 text-center text-[11px] text-slate-400">
                              Penyedia tidak ditemukan pada kategori {ACCOUNT_TYPE_LABELS[form.accountType]}.
                            </div>
                          ) : (
                            allowedGroupsForType.map((grp) => {
                              const items = filteredFinLogos.filter((o) => o.group === grp);
                              if (items.length === 0) return null;
                              return (
                                <div key={grp} className="mb-1 last:mb-0">
                                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    {FINLOGO_GROUP_LABELS[grp]}
                                  </div>
                                  {items.map((opt) => {
                                    const selected =
                                      form.bankLogoSlug === opt.slug ||
                                      form.bankName.toLowerCase() === opt.name.toLowerCase();
                                    return (
                                      <button
                                        key={opt.slug}
                                        type="button"
                                        onClick={() => {
                                          setForm((f) => ({
                                            ...f,
                                            bankName: opt.name,
                                            bankLogoSlug: opt.slug,
                                          }));
                                          setBankDropdownOpen(false);
                                        }}
                                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                                          selected
                                            ? 'bg-[#E6F4FF] font-semibold text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                                            : 'text-[#1D2129] hover:bg-[#F5F6F8] dark:text-slate-200 dark:hover:bg-slate-800'
                                        }`}
                                      >
                                        <span className="flex items-center gap-2.5">
                                          <BankLogoBadge
                                            bankLogoSlug={opt.slug}
                                            bankName={opt.name}
                                            size="sm"
                                          />
                                          <span>{opt.name}</span>
                                        </span>
                                        {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })
                          )}
                        </div>

                        <div className="border-t border-[#E6E8EC] bg-[#FAFAFB] p-1.5 dark:border-slate-800 dark:bg-slate-800/50">
                          <button
                            type="button"
                            onClick={() => {
                              setManualBankMode(true);
                              setBankDropdownOpen(false);
                              if (bankSearch.trim()) {
                                setForm((f) => ({
                                  ...f,
                                  bankName: bankSearch.trim(),
                                  bankLogoSlug: '',
                                }));
                              }
                            }}
                            className="w-full rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-[#1677FF] hover:bg-[#E6F4FF] dark:hover:bg-blue-950/40"
                          >
                            + Ketik manual nama penyedia...
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nomor Rekening / ID Merchant
                  </label>
                  <input
                    type="text"
                    value={form.accountNumber}
                    onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))}
                    placeholder="Contoh: 0192-01-002344-50-9"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Atas Nama Pemilik Rekening
                  </label>
                  <input
                    type="text"
                    value={form.accountHolder}
                    onChange={(e) => setForm((f) => ({ ...f, accountHolder: e.target.value }))}
                    placeholder="Media Creative Digital"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {form.accountType === 'qris' && (
                <div className="rounded-lg border border-[#1677FF]/30 bg-[#F0F7FF]/60 p-3.5 text-xs dark:border-blue-900/50 dark:bg-blue-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-[#1D2129] dark:text-white">
                      <QrCode className="h-4 w-4 text-[#1677FF]" />
                      <span>Upload Gambar QRIS (Tampil di Katalog &amp; Invoice)</span>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0958D9]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>
                        {uploadingQris
                          ? 'Mengunggah...'
                          : form.qrisImageUrl
                            ? 'Ganti Gambar QRIS'
                            : 'Upload Gambar QRIS'}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,.heic,.heif"
                        disabled={uploadingQris}
                        onChange={handleUploadQrisImage}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Otomatis dikonversi ke WebP (maks. 1280 px, maks. 10 MB). Mendukung JPG, PNG, WebP, AVIF, dan HEIC/HEIF iPhone.
                  </p>
                  {isSafeMediaUrl(resolveMediaUrl(form.qrisImageUrl)) && (
                    <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#E6E8EC] bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
                      <img
                        src={resolveMediaUrl(form.qrisImageUrl)}
                        alt="Pratinjau QRIS"
                        referrerPolicy="no-referrer"
                        className="h-24 w-24 rounded border border-[#E6E8EC] bg-white object-contain p-1 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, qrisImageUrl: '' }))}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-[11px] font-medium text-[#FF4D4F] hover:bg-red-50 dark:border-red-900/60 dark:hover:bg-red-950/30"
                      >
                        Hapus Gambar
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Instruksi Pembayaran (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={form.instructions}
                  onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
                  placeholder="Instruksi singkat yang tampil pada invoice katalog atau form pembayaran..."
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="space-y-2 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                <div className="font-semibold text-[#1D2129] dark:text-white">
                  Penentuan Channel Metode Pembayaran
                </div>
                <label className="flex cursor-pointer items-center gap-2.5 text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.showInDashboard}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, showInDashboard: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#1677FF]"
                  />
                  <span>
                    Tampilkan di <strong>Dashboard</strong> (Menu Terima Pembayaran)
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.showInCatalog}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, showInCatalog: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#1677FF]"
                  />
                  <span>
                    Tampilkan di <strong>Katalog Publik</strong> (Checkout &amp; Instruksi Invoice)
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-[#1677FF]"
                  />
                  <span>Akun Aktif</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {saving
                    ? 'Menyimpan...'
                    : editingAccount
                      ? 'Simpan Perubahan'
                      : 'Simpan Kas & Bank'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {confirmDeleteAccount && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-[#1D2129] dark:text-white">
              Hapus Kas &amp; Bank?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Anda yakin ingin menghapus metode pembayaran{' '}
              <strong>{confirmDeleteAccount.name}</strong> ({confirmDeleteAccount.code})? Riwayat transaksi lama tidak akan terhapus, namun metode ini tidak lagi muncul sebagai pilihan baru.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmDeleteAccount(null)}
                className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium text-slate-600 hover:bg-[#F5F6F8] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Tidak
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeleteAccount.id}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-[#FF4D4F] px-4 py-2 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-60"
              >
                {busyId === confirmDeleteAccount.id ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
