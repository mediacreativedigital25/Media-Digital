import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Coins,
  ExternalLink,
  Eye,
  FileText,
  Pencil,
  PiggyBank,
  ShieldCheck,
  Trash2,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import type {
  CashBankAccount,
  CommissionPayoutRequest,
  CommissionPayoutStatus,
  CommissionRecord,
  CommissionStatus,
  PublicUser,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface PartnerGroupCommissionsSectionProps {
  authToken: string;
  currentUser: PublicUser;
  commissions: CommissionRecord[];
  commissionPayouts: CommissionPayoutRequest[];
  cashBankAccounts: CashBankAccount[];
  users: PublicUser[];
  onRefresh: () => Promise<void>;
}

type ActiveTab = 'commissions' | 'payouts';
type SavingFilter = 'all' | 'saved' | 'withdraw_requested' | 'paid';

export function PartnerGroupCommissionsSection({
  authToken,
  currentUser,
  commissions,
  commissionPayouts,
  cashBankAccounts,
  users,
  onRefresh,
}: PartnerGroupCommissionsSectionProps) {
  const showAlert = useAlert();
  const confirm = useConfirm();
  const loading = useLoading();

  const isStaff = currentUser.role === 'super_admin' || currentUser.role === 'admin';
  const isSuperAdmin = currentUser.role === 'super_admin';

  const [activeTab, setActiveTab] = useState<ActiveTab>('commissions');
  const [groupScopeOnly, setGroupScopeOnly] = useState<boolean>(true);

  // Commission list filters
  const [searchQuery, setSearchQuery] = useState('');
  const [savingFilter, setSavingFilter] = useState<SavingFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);

  // Payout list filters
  const [payoutSearch, setPayoutSearch] = useState('');
  const [payoutStatusFilter, setPayoutStatusFilter] = useState<'all' | CommissionPayoutStatus>('all');
  const [payoutPageSize, setPayoutPageSize] = useState(10);

  // Selection for batch / single withdrawal
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Detail Modal state
  const [detailCommission, setDetailCommission] = useState<CommissionRecord | null>(null);

  // Super Admin Edit Commission Modal state
  const [editTarget, setEditTarget] = useState<CommissionRecord | null>(null);
  const [editOrderTotal, setEditOrderTotal] = useState<number>(0);
  const [editCommissionPct, setEditCommissionPct] = useState<number>(0);
  const [editCommissionAmount, setEditCommissionAmount] = useState<number>(0);
  const [editResellerName, setEditResellerName] = useState<string>('');
  const [editResellerCode, setEditResellerCode] = useState<string>('');
  const [editStatus, setEditStatus] = useState<CommissionStatus>('approved');
  const [savingEdit, setSavingEdit] = useState(false);

  // Withdraw Request Modal state
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawTargetIds, setWithdrawTargetIds] = useState<string[]>([]);
  const [bankAccountInfo, setBankAccountInfo] = useState('');
  const [withdrawNotes, setWithdrawNotes] = useState('');
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);

  // Super Admin Approve Modal state
  const [approveTarget, setApproveTarget] = useState<CommissionPayoutRequest | null>(null);
  const [selectedCashAccountId, setSelectedCashAccountId] = useState('');
  const [approveNotes, setApproveNotes] = useState('');
  const [approveProofUrl, setApproveProofUrl] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [uploadProofError, setUploadProofError] = useState('');
  const [processingDecision, setProcessingDecision] = useState(false);

  // Super Admin Reject Modal state
  const [rejectTarget, setRejectTarget] = useState<CommissionPayoutRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const partnerGroupIdentifiers = useMemo(() => {
    const ids = new Set<string>();
    const codes = new Set<string>();
    for (const u of users) {
      if (u.role === 'partner_group' || u.isGroupLeader) {
        ids.add(u.id);
        if (u.partnerCode) codes.add(u.partnerCode.toUpperCase());
      }
    }
    if (currentUser.role === 'partner_group') {
      ids.add(currentUser.id);
      if (currentUser.partnerCode) codes.add(currentUser.partnerCode.toUpperCase());
    }
    return { ids, codes };
  }, [users, currentUser]);

  const scopedCommissions = useMemo(() => {
    if (!isStaff || !groupScopeOnly) return commissions;
    return commissions.filter(
      (c) =>
        partnerGroupIdentifiers.ids.has(c.partnerId) ||
        partnerGroupIdentifiers.codes.has(c.partnerCode.toUpperCase()) ||
        Boolean(c.resellerId || c.resellerCode),
    );
  }, [commissions, isStaff, groupScopeOnly, partnerGroupIdentifiers]);

  const scopedPayouts = useMemo(() => {
    if (!isStaff || !groupScopeOnly) return commissionPayouts;
    return commissionPayouts.filter(
      (p) =>
        partnerGroupIdentifiers.ids.has(p.partnerId) ||
        partnerGroupIdentifiers.codes.has(p.partnerCode.toUpperCase()) ||
        p.commissionIds.some((cid) => scopedCommissions.some((c) => c.id === cid)),
    );
  }, [commissionPayouts, isStaff, groupScopeOnly, partnerGroupIdentifiers, scopedCommissions]);

  const payoutById = useMemo(() => {
    const map = new Map<string, CommissionPayoutRequest>();
    for (const p of commissionPayouts) {
      map.set(p.id, p);
    }
    return map;
  }, [commissionPayouts]);

  // Summary Metrics
  const metrics = useMemo(() => {
    let totalEarned = 0;
    let totalSaved = 0;
    let totalPaid = 0;
    let totalRequestedAmount = 0;

    for (const c of scopedCommissions) {
      totalEarned += c.commissionAmount;
      if (c.status === 'paid') {
        totalPaid += c.commissionAmount;
      } else if (c.savingMode === 'withdraw_requested') {
        totalRequestedAmount += c.commissionAmount;
      } else {
        totalSaved += c.commissionAmount;
      }
    }

    const pendingPayouts = scopedPayouts.filter((p) => p.status === 'pending');
    const pendingAmount =
      pendingPayouts.length > 0
        ? pendingPayouts.reduce((s, p) => s + p.amount, 0)
        : totalRequestedAmount;

    return {
      totalEarned,
      totalSaved,
      pendingAmount,
      pendingCount: pendingPayouts.length,
      totalPaid,
    };
  }, [scopedCommissions, scopedPayouts]);

  const filteredCommissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedCommissions.filter((c) => {
      const day = c.createdAt.slice(0, 10);
      const effectiveMode: SavingFilter =
        c.status === 'paid'
          ? 'paid'
          : c.savingMode === 'withdraw_requested'
            ? 'withdraw_requested'
            : 'saved';
      const matchSaving = savingFilter === 'all' || effectiveMode === savingFilter;
      const matchFrom = !dateFrom || day >= dateFrom;
      const matchTo = !dateTo || day <= dateTo;
      const matchSearch =
        !q ||
        c.invoiceNumber.toLowerCase().includes(q) ||
        c.partnerName.toLowerCase().includes(q) ||
        c.partnerCode.toLowerCase().includes(q) ||
        (c.resellerName || '').toLowerCase().includes(q) ||
        (c.resellerCode || '').toLowerCase().includes(q) ||
        c.productName.toLowerCase().includes(q);
      return matchSaving && matchFrom && matchTo && matchSearch;
    }).sort((a, b) =>
      compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.invoiceNumber, b.invoiceNumber),
    );
  }, [scopedCommissions, savingFilter, dateFrom, dateTo, searchQuery]);

  const displayedCommissions = useMemo(
    () => filteredCommissions.slice(0, pageSize),
    [filteredCommissions, pageSize],
  );

  const filteredPayouts = useMemo(() => {
    const q = payoutSearch.trim().toLowerCase();
    return scopedPayouts.filter((p) => {
      const matchStatus = payoutStatusFilter === 'all' || p.status === payoutStatusFilter;
      const matchSearch =
        !q ||
        p.requestNumber.toLowerCase().includes(q) ||
        p.partnerName.toLowerCase().includes(q) ||
        p.partnerCode.toLowerCase().includes(q) ||
        (p.bankAccountInfo || '').toLowerCase().includes(q);
      return matchStatus && matchSearch;
    }).sort((a, b) =>
      compareNewestFirst(a.createdAt, b.createdAt, undefined, undefined, a.requestNumber, b.requestNumber),
    );
  }, [scopedPayouts, payoutStatusFilter, payoutSearch]);

  const displayedPayouts = useMemo(
    () => filteredPayouts.slice(0, payoutPageSize),
    [filteredPayouts, payoutPageSize],
  );

  const selectedCommissions = useMemo(
    () => scopedCommissions.filter((c) => selectedIds.includes(c.id)),
    [scopedCommissions, selectedIds],
  );
  const selectedPartnerId = selectedCommissions[0]?.partnerId || null;
  const selectedTotalAmount = selectedCommissions.reduce((sum, c) => sum + c.commissionAmount, 0);

  const withdrawTargets = useMemo(
    () => scopedCommissions.filter((c) => withdrawTargetIds.includes(c.id)),
    [scopedCommissions, withdrawTargetIds],
  );
  const withdrawTotalAmount = withdrawTargets.reduce((sum, c) => sum + c.commissionAmount, 0);

  const activeCashAccounts = useMemo(
    () => cashBankAccounts.filter((acc) => acc.isActive),
    [cashBankAccounts],
  );
  const selectedCashAccount = useMemo(
    () => activeCashAccounts.find((a) => a.id === selectedCashAccountId) || null,
    [activeCashAccounts, selectedCashAccountId],
  );

  function toggleSelectCommission(item: CommissionRecord) {
    if (item.status === 'paid' || item.savingMode === 'withdraw_requested') return;
    setSelectedIds((prev) => {
      if (prev.includes(item.id)) {
        return prev.filter((id) => id !== item.id);
      }
      if (selectedPartnerId && item.partnerId !== selectedPartnerId) {
        return prev;
      }
      return [...prev, item.id];
    });
  }

  async function handleSaveToTabungan(ids: string[]) {
    if (ids.length === 0) return;
    setBusyId(ids[0]);
    try {
      for (const commissionId of ids) {
        await apiFetch(`/api/commissions/${encodeURIComponent(commissionId)}/saving-mode`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({ savingMode: 'saved' }),
        });
      }
      setDetailCommission(null);
      setSelectedIds([]);
      await onRefresh();
      await showAlert({
        variant: 'success',
        title: 'Komisi Ditabung',
        message: `${ids.length} item komisi disimpan dalam saldo tabungan Partner Grup dan tidak dikeluarkan dari kas.`,
      });
    } catch (err) {
      await showAlert({
        variant: 'error',
        title: 'Gagal Memperbarui',
        message: err instanceof Error ? err.message : 'Gagal menandai komisi sebagai tabungan.',
      });
    } finally {
      setBusyId(null);
    }
  }

  function openWithdrawModal(ids: string[]) {
    if (ids.length === 0) return;
    setDetailCommission(null);
    setWithdrawTargetIds(ids);
    setBankAccountInfo('');
    setWithdrawNotes('');
    setWithdrawModalOpen(true);
  }

  async function handleSubmitWithdraw(e: FormEvent) {
    e.preventDefault();
    if (withdrawTargetIds.length === 0) return;
    if (!bankAccountInfo.trim()) {
      await showAlert({
        variant: 'error',
        title: 'Rekening Wajib Diisi',
        message: 'Masukkan tujuan rekening bank atau e-wallet untuk pencairan komisi.',
      });
      return;
    }

    setSubmittingWithdraw(true);
    try {
      const res = await apiFetch<{ payout: CommissionPayoutRequest }>('/api/commission-payouts', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          commissionIds: withdrawTargetIds,
          bankAccountInfo: bankAccountInfo.trim(),
          notes: withdrawNotes.trim() || undefined,
        }),
      });
      setWithdrawModalOpen(false);
      setSelectedIds([]);
      setWithdrawTargetIds([]);
      await onRefresh();
      setActiveTab('payouts');
      await showAlert({
        variant: 'success',
        title: 'Pengajuan Pencairan Terkirim',
        message: `Pengajuan ${res.payout.requestNumber} sebesar ${formatRupiah(
          res.payout.amount,
        )} telah dicatat. Dana baru akan dicairkan setelah disetujui oleh Super Admin.`,
      });
    } catch (err) {
      await showAlert({
        variant: 'error',
        title: 'Gagal Mengajukan Pencairan',
        message: err instanceof Error ? err.message : 'Terjadi kesalahan saat mengajukan pencairan.',
      });
    } finally {
      setSubmittingWithdraw(false);
    }
  }

  function openEditModal(item: CommissionRecord) {
    if (!isSuperAdmin) return;
    setEditTarget(item);
    setEditOrderTotal(item.orderTotal);
    setEditCommissionPct(item.commissionPct);
    setEditCommissionAmount(item.commissionAmount);
    setEditResellerName(item.resellerName || '');
    setEditResellerCode(item.resellerCode || '');
    setEditStatus(item.status);
  }

  async function handleSubmitEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTarget || !isSuperAdmin) return;
    setSavingEdit(true);
    try {
      await apiFetch(`/api/commissions/${encodeURIComponent(editTarget.id)}`, {
        method: 'PATCH',
        token: authToken,
        body: JSON.stringify({
          orderTotal: editOrderTotal,
          commissionPct: editCommissionPct,
          commissionAmount: editCommissionAmount,
          resellerName: editResellerName,
          resellerCode: editResellerCode,
          status: editStatus,
        }),
      });
      setEditTarget(null);
      await onRefresh();
      await showAlert({
        variant: 'success',
        title: 'Komisi Diperbarui',
        message: `Data komisi untuk invoice ${editTarget.invoiceNumber} berhasil diperbarui.`,
      });
    } catch (err) {
      await showAlert({
        variant: 'error',
        title: 'Gagal Memperbarui',
        message: err instanceof Error ? err.message : 'Gagal memperbarui data komisi.',
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteCommission(item: CommissionRecord) {
    if (!isSuperAdmin) return;
    const ok = await confirm({
      title: `Hapus Komisi ${item.invoiceNumber}?`,
      message:
        item.status === 'paid'
          ? `Komisi sebesar ${formatRupiah(item.commissionAmount)} untuk ${item.partnerName} sudah berstatus dicairkan. Menghapus catatan ini tidak mengembalikan saldo kas secara otomatis. Lanjutkan hapus?`
          : `Komisi sebesar ${formatRupiah(item.commissionAmount)} untuk ${item.partnerName} akan dihapus permanen. Lanjutkan?`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      variant: 'delete',
    });
    if (!ok) return;

    try {
      await apiFetch(`/api/commissions/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
      if (detailCommission?.id === item.id) setDetailCommission(null);
      await onRefresh();
      await showAlert({
        variant: 'success',
        title: 'Komisi Dihapus',
        message: `Catatan komisi untuk invoice ${item.invoiceNumber} berhasil dihapus.`,
      });
    } catch (err) {
      loading.stop();
      await showAlert({
        variant: 'error',
        title: 'Gagal Menghapus',
        message: err instanceof Error ? err.message : 'Gagal menghapus data komisi.',
      });
    }
  }

  function openApproveModal(payout: CommissionPayoutRequest) {
    setApproveTarget(payout);
    const defaultCash =
      activeCashAccounts.find((a) => (a.balance ?? 0) >= payout.amount) || activeCashAccounts[0];
    setSelectedCashAccountId(defaultCash?.id || '');
    setApproveNotes('');
    setApproveProofUrl('');
    setUploadProofError('');
    setUploadingProof(false);
  }

  async function handleUploadTransferProof(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadProofError('');
    if (file.size > 10 * 1024 * 1024) {
      setUploadProofError('Ukuran file bukti transfer maksimal 10 MB.');
      e.target.value = '';
      return;
    }
    setUploadingProof(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('scope', 'payment_proof');
      formData.append('variant', 'payment_proof');
      const res = await apiFetch<{ url: string }>('/api/media/upload', {
        method: 'POST',
        token: authToken,
        body: formData,
      });
      if (!res?.url) {
        throw new Error('Server gagal menghasilkan URL bukti transfer.');
      }
      setApproveProofUrl(res.url);
    } catch (err) {
      setUploadProofError(
        err instanceof Error ? err.message : 'Gagal mengunggah file bukti transfer.',
      );
    } finally {
      setUploadingProof(false);
      e.target.value = '';
    }
  }

  async function handleConfirmApprove(e: FormEvent) {
    e.preventDefault();
    if (!approveTarget) return;
    if (!selectedCashAccountId) {
      await showAlert({
        variant: 'error',
        title: 'Akun Kas Wajib Dipilih',
        message: 'Pilih akun Kas & Bank sumber dana untuk pencairan komisi.',
      });
      return;
    }

    setProcessingDecision(true);
    try {
      const res = await apiFetch<{ payout: CommissionPayoutRequest }>(
        `/api/commission-payouts/${encodeURIComponent(approveTarget.id)}/approve`,
        {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            cashBankAccountId: selectedCashAccountId,
            notes: approveNotes.trim() || undefined,
            transferProofUrl: approveProofUrl.trim() || undefined,
          }),
        },
      );
      setApproveTarget(null);
      setApproveProofUrl('');
      await onRefresh();
      await showAlert({
        variant: 'success',
        title: 'Pencairan Disetujui',
        message: `Pengajuan ${res.payout.requestNumber} sebesar ${formatRupiah(
          res.payout.amount,
        )} telah disetujui, saldo ${res.payout.cashBankAccountName || 'Kas & Bank'} telah dipotong, dan transaksi otomatis dicatat di Pengeluaran.`,
      });
    } catch (err) {
      await showAlert({
        variant: 'error',
        title: 'Persetujuan Gagal',
        message: err instanceof Error ? err.message : 'Gagal menyetujui pencairan komisi.',
      });
    } finally {
      setProcessingDecision(false);
    }
  }

  async function handleConfirmReject(e: FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setProcessingDecision(true);
    try {
      const res = await apiFetch<{ payout: CommissionPayoutRequest }>(
        `/api/commission-payouts/${encodeURIComponent(rejectTarget.id)}/reject`,
        {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            reason: rejectReason.trim() || undefined,
          }),
        },
      );
      setRejectTarget(null);
      setRejectReason('');
      await onRefresh();
      await showAlert({
        variant: 'info',
        title: 'Pengajuan Ditolak',
        message: `Pengajuan ${res.payout.requestNumber} ditolak dan saldo komisi dikembalikan ke tabungan Partner Grup.`,
      });
    } catch (err) {
      await showAlert({
        variant: 'error',
        title: 'Gagal Menolak Pengajuan',
        message: err instanceof Error ? err.message : 'Gagal memproses penolakan pengajuan.',
      });
    } finally {
      setProcessingDecision(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header Banner & Scope Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="font-display text-base font-bold text-[#1D2129] dark:text-white">
            Komisi Partner Grup — Tabungan &amp; Persetujuan Pencairan
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Komisi otomatis ditabung terlebih dahulu. Pilih item untuk memilih opsi Tabung atau Dicairkan; saldo kas baru keluar setelah disetujui Super Admin.
          </p>
        </div>

        {isStaff && (
          <div className="inline-flex rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setGroupScopeOnly(true);
                setSelectedIds([]);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                groupScopeOnly
                  ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-blue-400'
                  : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300'
              }`}
            >
              Khusus Partner Grup
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupScopeOnly(false);
                setSelectedIds([]);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                !groupScopeOnly
                  ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-blue-400'
                  : 'text-slate-600 hover:text-[#1D2129] dark:text-slate-300'
              }`}
            >
              Semua Komisi Partner
            </button>
          </div>
        )}
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Komisi Terkumpul
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400">
              <Coins className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-tabular mt-2 text-lg font-bold text-[#1D2129] dark:text-white">
            {formatRupiah(metrics.totalEarned)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {scopedCommissions.length} transaksi tercatat
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Saldo Ditabung (Tabung)
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
              <PiggyBank className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-tabular mt-2 text-lg font-bold text-indigo-600 dark:text-indigo-400">
            {formatRupiah(metrics.totalSaved)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Tersimpan aman, siap diajukan pencairan
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Menunggu Approval Super Admin
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-[#FAAD14] dark:bg-amber-950/40 dark:text-amber-400">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-tabular mt-2 text-lg font-bold text-[#FAAD14] dark:text-amber-400">
            {formatRupiah(metrics.pendingAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {metrics.pendingCount} pengajuan aktif
          </div>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Sudah Disetujui &amp; Dicairkan
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-[#52C41A] dark:bg-emerald-950/40 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="font-mono-tabular mt-2 text-lg font-bold text-[#52C41A] dark:text-emerald-400">
            {formatRupiah(metrics.totalPaid)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Saldo kas telah disalurkan
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8EC] dark:border-slate-800">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('commissions')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
              activeTab === 'commissions'
                ? 'border-[#1677FF] text-[#1677FF] dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-[#1D2129] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            <span>Daftar Komisi (Tabung / Dicairkan)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payouts')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
              activeTab === 'payouts'
                ? 'border-[#1677FF] text-[#1677FF] dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-[#1D2129] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Persetujuan Pencairan (Super Admin)</span>
            {metrics.pendingCount > 0 && (
              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                {metrics.pendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {activeTab === 'commissions' && (
        <div className="space-y-4">
          <PageFilterBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Cari nomor invoice, Partner Grup, anggota reseller, atau produk..."
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateFromChange={setDateFrom}
            onDateToChange={setDateTo}
            pageSize={pageSize}
            onPageSizeChange={setPageSize}
            filters={
              <select
                value={savingFilter}
                onChange={(e) => setSavingFilter(e.target.value as SavingFilter)}
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Status</option>
                <option value="saved">Ditabung (Siap Diajukan)</option>
                <option value="withdraw_requested">Menunggu Approval Super Admin</option>
                <option value="paid">Sudah Dicairkan</option>
              </select>
            }
          />

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-[#E6F4FF] px-4 py-3 dark:border-blue-900 dark:bg-blue-950/40">
              <div className="text-xs text-[#1D2129] dark:text-slate-100">
                <span className="font-semibold">{selectedIds.length} komisi dipilih</span> · Total{' '}
                <span className="font-mono-tabular font-bold text-[#1677FF] dark:text-blue-400">
                  {formatRupiah(selectedTotalAmount)}
                </span>
                <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                  (Satu pengajuan hanya untuk Partner Grup yang sama)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Batal Pilih
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => handleSaveToTabungan(selectedIds)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                >
                  <PiggyBank className="h-3.5 w-3.5" />
                  <span>{busyId ? 'Menyimpan...' : 'Tabung'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openWithdrawModal(selectedIds)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0958D9]"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  <span>Dicairkan</span>
                </button>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
            {displayedCommissions.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada catatan komisi Partner Grup yang sesuai dengan filter saat ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="w-10 px-4 py-3 text-center font-medium">Pilih</th>
                      <th className="px-4 py-3 font-medium">Tanggal</th>
                      <th className="px-4 py-3 font-medium">Partner Grup</th>
                      <th className="px-4 py-3 font-medium">Anggota</th>
                      <th className="px-4 py-3 font-medium">Invoice</th>
                      <th className="px-4 py-3 text-right font-medium">Nilai</th>
                      <th className="px-4 py-3 text-right font-medium">Komisi</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                    {displayedCommissions.map((c) => {
                      const isPaid = c.status === 'paid';
                      const isPendingApproval = !isPaid && c.savingMode === 'withdraw_requested';
                      const isSaved = !isPaid && !isPendingApproval;
                      const isChecked = selectedIds.includes(c.id);
                      const disabledSelect =
                        !isSaved || (Boolean(selectedPartnerId) && selectedPartnerId !== c.partnerId);
                      const linkedPayout = c.payoutRequestId ? payoutById.get(c.payoutRequestId) : undefined;

                      return (
                        <tr key={c.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={disabledSelect}
                              onChange={() => toggleSelectCommission(c)}
                              aria-label={`Pilih komisi ${c.invoiceNumber}`}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF] disabled:cursor-not-allowed disabled:opacity-40"
                            />
                          </td>
                          <td className="font-mono-tabular px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatDateShort(c.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-[#1D2129] dark:text-white">
                              {c.partnerName}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-slate-400">
                              {c.partnerCode}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {c.resellerName ? (
                              <>
                                <div className="font-medium text-[#1D2129] dark:text-slate-200">
                                  {c.resellerName}
                                </div>
                                {c.resellerCode && (
                                  <div className="font-mono-tabular text-[11px] text-slate-400">
                                    {c.resellerCode}
                                  </div>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-mono-tabular font-medium text-[#1D2129] dark:text-slate-100">
                              {c.invoiceNumber}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {c.businessLineName} · {c.productName}
                            </div>
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap text-slate-700 dark:text-slate-200">
                            {formatRupiah(c.orderTotal)}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-right whitespace-nowrap font-semibold text-[#1677FF] dark:text-blue-400">
                            <div>{formatRupiah(c.commissionAmount)}</div>
                            <div className="text-[10px] font-normal text-slate-400">
                              ({c.commissionPct}%)
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {isPaid ? (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#52C41A] dark:bg-emerald-950/50 dark:text-emerald-400">
                                  Sudah Dicairkan
                                </span>
                                {c.paidAt && (
                                  <div className="font-mono-tabular mt-0.5 text-[10px] text-slate-400">
                                    {formatDateShort(c.paidAt)}
                                  </div>
                                )}
                              </div>
                            ) : isPendingApproval ? (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#FAAD14] dark:bg-amber-950/50 dark:text-amber-300">
                                  Menunggu Approval
                                </span>
                                {linkedPayout && (
                                  <div className="font-mono-tabular mt-0.5 text-[10px] text-slate-400">
                                    {linkedPayout.requestNumber}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-300">
                                Ditabung
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setDetailCommission(c)}
                                title={`Detail komisi ${c.invoiceNumber}`}
                                aria-label={`Detail komisi ${c.invoiceNumber}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-600 transition-colors hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              {isSuperAdmin && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(c)}
                                    title={`Edit komisi ${c.invoiceNumber}`}
                                    aria-label={`Edit komisi ${c.invoiceNumber}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-slate-600 transition-colors hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCommission(c)}
                                    title={`Hapus komisi ${c.invoiceNumber}`}
                                    aria-label={`Hapus komisi ${c.invoiceNumber}`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E6E8EC] text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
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
        </div>
      )}

      {activeTab === 'payouts' && (
        <div className="space-y-4">
          <PageFilterBar
            searchQuery={payoutSearch}
            onSearchChange={setPayoutSearch}
            searchPlaceholder="Cari nomor pengajuan, nama Partner Grup, kode, atau rekening..."
            pageSize={payoutPageSize}
            onPageSizeChange={setPayoutPageSize}
            filters={
              <select
                value={payoutStatusFilter}
                onChange={(e) =>
                  setPayoutStatusFilter(e.target.value as 'all' | CommissionPayoutStatus)
                }
                className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="all">Semua Status Pengajuan</option>
                <option value="pending">Menunggu Approval Super Admin</option>
                <option value="approved">Disetujui &amp; Dicairkan</option>
                <option value="rejected">Ditolak (Kembali Ditabung)</option>
              </select>
            }
          />

          <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
            {displayedPayouts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada pengajuan pencairan komisi Partner Grup.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3 font-medium">No. Pengajuan</th>
                      <th className="px-4 py-3 font-medium">Partner Grup</th>
                      <th className="px-4 py-3 text-right font-medium">Nominal Pencairan</th>
                      <th className="px-4 py-3 font-medium">Tujuan Rekening &amp; Catatan</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Sumber Kas &amp; Approval</th>
                      {isSuperAdmin && <th className="px-5 py-3 text-right font-medium">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                    {displayedPayouts.map((p) => (
                      <tr key={p.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                            {p.requestNumber}
                          </div>
                          <div className="font-mono-tabular text-[11px] text-slate-400">
                            {formatDateShort(p.createdAt)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#1D2129] dark:text-white">
                            {p.partnerName}
                          </div>
                          <div className="font-mono-tabular text-[11px] text-slate-400">
                            {p.partnerCode} · {p.commissionIds.length} item komisi
                          </div>
                        </td>
                        <td className="font-mono-tabular px-4 py-3 text-right font-bold text-[#1677FF] dark:text-blue-400">
                          {formatRupiah(p.amount)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#1D2129] dark:text-slate-100">
                            {p.bankAccountInfo || '-'}
                          </div>
                          {p.notes && (
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {p.notes}
                            </div>
                          )}
                          {p.rejectionReason && (
                            <div className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">
                              Alasan tolak: {p.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {p.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#52C41A] dark:bg-emerald-950/50 dark:text-emerald-400">
                              Disetujui &amp; Dicairkan
                            </span>
                          ) : p.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                              Ditolak (Kembali Ditabung)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#FAAD14] dark:bg-amber-950/50 dark:text-amber-300">
                              Menunggu Super Admin
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {p.status === 'approved' ? (
                            <div className="space-y-1">
                              <div className="font-medium text-[#1D2129] dark:text-slate-100">
                                {p.cashBankAccountName || '-'}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {p.approvedBy ? `Disetujui: ${p.approvedBy}` : ''}
                                {p.approvedAt ? ` · ${formatDateShort(p.approvedAt)}` : ''}
                              </div>
                              {p.transferProofUrl && isSafeMediaUrl(resolveMediaUrl(p.transferProofUrl)) && (
                                <a
                                  href={resolveMediaUrl(p.transferProofUrl)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#1677FF] hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-400"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Bukti Trf</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                          ) : p.status === 'rejected' ? (
                            <div className="text-[11px] text-slate-400">
                              {p.approvedBy ? `Diproses: ${p.approvedBy}` : '-'}
                              {p.approvedAt ? ` · ${formatDateShort(p.approvedAt)}` : ''}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              Saldo belum dikeluarkan
                            </span>
                          )}
                        </td>
                        {isSuperAdmin && (
                          <td className="px-5 py-3 text-right">
                            {p.status === 'pending' ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openApproveModal(p)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#52C41A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-600 whitespace-nowrap"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Setujui &amp; Cairkan</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectTarget(p);
                                    setRejectReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-400"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  <span>Tolak</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Selesai</span>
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
      )}

      {/* Modal Detail Komisi (beserta opsi Tabung / Dicairkan) */}
      {detailCommission && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-xl border border-[#E6E8EC] bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                  Detail Komisi Partner Grup
                </h3>
                <p className="font-mono-tabular mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Invoice {detailCommission.invoiceNumber} · {formatDateShort(detailCommission.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailCommission(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 rounded-xl border border-[#E6E8EC] bg-[#FAFAFB] p-4 text-xs dark:border-slate-800 dark:bg-slate-800/60">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Partner Grup</span>
                <span className="text-right font-semibold text-[#1D2129] dark:text-white">
                  {detailCommission.partnerName} ({detailCommission.partnerCode})
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Anggota Reseller</span>
                <span className="text-right font-medium text-[#1D2129] dark:text-slate-200">
                  {detailCommission.resellerName
                    ? `${detailCommission.resellerName}${
                        detailCommission.resellerCode ? ` (${detailCommission.resellerCode})` : ''
                      }`
                    : 'Transaksi Langsung Partner Grup'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Lini Bisnis &amp; Produk</span>
                <span className="text-right font-medium text-[#1D2129] dark:text-slate-200">
                  {detailCommission.businessLineName} · {detailCommission.productName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Nilai Transaksi</span>
                <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                  {formatRupiah(detailCommission.orderTotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Komisi ({detailCommission.commissionPct}%)</span>
                <span className="font-mono-tabular text-sm font-bold text-[#1677FF] dark:text-blue-400">
                  {formatRupiah(detailCommission.commissionAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-[#E6E8EC] pt-2.5 dark:border-slate-700">
                <span className="text-slate-500 dark:text-slate-400">Status Saldo</span>
                <span className="font-semibold text-[#1D2129] dark:text-white">
                  {detailCommission.status === 'paid'
                    ? `Sudah Dicairkan (${detailCommission.paidAt ? formatDateShort(detailCommission.paidAt) : '-'})`
                    : detailCommission.savingMode === 'withdraw_requested'
                      ? 'Menunggu Persetujuan Super Admin'
                      : 'Ditabung (Tersimpan Aman)'}
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
              {detailCommission.status !== 'paid' &&
              detailCommission.savingMode !== 'withdraw_requested' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === detailCommission.id}
                    onClick={() => handleSaveToTabungan([detailCommission.id])}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                  >
                    <PiggyBank className="h-3.5 w-3.5" />
                    <span>{busyId === detailCommission.id ? 'Menyimpan...' : 'Tabung'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openWithdrawModal([detailCommission.id])}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9]"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                    <span>Dicairkan</span>
                  </button>
                </div>
              ) : detailCommission.savingMode === 'withdraw_requested' ? (
                <button
                  type="button"
                  onClick={() => {
                    setDetailCommission(null);
                    setActiveTab('payouts');
                  }}
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                >
                  Lihat Status Persetujuan
                </button>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={() => setDetailCommission(null)}
                className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Edit Komisi (Super Admin Only) */}
      {editTarget && isSuperAdmin && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                  Edit Komisi Partner Grup
                </h3>
                <p className="font-mono-tabular mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {editTarget.invoiceNumber} · {editTarget.partnerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEdit} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                    Nama Anggota Reseller
                  </label>
                  <input
                    type="text"
                    value={editResellerName}
                    onChange={(e) => setEditResellerName(e.target.value)}
                    placeholder="Opsional"
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                    Kode Anggota
                  </label>
                  <input
                    type="text"
                    value={editResellerCode}
                    onChange={(e) => setEditResellerCode(e.target.value)}
                    placeholder="Opsional"
                    className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                    Nilai Transaksi (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editOrderTotal}
                    onChange={(e) => {
                      const nextOrder = Math.max(0, Number(e.target.value) || 0);
                      setEditOrderTotal(nextOrder);
                      setEditCommissionAmount(Math.round((nextOrder * editCommissionPct) / 100));
                    }}
                    className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                    Persentase Komisi (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    required
                    value={editCommissionPct}
                    onChange={(e) => {
                      const nextPct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      setEditCommissionPct(nextPct);
                      setEditCommissionAmount(Math.round((editOrderTotal * nextPct) / 100));
                    }}
                    className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Nominal Komisi (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={editCommissionAmount}
                  onChange={(e) => setEditCommissionAmount(Math.max(0, Number(e.target.value) || 0))}
                  className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-semibold text-[#1677FF] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Status Komisi
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as CommissionStatus)}
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="approved">Ditabung / Belum Dicairkan</option>
                  <option value="paid">Sudah Dicairkan</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ajukan Pencairan (Dicairkan) */}
      {withdrawModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                  Ajukan Pencairan Komisi (Dicairkan)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Dana tidak langsung keluar dari kas sebelum disetujui Super Admin.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWithdrawModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitWithdraw} className="mt-4 space-y-4">
              <div className="rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3 text-xs dark:border-slate-800 dark:bg-slate-800/60">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Jumlah Item Komisi</span>
                  <span className="font-semibold text-[#1D2129] dark:text-white">
                    {withdrawTargets.length} transaksi
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Total Nominal Diajukan</span>
                  <span className="font-mono-tabular text-sm font-bold text-[#1677FF] dark:text-blue-400">
                    {formatRupiah(withdrawTotalAmount)}
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Rekening Bank / E-Wallet Tujuan <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={bankAccountInfo}
                  onChange={(e) => setBankAccountInfo(e.target.value)}
                  placeholder="Contoh: BCA 1234567890 a/n Nama Partner Grup"
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Catatan Pengajuan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={withdrawNotes}
                  onChange={(e) => setWithdrawNotes(e.target.value)}
                  placeholder="Catatan tambahan untuk Super Admin..."
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setWithdrawModalOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingWithdraw}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {submittingWithdraw ? 'Mengirim...' : 'Kirim Pengajuan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Super Admin Setujui & Cairkan */}
      {approveTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                  Setujui &amp; Cairkan Komisi Partner Grup
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Saldo Kas &amp; Bank akan dipotong dan otomatis dicatat ke Pengeluaran setelah disetujui.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmApprove} className="mt-4 space-y-4">
              <div className="rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-3 text-xs space-y-1.5 dark:border-slate-800 dark:bg-slate-800/60">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Pengajuan</span>
                  <span className="font-mono-tabular font-semibold text-[#1D2129] dark:text-white">
                    {approveTarget.requestNumber} · {approveTarget.partnerName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Rekening Tujuan</span>
                  <span className="font-medium text-[#1D2129] dark:text-slate-200">
                    {approveTarget.bankAccountInfo || '-'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Nominal Dicairkan</span>
                  <span className="font-mono-tabular text-sm font-bold text-[#52C41A]">
                    {formatRupiah(approveTarget.amount)}
                  </span>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Pilih Akun Kas &amp; Bank Sumber Dana <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={selectedCashAccountId}
                  onChange={(e) => setSelectedCashAccountId(e.target.value)}
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="">-- Pilih Akun Kas / Bank --</option>
                  {activeCashAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.bankName}) — Saldo: {formatRupiah(acc.balance ?? 0)}
                    </option>
                  ))}
                </select>
                {selectedCashAccount && (selectedCashAccount.balance ?? 0) < approveTarget.amount && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    Saldo {selectedCashAccount.name} tidak mencukupi untuk nominal pencairan ini.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Catatan Persetujuan (Opsional)
                </label>
                <input
                  type="text"
                  value={approveNotes}
                  onChange={(e) => setApproveNotes(e.target.value)}
                  placeholder="Contoh: Transfer telah dikirim ke rekening tujuan"
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Bukti Transfer (Bukti Trf)
                </label>
                {approveProofUrl && isSafeMediaUrl(resolveMediaUrl(approveProofUrl)) ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E6E8EC] bg-[#FAFAFB] p-2.5 dark:border-slate-700 dark:bg-slate-800/60">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {resolveMediaUrl(approveProofUrl).toLowerCase().split('?')[0].endsWith('.pdf') ? (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
                          <FileText className="h-5 w-5" />
                        </div>
                      ) : (
                        <img
                          src={resolveMediaUrl(approveProofUrl)}
                          alt="Bukti Transfer"
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 shrink-0 rounded-md border border-[#E6E8EC] object-cover dark:border-slate-700"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#1D2129] dark:text-white">
                          Bukti transfer terunggah
                        </div>
                        <a
                          href={resolveMediaUrl(approveProofUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1677FF] hover:underline"
                        >
                          <span>Lihat Bukti</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setApproveProofUrl('')}
                      className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-400"
                    >
                      Hapus
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#D0D5DD] bg-[#FAFAFB] px-3 py-3 text-xs font-medium text-slate-600 transition-colors hover:border-[#1677FF] hover:bg-[#F0F7FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300 dark:hover:border-blue-500">
                    <Upload className="h-4 w-4 shrink-0" />
                    <span>
                      {uploadingProof
                        ? 'Mengunggah bukti transfer...'
                        : 'Unggah Bukti Transfer (JPG, PNG, WEBP, atau PDF · Maks 10 MB)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      disabled={uploadingProof}
                      onChange={handleUploadTransferProof}
                      className="sr-only"
                    />
                  </label>
                )}
                {uploadProofError && (
                  <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {uploadProofError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setApproveTarget(null)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    processingDecision ||
                    uploadingProof ||
                    !selectedCashAccount ||
                    (selectedCashAccount.balance ?? 0) < approveTarget.amount
                  }
                  className="rounded-lg bg-[#52C41A] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-60"
                >
                  {processingDecision ? 'Memproses...' : 'Setujui & Keluarkan Saldo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Super Admin Tolak */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1D2129] dark:text-white">
                  Tolak Pengajuan Pencairan
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Komisi pada {rejectTarget.requestNumber} akan dikembalikan ke status Ditabung.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1D2129] dark:text-slate-200">
                  Alasan Penolakan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Contoh: Nomor rekening belum sesuai atau masih ditahan sementara..."
                  className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={processingDecision}
                  className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
                >
                  {processingDecision ? 'Memproses...' : 'Tolak & Kembalikan ke Tabungan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
