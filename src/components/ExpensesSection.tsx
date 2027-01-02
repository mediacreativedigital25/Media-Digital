import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, compareNewestFirst, formatDateShort, formatRupiah, isSafeMediaUrl, resolveMediaUrl } from '../lib/api.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  CashBankAccount,
  CashBankAccountType,
  CostCategory,
  CostEntry,
  ExpenseActivityRecord,
  ExpenseCategoryRecord,
  ExpenseStatus,
  ExpenseTransaction,
  MediaAsset,
  OrderRecord,
  PublicUser,
  UserRole,
} from '../types/domain.ts';
import { BankLogoBadge } from './BankLogoBadge.tsx';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

export type ExpenseRouteState =
  | { view: 'list' }
  | { view: 'create' }
  | { view: 'edit'; expenseId: string };

export interface ExpensesSectionProps {
  authToken: string;
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  cashBankAccounts: CashBankAccount[];
  costs: CostEntry[];
  expenseCategories?: ExpenseCategoryRecord[];
  expenseActivities?: ExpenseActivityRecord[];
  expenseTransactions?: ExpenseTransaction[];
  users?: PublicUser[];
  orders: OrderRecord[];
  route?: ExpenseRouteState;
  onRouteChange?: (next: ExpenseRouteState) => void;
  onRefresh: () => Promise<void>;
}

export const COST_CATEGORY_OPTIONS: Array<{
  value: CostCategory;
  label: string;
  description: string;
}> = [
  {
    value: 'operasional',
    label: 'Operasional Umum',
    description: 'Listrik, internet kantor, ATK, transport, kurir, konsumsi rapat & tim',
  },
  {
    value: 'infrastruktur_r2',
    label: 'Infrastruktur / R2 / Cloud',
    description: 'Server VPS, Cloudflare R2 storage, domain, SSL, lisensi software & API',
  },
  {
    value: 'produksi_vendor',
    label: 'Produksi / Vendor',
    description: 'Fee freelancer, jasa produksi, cetak materi, subkontraktor pihak ketiga',
  },
  {
    value: 'marketing',
    label: 'Marketing & Iklan',
    description: 'Top up Meta Ads, Google Ads, TikTok Ads, KOL, materi kampanye promosi',
  },
  {
    value: 'kendaraan',
    label: 'Kendaraan',
    description: 'Pembelian BBM (bensin/solar), servis kendaraan, ganti oli, tol, parkir, & pajak',
  },
];

export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  operasional: 'Operasional Umum',
  infrastruktur_r2: 'Infrastruktur / R2 / Cloud',
  produksi_vendor: 'Produksi / Vendor',
  marketing: 'Marketing & Iklan',
  kendaraan: 'Kendaraan',
};

const ACTIVITY_PRESETS: Array<{
  title: string;
  category: CostCategory;
  hint: string;
}> = [
  {
    title: 'Langganan Cloudflare R2 Storage',
    category: 'infrastruktur_r2',
    hint: 'Biaya penyimpanan media & aset bulanan',
  },
  {
    title: 'Sewa Server VPS & Cloud Hosting',
    category: 'infrastruktur_r2',
    hint: 'Infrastruktur server aplikasi & database',
  },
  {
    title: 'Perpanjangan Domain & SSL',
    category: 'infrastruktur_r2',
    hint: 'Registrasi atau perpanjangan domain klien/internal',
  },
  {
    title: 'Langganan API & Layanan SaaS (Fonnte / AI)',
    category: 'infrastruktur_r2',
    hint: 'Gateway WhatsApp, API pihak ketiga, atau tool kerja',
  },
  {
    title: 'Tagihan Internet & Listrik Kantor',
    category: 'operasional',
    hint: 'Utilitas rutin operasional kantor',
  },
  {
    title: 'Pembelian ATK & Perlengkapan Kantor',
    category: 'operasional',
    hint: 'Alat tulis, kertas, tinta printer, dan perlengkapan kerja',
  },
  {
    title: 'Biaya Transport, Bensin & Kurir',
    category: 'operasional',
    hint: 'Pengiriman dokumen/barang atau perjalanan dinas',
  },
  {
    title: 'Konsumsi Rapat & Operasional Tim',
    category: 'operasional',
    hint: 'Makan siang tim, jamuan tamu, atau rapat proyek',
  },
  {
    title: 'Pembayaran Fee Freelancer / Talent',
    category: 'produksi_vendor',
    hint: 'Honor desainer, developer, video editor, atau penulis',
  },
  {
    title: 'Biaya Vendor Cetak & Produksi',
    category: 'produksi_vendor',
    hint: 'Vendor percetakan, merchandise, atau produksi proyek',
  },
  {
    title: 'Top Up Saldo Iklan Meta / Instagram Ads',
    category: 'marketing',
    hint: 'Anggaran kampanye iklan berbayar Meta',
  },
  {
    title: 'Top Up Saldo Iklan Google / TikTok Ads',
    category: 'marketing',
    hint: 'Anggaran kampanye pencarian & video berbayar',
  },
  {
    title: 'Pengisian BBM / Bahan Bakar Kendaraan',
    category: 'kendaraan',
    hint: 'Pembelian bensin atau solar kendaraan operasional',
  },
  {
    title: 'Servis & Perawatan Kendaraan',
    category: 'kendaraan',
    hint: 'Servis berkala, ganti oli, ban, atau perbaikan kendaraan',
  },
  {
    title: 'Biaya Tol, Parkir & Operasional Jalan',
    category: 'kendaraan',
    hint: 'Saldo e-toll, parkir lapangan, atau retribusi perjalanan',
  },
];

const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  partner_group: 'Partner Grup',
  partner: 'Partner',
  client: 'Client',
};

const ACCOUNT_TYPE_LABELS: Record<CashBankAccountType, string> = {
  bank: 'Bank Transfer',
  qris: 'QRIS',
  ewallet: 'E-Wallet',
  virtual_account: 'Virtual Account',
  cash: 'Kas Tunai',
};

type RowPickerState =
  | { type: 'user'; rowIndex: number }
  | { type: 'category'; rowIndex: number }
  | { type: 'activity'; rowIndex: number }
  | { type: 'market'; rowIndex: number }
  | { type: 'cashBank'; rowIndex: number }
  | null;

function isPdfUrl(url?: string): boolean {
  if (!url) return false;
  return url.toLowerCase().split('?')[0].endsWith('.pdf');
}

function formatNotesSummary(params: {
  category: CostCategory | '';
  isVehicleCategory?: boolean;
  purchaseDate?: string;
  vehiclePlate?: string;
  fuelLiters?: string | number;
  notes?: string;
}): string {
  const parts: string[] = [];
  if (params.purchaseDate?.trim()) {
    parts.push(`Tgl Beli: ${formatDateShort(params.purchaseDate.trim())}`);
  }
  if (params.isVehicleCategory ?? params.category === 'kendaraan') {
    if (params.vehiclePlate?.trim()) {
      parts.push(`Nopol: ${params.vehiclePlate.trim().toUpperCase()}`);
    }
    if (
      params.fuelLiters !== undefined &&
      params.fuelLiters !== '' &&
      Number(params.fuelLiters) > 0
    ) {
      parts.push(`${params.fuelLiters} Liter`);
    }
  }
  if (params.notes?.trim()) {
    parts.push(params.notes.trim());
  }
  return parts.join(' · ');
}

interface FormExpenseRow {
  id: string;
  userName: string;
  category: CostCategory | '';
  activity: string;
  businessLineKey: BusinessLineKey | 'holding' | '';
  cashBankAccountId: string;
  amount: string;
  purchaseDate: string;
  vehiclePlate: string;
  fuelLiters: string;
  notes: string;
  proofUrl: string;
  uploading?: boolean;
  uploadError?: string;
}

export function ExpensesSection({
  authToken,
  currentUser,
  businessLines,
  cashBankAccounts,
  expenseCategories = [],
  expenseActivities = [],
  expenseTransactions = [],
  users = [],
  route,
  onRouteChange,
  onRefresh,
}: ExpensesSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();

  const categoryLabelMap = useMemo(() => {
    const map: Record<string, string> = { ...COST_CATEGORY_LABELS };
    for (const c of expenseCategories) {
      map[c.key] = c.name;
    }
    return map;
  }, [expenseCategories]);

  const vehicleCategoryKeys = useMemo(() => {
    const set = new Set<string>(['kendaraan']);
    for (const c of expenseCategories) {
      if (c.requiresVehicleDetails) set.add(c.key);
    }
    return set;
  }, [expenseCategories]);

  const activeCategoryOptions = useMemo(() => {
    if (expenseCategories.length > 0) {
      return expenseCategories
        .filter((c) => c.isActive)
        .map((c) => ({
          value: c.key,
          label: c.name,
          description: c.description || '',
        }));
    }
    return COST_CATEGORY_OPTIONS;
  }, [expenseCategories]);

  const activeActivityPresets = useMemo(() => {
    if (expenseActivities.length > 0) {
      return expenseActivities
        .filter((a) => a.isActive)
        .map((a) => ({
          title: a.title,
          category: a.categoryKey,
          hint: a.hint || '',
        }));
    }
    return ACTIVITY_PRESETS;
  }, [expenseActivities]);
  const canDelete = currentUser.role === 'super_admin' || currentUser.role === 'admin';
  const canApprove = currentUser.role === 'super_admin' || currentUser.role === 'admin';
  const canEditTransactionDate = currentUser.role === 'super_admin';

  // Internal route fallback if onRouteChange is not passed
  const [internalRoute, setInternalRoute] = useState<ExpenseRouteState>({ view: 'list' });
  const activeRoute = route ?? internalRoute;
  const setActiveRoute = (next: ExpenseRouteState) => {
    if (onRouteChange) {
      onRouteChange(next);
    } else {
      setInternalRoute(next);
    }
  };

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // List filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ExpenseStatus>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(10);

  // Form state
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formNotes, setFormNotes] = useState('');
  const [formStatus, setFormStatus] = useState<ExpenseStatus>('pending');
  const [formRows, setFormRows] = useState<FormExpenseRow[]>([]);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Editing existing transaction
  const [editingTransaction, setEditingTransaction] = useState<ExpenseTransaction | null>(null);

  // Modals
  const [detailTransaction, setDetailTransaction] = useState<ExpenseTransaction | null>(null);
  const [confirmDeleteTx, setConfirmDeleteTx] = useState<ExpenseTransaction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [approvingDirect, setApprovingDirect] = useState(false);
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null);

  // Column Lookup Popup Modals state
  const [pickerState, setPickerState] = useState<RowPickerState>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'all' | UserRole>('all');
  const [activityCategoryFilter, setActivityCategoryFilter] = useState<'all' | CostCategory>('all');
  const [cashBankTypeFilter, setCashBankTypeFilter] = useState<'all' | CashBankAccountType>('all');

  // Keterangan Popup state
  const [notesPopupRowIndex, setNotesPopupRowIndex] = useState<number | null>(null);
  const [notesDraftDate, setNotesDraftDate] = useState('');
  const [notesDraftPlate, setNotesDraftPlate] = useState('');
  const [notesDraftLiters, setNotesDraftLiters] = useState('');
  const [notesDraftText, setNotesDraftText] = useState('');
  const [notesDraftError, setNotesDraftError] = useState('');

  function openColumnPicker(next: Exclude<RowPickerState, null>) {
    setPickerSearch('');
    setUserRoleFilter('all');
    setActivityCategoryFilter('all');
    setCashBankTypeFilter('all');
    setPickerState(next);
  }

  function openNotesPopup(rowIndex: number) {
    const row = formRows[rowIndex];
    if (!row) return;
    setNotesDraftDate(row.purchaseDate || '');
    setNotesDraftPlate(row.vehiclePlate || '');
    setNotesDraftLiters(row.fuelLiters || '');
    setNotesDraftText(row.notes || '');
    setNotesDraftError('');
    setNotesPopupRowIndex(rowIndex);
  }

  // Active accounts for selector
  const activeCashBanks = useMemo(
    () => cashBankAccounts.filter((acc) => acc.isActive),
    [cashBankAccounts],
  );

  // Helper to create a blank row (all fields default empty until entered)
  const createDefaultRow = (customDefaults?: Partial<FormExpenseRow>): FormExpenseRow => {
    return {
      id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userName: '',
      category: '',
      activity: '',
      businessLineKey: '',
      cashBankAccountId: '',
      amount: '',
      purchaseDate: '',
      vehiclePlate: '',
      fuelLiters: '',
      notes: '',
      proofUrl: '',
      ...customDefaults,
    };
  };

  // Initialize form when route changes
  useEffect(() => {
    setPickerState(null);
    setNotesPopupRowIndex(null);
    setPreviewProofUrl(null);
    if (activeRoute.view === 'create') {
      setEditingTransaction(null);
      setFormDate(new Date().toISOString().slice(0, 10));
      setFormNotes('');
      setFormStatus('pending');
      setFormRows([]);
      setFormError('');
    } else if (activeRoute.view === 'edit') {
      const target =
        expenseTransactions.find(
          (t) =>
            t.id === activeRoute.expenseId ||
            t.code.toLowerCase() === activeRoute.expenseId.toLowerCase(),
        ) || null;
      setEditingTransaction(target);
      if (target) {
        setFormDate(target.transactionDate || new Date().toISOString().slice(0, 10));
        setFormNotes(target.notes || '');
        setFormStatus(target.status);
        setFormRows(
          target.items.map((it) => ({
            id: it.id,
            userName: it.userName,
            category: it.category,
            activity: it.activity,
            businessLineKey: it.businessLineKey,
            cashBankAccountId: it.cashBankAccountId || '',
            amount: String(it.amount),
            purchaseDate: it.purchaseDate || '',
            vehiclePlate: it.vehiclePlate || '',
            fuelLiters: it.fuelLiters !== undefined ? String(it.fuelLiters) : '',
            notes: it.notes || '',
            proofUrl: it.proofUrl || '',
          })),
        );
        setFormError('');
      }
    }
  }, [activeRoute, expenseTransactions]);

  // Lock background page scroll while any modal is open
  useEffect(() => {
    const hasOpenModal =
      pickerState !== null ||
      notesPopupRowIndex !== null ||
      Boolean(detailTransaction) ||
      Boolean(confirmDeleteTx) ||
      Boolean(previewProofUrl);
    if (!hasOpenModal) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [pickerState, notesPopupRowIndex, detailTransaction, confirmDeleteTx, previewProofUrl]);

  // Keep modal escape handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (notesPopupRowIndex !== null) {
        setNotesPopupRowIndex(null);
        return;
      }
      if (pickerState) {
        setPickerState(null);
        return;
      }
      if (previewProofUrl) {
        setPreviewProofUrl(null);
        return;
      }
      if (confirmDeleteTx && !deleting) setConfirmDeleteTx(null);
      if (detailTransaction) setDetailTransaction(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [notesPopupRowIndex, pickerState, previewProofUrl, confirmDeleteTx, detailTransaction, deleting]);

  // Summary statistics
  const currentMonthPrefix = useMemo(() => new Date().toISOString().slice(0, 7), []);

  const stats = useMemo(() => {
    let totalAll = 0;
    let totalApproved = 0;
    let totalPending = 0;
    let totalThisMonth = 0;

    for (const tx of expenseTransactions) {
      totalAll += tx.totalAmount;
      if (tx.status === 'approved') {
        totalApproved += tx.totalAmount;
      } else if (tx.status === 'pending') {
        totalPending += tx.totalAmount;
      }
      if (tx.transactionDate.startsWith(currentMonthPrefix)) {
        totalThisMonth += tx.totalAmount;
      }
    }

    return {
      totalAll,
      totalApproved,
      totalPending,
      totalThisMonth,
      count: expenseTransactions.length,
    };
  }, [expenseTransactions, currentMonthPrefix]);

  // Filtered transactions
  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenseTransactions.filter((tx) => {
      if (statusFilter !== 'all' && tx.status !== statusFilter) return false;
      if (dateFrom && tx.transactionDate < dateFrom) return false;
      if (dateTo && tx.transactionDate > dateTo) return false;
      if (!q) return true;

      const codeMatch = tx.code.toLowerCase().includes(q);
      const recordedMatch = tx.recordedBy.toLowerCase().includes(q);
      const notesMatch = (tx.notes || '').toLowerCase().includes(q);
      const itemMatch = tx.items.some(
        (it) =>
          it.userName.toLowerCase().includes(q) ||
          it.activity.toLowerCase().includes(q) ||
          (categoryLabelMap[it.category] || it.category).toLowerCase().includes(q) ||
          it.businessLineName.toLowerCase().includes(q) ||
          (it.cashBankAccountName || '').toLowerCase().includes(q) ||
          (it.vehiclePlate || '').toLowerCase().includes(q) ||
          (it.purchaseDate || '').toLowerCase().includes(q) ||
          (it.notes || '').toLowerCase().includes(q),
      );

      return codeMatch || recordedMatch || notesMatch || itemMatch;
    }).sort((a, b) =>
      compareNewestFirst(
        a.transactionDate,
        b.transactionDate,
        a.createdAt,
        b.createdAt,
        a.code,
        b.code,
      ),
    );
  }, [expenseTransactions, searchQuery, statusFilter, dateFrom, dateTo, categoryLabelMap]);

  const displayedTransactions = useMemo(
    () => filteredTransactions.slice(0, pageSize),
    [filteredTransactions, pageSize],
  );

  const filteredTotalAmount = useMemo(
    () => filteredTransactions.reduce((sum, tx) => sum + tx.totalAmount, 0),
    [filteredTransactions],
  );

  // Form row handlers
  function handleAddRow() {
    setFormRows((prev) => [...prev, createDefaultRow()]);
  }

  function handleRemoveRow(index: number) {
    setFormRows((prev) => prev.filter((_, idx) => idx !== index));
  }

  function handleUpdateRowField<K extends keyof FormExpenseRow>(
    index: number,
    field: K,
    value: FormExpenseRow[K],
  ) {
    setFormRows((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  }

  function updateRowCategory(index: number, nextCategory: CostCategory) {
    const isVehicleNext = vehicleCategoryKeys.has(nextCategory);
    setFormRows((prev) => {
      const copy = [...prev];
      const current = copy[index];
      if (!current) return prev;
      copy[index] = {
        ...current,
        category: nextCategory,
        vehiclePlate: isVehicleNext ? current.vehiclePlate : '',
        fuelLiters: isVehicleNext ? current.fuelLiters : '',
      };
      return copy;
    });
  }

  function handleSaveNotesPopup() {
    if (notesPopupRowIndex === null) return;
    const row = formRows[notesPopupRowIndex];
    if (!row) {
      setNotesPopupRowIndex(null);
      return;
    }

    const isVehicle = vehicleCategoryKeys.has(row.category);
    const trimmedLiters = notesDraftLiters.trim();
    if (isVehicle && trimmedLiters !== '') {
      const numericLiters = Number(trimmedLiters);
      if (!Number.isFinite(numericLiters) || numericLiters <= 0) {
        setNotesDraftError('Jumlah liter harus berupa angka lebih dari 0.');
        return;
      }
    }

    setFormRows((prev) => {
      const copy = [...prev];
      const target = copy[notesPopupRowIndex];
      if (!target) return prev;
      copy[notesPopupRowIndex] = {
        ...target,
        purchaseDate: notesDraftDate.trim(),
        vehiclePlate: isVehicle ? notesDraftPlate.trim().toUpperCase() : '',
        fuelLiters: isVehicle ? trimmedLiters : '',
        notes: notesDraftText.trim(),
      };
      return copy;
    });
    setNotesDraftError('');
    setNotesPopupRowIndex(null);
  }

  // Row file upload handler (auto-converts to WebP on server, supports HEIC / PDF)
  async function handleRowUploadProof(index: number, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      handleUpdateRowField(index, 'uploadError', 'Ukuran file maksimal 10 MB.');
      e.target.value = '';
      return;
    }

    handleUpdateRowField(index, 'uploading', true);
    handleUpdateRowField(index, 'uploadError', undefined);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('scope', 'payment_proof');
      formData.append('variant', 'payment_proof');

      const res = await apiFetch<{ asset?: Partial<MediaAsset>; url?: string }>('/api/media/upload', {
        method: 'POST',
        token: authToken,
        body: formData,
      });

      const uploadedUrl = res?.asset?.url || res?.url;
      if (!uploadedUrl) {
        throw new Error('Server tidak mengembalikan URL file yang valid.');
      }

      handleUpdateRowField(index, 'proofUrl', uploadedUrl);
    } catch (err) {
      handleUpdateRowField(
        index,
        'uploadError',
        err instanceof Error ? err.message : 'Gagal mengunggah nota/bukti.',
      );
    } finally {
      handleUpdateRowField(index, 'uploading', false);
      e.target.value = '';
    }
  }

  // Form computed total
  const formTotalAmount = useMemo(() => {
    return formRows.reduce((sum, r) => sum + (Math.max(0, Number(r.amount)) || 0), 0);
  }, [formRows]);

  // Submit form
  async function handleSubmitForm(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setFeedback(null);

    if (formRows.length === 0) {
      setFormError('Harap tambahkan minimal 1 baris pengeluaran.');
      return;
    }

    // Validate each row
    for (let i = 0; i < formRows.length; i++) {
      const row = formRows[i];
      if (!row.userName.trim()) {
        setFormError(`Baris #${i + 1}: Nama Pengguna wajib dipilih atau diisi.`);
        return;
      }
      if (!row.category) {
        setFormError(`Baris #${i + 1}: Jenis Pengeluaran wajib dipilih.`);
        return;
      }
      if (!row.activity.trim()) {
        setFormError(`Baris #${i + 1}: Aktivitas wajib diisi atau dipilih.`);
        return;
      }
      if (!row.businessLineKey) {
        setFormError(`Baris #${i + 1}: Market wajib dipilih.`);
        return;
      }
      if (!row.cashBankAccountId) {
        setFormError(`Baris #${i + 1}: Sumber Kas / Bank wajib dipilih.`);
        return;
      }
      const num = Number(row.amount);
      if (!Number.isFinite(num) || num <= 0) {
        setFormError(`Baris #${i + 1}: Nominal harus lebih dari 0.`);
        return;
      }
    }

    const ok = await confirm({
      title: editingTransaction ? 'Konfirmasi Simpan Perubahan' : 'Konfirmasi Simpan Pengeluaran',
      message: editingTransaction
        ? `Apakah Anda yakin ingin menyimpan perubahan transaksi pengeluaran ${editingTransaction.code}?`
        : `Apakah Anda yakin ingin menyimpan transaksi pengeluaran baru (${formRows.length} baris)?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const itemsPayload = formRows.map((r) => {
        const isVehicle = vehicleCategoryKeys.has(r.category);
        const parsedLiters =
          isVehicle && r.fuelLiters.trim() && Number(r.fuelLiters) > 0
            ? Number(Number(r.fuelLiters).toFixed(2))
            : undefined;
        return {
          id: r.id.startsWith('row-') ? undefined : r.id,
          userName: r.userName.trim(),
          category: r.category as CostCategory,
          activity: r.activity.trim(),
          businessLineKey: r.businessLineKey as BusinessLineKey | 'holding',
          cashBankAccountId: r.cashBankAccountId || undefined,
          amount: Math.round(Number(r.amount)),
          purchaseDate: r.purchaseDate.trim() || undefined,
          vehiclePlate: isVehicle && r.vehiclePlate.trim() ? r.vehiclePlate.trim().toUpperCase() : undefined,
          fuelLiters: parsedLiters,
          notes: r.notes.trim(),
          proofUrl: r.proofUrl.trim() || undefined,
        };
      });

      const effectiveTransactionDate = canEditTransactionDate
        ? formDate
        : editingTransaction
          ? editingTransaction.transactionDate
          : new Date().toISOString().slice(0, 10);

      let savedMessage = '';
      if (editingTransaction) {
        // Edit mode
        const res = await apiFetch<{ expenseTransaction: ExpenseTransaction }>(
          `/api/finance/expense-transactions/${encodeURIComponent(editingTransaction.id)}`,
          {
            method: 'PATCH',
            token: authToken,
            body: JSON.stringify({
              transactionDate: effectiveTransactionDate,
              notes: formNotes,
              status: formStatus,
              items: itemsPayload,
            }),
          },
        );

        const updated = res.expenseTransaction;
        savedMessage =
          updated.status === 'approved'
            ? `Transaksi ${updated.code} berhasil diperbarui & disetujui (Kas/Bank telah terpotong).`
            : `Transaksi pengeluaran ${updated.code} berhasil diperbarui (Status: ${updated.status}).`;
        setFeedback({
          type: 'success',
          text: savedMessage,
        });
      } else {
        // Create mode -> initial status is always Pending, code generated on server
        const res = await apiFetch<{ expenseTransaction: ExpenseTransaction }>(
          '/api/finance/expense-transactions',
          {
            method: 'POST',
            token: authToken,
            body: JSON.stringify({
              transactionDate: effectiveTransactionDate,
              notes: formNotes,
              items: itemsPayload,
            }),
          },
        );

        const created = res.expenseTransaction;
        savedMessage = `Transaksi pengeluaran ${created.code} berhasil dibuat dengan status Pending (menunggu Approval).`;
        setFeedback({
          type: 'success',
          text: savedMessage,
        });
      }

      await onRefresh();
      setActiveRoute({ view: 'list' });
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMessage,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan transaksi pengeluaran.');
    } finally {
      setSaving(false);
    }
  }

  // Quick Approval action from Detail Modal
  async function handleDirectApprove(tx: ExpenseTransaction) {
    if (!canApprove) return;
    setApprovingDirect(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ expenseTransaction: ExpenseTransaction }>(
        `/api/finance/expense-transactions/${encodeURIComponent(tx.id)}`,
        {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            status: 'approved',
          }),
        },
      );
      setDetailTransaction(res.expenseTransaction);
      setFeedback({
        type: 'success',
        text: `Transaksi ${tx.code} telah disetujui (Approval berhasil, saldo kas/bank terpotong).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyetujui transaksi pengeluaran.',
      });
    } finally {
      setApprovingDirect(false);
    }
  }

  // Delete transaction action
  async function handleConfirmDelete() {
    if (!confirmDeleteTx || !canDelete) return;
    loading.start('Menghapus data...');
    setDeleting(true);
    setFeedback(null);
    try {
      await apiFetch(
        `/api/finance/expense-transactions/${encodeURIComponent(confirmDeleteTx.id)}`,
        {
          method: 'DELETE',
          token: authToken,
        },
      );
      const deletedMsg = `Transaksi pengeluaran ${confirmDeleteTx.code} telah dihapus.${
        confirmDeleteTx.status === 'approved' ? ' Saldo kas/bank telah dikembalikan.' : ''
      }`;
      setFeedback({
        type: 'success',
        text: deletedMsg,
      });
      setConfirmDeleteTx(null);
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
        text: err instanceof Error ? err.message : 'Gagal menghapus transaksi pengeluaran.',
      });
      setConfirmDeleteTx(null);
    } finally {
      setDeleting(false);
    }
  }

  // Full directory of users for Nama Pengguna popup (ensures currentUser is always available)
  const directoryUsers = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of users) {
      map.set(u.id, u);
    }
    if (!map.has(currentUser.id)) {
      map.set(currentUser.id, currentUser);
    }
    return Array.from(map.values());
  }, [currentUser, users]);

  const filteredPickerUsers = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return directoryUsers.filter((u) => {
      if (userRoleFilter !== 'all' && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.userCode.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        USER_ROLE_LABELS[u.role].toLowerCase().includes(q)
      );
    });
  }, [directoryUsers, pickerSearch, userRoleFilter]);

  const filteredPickerCategories = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return activeCategoryOptions;
    return activeCategoryOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        opt.description.toLowerCase().includes(q),
    );
  }, [pickerSearch, activeCategoryOptions]);

  const filteredPickerActivities = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return activeActivityPresets.filter((item) => {
      if (activityCategoryFilter !== 'all' && item.category !== activityCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        (categoryLabelMap[item.category] || item.category).toLowerCase().includes(q)
      );
    });
  }, [pickerSearch, activityCategoryFilter, activeActivityPresets, categoryLabelMap]);

  const marketOptions = useMemo(
    () => [
      {
        key: 'holding' as const,
        name: 'Holding Media Creative',
        tagline: 'Operasional pusat, overhead holding & umum lintas lini bisnis',
      },
      ...businessLines.map((bl) => ({
        key: bl.key,
        name: bl.name,
        tagline: bl.tagline || bl.description || 'Lini bisnis operasional',
      })),
    ],
    [businessLines],
  );

  const filteredPickerMarkets = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return marketOptions;
    return marketOptions.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.key.toLowerCase().includes(q) ||
        m.tagline.toLowerCase().includes(q),
    );
  }, [marketOptions, pickerSearch]);

  const filteredPickerCashBanks = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return activeCashBanks.filter((acc) => {
      if (cashBankTypeFilter !== 'all' && acc.accountType !== cashBankTypeFilter) return false;
      if (!q) return true;
      return (
        acc.code.toLowerCase().includes(q) ||
        acc.name.toLowerCase().includes(q) ||
        acc.bankName.toLowerCase().includes(q) ||
        acc.accountNumber.toLowerCase().includes(q) ||
        acc.accountHolder.toLowerCase().includes(q)
      );
    });
  }, [activeCashBanks, pickerSearch, cashBankTypeFilter]);

  // =========================================================================
  // VIEW: CREATE OR EDIT FULL PAGE
  // =========================================================================
  if (activeRoute.view === 'create' || activeRoute.view === 'edit') {
    const isEditMode = activeRoute.view === 'edit';
    const isMissing = isEditMode && !editingTransaction;
    const activePickerRow =
      pickerState && formRows[pickerState.rowIndex] ? formRows[pickerState.rowIndex] : null;

    return (
      <div className="space-y-5">
        {isMissing ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            Transaksi pengeluaran dengan ID <span className="font-mono">{activeRoute.expenseId}</span> tidak ditemukan.
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setActiveRoute({ view: 'list' })}
                className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50 dark:bg-slate-800 dark:text-white"
              >
                Kembali ke Daftar
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitForm} className="space-y-5">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              </div>
            )}

            {/* Header / Meta Card */}
            <div className="rounded-xl border border-[#E6E8EC] bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    {isEditMode
                      ? `Ubah Transaksi Pengeluaran: ${editingTransaction?.code || activeRoute.expenseId}`
                      : 'Informasi Transaksi Pengeluaran'}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {isEditMode
                      ? 'Perbarui rincian baris pengeluaran atau proses Approval untuk memotong saldo kas/bank.'
                      : 'Isi tanggal transaksi dan catatan umum, lalu lengkapi baris rincian di bawah.'}
                  </p>
                </div>

                {isEditMode && editingTransaction && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                      editingTransaction.status === 'approved'
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : editingTransaction.status === 'rejected'
                          ? 'border border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                          : 'border border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                    }`}
                  >
                    {editingTransaction.status === 'approved' && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {editingTransaction.status === 'pending' && <Clock className="h-3.5 w-3.5" />}
                    {editingTransaction.status === 'rejected' && <XCircle className="h-3.5 w-3.5" />}
                    {editingTransaction.status === 'approved'
                      ? 'Disetujui (Kas Berkurang)'
                      : editingTransaction.status === 'rejected'
                        ? 'Ditolak'
                        : 'Pending (Menunggu Approval)'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Kode Transaksi
                  </label>
                  <div className="mt-1.5 flex h-[36px] items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 text-xs font-mono font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
                    {isEditMode && editingTransaction ? (
                      editingTransaction.code
                    ) : (
                      <span className="truncate italic text-slate-400">
                        Otomatis (Format: CE{new Date().getFullYear()}
                        {String(new Date().getMonth() + 1).padStart(2, '0')}0001)
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {isEditMode
                      ? 'Kode transaksi unik yang tidak dapat diubah.'
                      : 'Akan digenerate otomatis saat disimpan.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tanggal Transaksi *
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    disabled={!canEditTransactionDate}
                    readOnly={!canEditTransactionDate}
                    onChange={(e) => {
                      if (!canEditTransactionDate) return;
                      setFormDate(e.target.value);
                    }}
                    className={`font-mono-tabular mt-1.5 h-[36px] w-full rounded-lg border border-[#E6E8EC] px-3 text-xs shadow-2xs focus:outline-none dark:border-slate-700 ${
                      canEditTransactionDate
                        ? 'bg-white text-[#1D2129] focus:border-[#1677FF] dark:bg-slate-800 dark:text-white'
                        : 'cursor-not-allowed bg-[#F5F6F8] font-medium text-slate-600 dark:bg-slate-800/70 dark:text-slate-300'
                    }`}
                  />
                  {!canEditTransactionDate && (
                    <p className="mt-1 text-[11px] text-slate-400">
                      {isEditMode
                        ? 'Tanggal transaksi terkunci (hanya Super Admin yang dapat mengubah).'
                        : 'Otomatis tanggal hari ini (terkunci selain Super Admin).'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Status Transaksi &amp; Kas
                  </label>
                  {isEditMode ? (
                    <select
                      value={formStatus}
                      onChange={(e) => setFormStatus(e.target.value as ExpenseStatus)}
                      disabled={!canApprove}
                      className="mt-1.5 h-[35px] w-full rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs font-medium text-[#1D2129] shadow-2xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="pending">Pending (Menunggu Approval - Kas Belum Berkurang)</option>
                      <option value="approved">Disetujui (Approved - Kas/Bank Berkurang)</option>
                      <option value="rejected">Ditolak (Rejected - Kas Tidak Berkurang)</option>
                    </select>
                  ) : (
                    <div className="mt-1.5 flex h-[35px] items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-3 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                      <span>Pending (Awal)</span>
                      <span className="text-[11px] text-amber-600 dark:text-amber-400">
                        Kas berkurang saat Approval
                      </span>
                    </div>
                  )}
                  <p className="mt-1 text-[11px] text-slate-400">
                    {isEditMode
                      ? 'Pilih "Disetujui" agar saldo kas/bank otomatis terpotong sesuai rincian nominal.'
                      : 'Status awal transaksi selalu Pending. Kas akan dipotong saat status diubah ke Approval.'}
                  </p>
                </div>

                <div className="md:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Catatan Transaksi / Memo Umum
                  </label>
                  <input
                    type="text"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Contoh: Pengeluaran operasional bulanan tim atau rekap invoice vendor..."
                    className="mt-1.5 h-[36px] w-full rounded-lg border border-[#E6E8EC] bg-white px-3 text-xs text-[#1D2129] shadow-2xs placeholder:text-slate-400 focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* Quick Approval Warning / Info Callout in Edit mode */}
            {isEditMode && formStatus === 'approved' && editingTransaction?.status !== 'approved' && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Konfirmasi Approval Pemotongan Kas:</span>
                    <p className="mt-0.5">
                      Anda memilih status <span className="font-bold underline">Disetujui (Approved)</span>.
                      Saat formulir ini disimpan, saldo masing-masing Sumber Kas/Bank di bawah ini akan
                      otomatis berkurang sebesar total <span className="font-bold">{formatRupiah(formTotalAmount)}</span>.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Repeater Table Card */}
            <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    Daftar Rincian Pengeluaran ({formRows.length} Baris)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Klik ikon cari di setiap kolom untuk memilih Nama Pengguna, Jenis Pengeluaran, Aktivitas, Market, dan Sumber Kas/Bank melalui popup.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Baris Pengeluaran</span>
                </button>
              </div>

              {/* Responsive Repeater Table */}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1220px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E6E8EC] bg-[#FAFAFB] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                      <th className="w-10 px-3 py-3 text-center">#</th>
                      <th className="w-44 px-3 py-3">Nama Pengguna *</th>
                      <th className="w-48 px-3 py-3">Jenis Pengeluaran *</th>
                      <th className="w-52 px-3 py-3">Aktivitas *</th>
                      <th className="w-44 px-3 py-3">Market *</th>
                      <th className="w-48 px-3 py-3">Sumber Kas / Bank *</th>
                      <th className="w-36 px-3 py-3">Nominal (Rp) *</th>
                      <th className="w-56 px-3 py-3">Keterangan</th>
                      <th className="w-32 px-3 py-3">Upload Bukti</th>
                      <th className="w-12 px-3 py-3 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                    {formRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-5 py-8 text-center text-xs text-slate-400">
                          Belum ada baris rincian pengeluaran yang dientri. Klik tombol{' '}
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            Tambah Baris Pengeluaran
                          </span>{' '}
                          di atas untuk menambahkan rincian.
                        </td>
                      </tr>
                    ) : (
                      formRows.map((row, idx) => {
                      const selectedMarket = row.businessLineKey
                        ? marketOptions.find((m) => m.key === row.businessLineKey)
                        : undefined;
                      const selectedCashBank = row.cashBankAccountId
                        ? activeCashBanks.find((acc) => acc.id === row.cashBankAccountId)
                        : undefined;

                      return (
                        <tr
                          key={row.id}
                          className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                        >
                          {/* Index */}
                          <td className="px-3 py-3 text-center font-mono font-medium text-slate-400">
                            {idx + 1}
                          </td>

                          {/* 1. Nama Pengguna (Popup Lookup) */}
                          <td className="px-3 py-3">
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                readOnly
                                value={row.userName}
                                onClick={() => openColumnPicker({ type: 'user', rowIndex: idx })}
                                placeholder="Pilih Pengguna..."
                                className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-8 pl-2.5 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => openColumnPicker({ type: 'user', rowIndex: idx })}
                                title="Cari & Pilih Nama Pengguna"
                                aria-label="Cari & Pilih Nama Pengguna"
                                className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                              >
                                <Search className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>

                          {/* 2. Jenis Pengeluaran (Popup Lookup) */}
                          <td className="px-3 py-3">
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                readOnly
                                value={row.category ? categoryLabelMap[row.category] || row.category : ''}
                                onClick={() => openColumnPicker({ type: 'category', rowIndex: idx })}
                                placeholder="Pilih Jenis..."
                                className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-8 pl-2.5 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => openColumnPicker({ type: 'category', rowIndex: idx })}
                                title="Pilih Jenis Pengeluaran"
                                aria-label="Pilih Jenis Pengeluaran"
                                className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                              >
                                <Search className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>

                          {/* 3. Aktivitas (Input + Popup Contoh Aktivitas) */}
                          <td className="px-3 py-3">
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                required
                                value={row.activity}
                                onChange={(e) => handleUpdateRowField(idx, 'activity', e.target.value)}
                                placeholder="Ketik / pilih aktivitas..."
                                className="w-full rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-8 pl-2.5 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => openColumnPicker({ type: 'activity', rowIndex: idx })}
                                title="Pilih Contoh Aktivitas"
                                aria-label="Pilih Contoh Aktivitas"
                                className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                              >
                                <Search className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>

                          {/* 4. Market (Popup Lookup) */}
                          <td className="px-3 py-3">
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                readOnly
                                value={row.businessLineKey ? selectedMarket?.name || row.businessLineKey : ''}
                                onClick={() => openColumnPicker({ type: 'market', rowIndex: idx })}
                                placeholder="Pilih Market..."
                                className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-8 pl-2.5 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => openColumnPicker({ type: 'market', rowIndex: idx })}
                                title="Pilih Market / Lini Bisnis"
                                aria-label="Pilih Market / Lini Bisnis"
                                className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                              >
                                <Search className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>

                          {/* 5. Sumber Kas / Bank (Popup Lookup) */}
                          <td className="px-3 py-3">
                            <div className="relative flex items-center">
                              <input
                                type="text"
                                readOnly
                                value={
                                  selectedCashBank
                                    ? `${selectedCashBank.name} (${selectedCashBank.bankName})`
                                    : ''
                                }
                                onClick={() => openColumnPicker({ type: 'cashBank', rowIndex: idx })}
                                placeholder="Pilih Kas / Bank..."
                                className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-8 pl-2.5 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => openColumnPicker({ type: 'cashBank', rowIndex: idx })}
                                title="Pilih Sumber Kas / Bank"
                                aria-label="Pilih Sumber Kas / Bank"
                                className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                              >
                                <Search className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>

                          {/* 6. Nominal */}
                          <td className="px-3 py-3">
                            <input
                              type="number"
                              required
                              min={1}
                              value={row.amount}
                              onChange={(e) => handleUpdateRowField(idx, 'amount', e.target.value)}
                              placeholder="0"
                              className="font-mono-tabular w-full rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                            />
                          </td>

                          {/* 7. Keterangan (Popup Dinamis sesuai Jenis Pengeluaran) */}
                          <td className="px-3 py-3">
                            {(() => {
                              const notesSummary = formatNotesSummary({
                                category: row.category,
                                isVehicleCategory: vehicleCategoryKeys.has(row.category),
                                purchaseDate: row.purchaseDate,
                                vehiclePlate: row.vehiclePlate,
                                fuelLiters: row.fuelLiters,
                                notes: row.notes,
                              });
                              return (
                                <div className="relative flex items-center">
                                  <button
                                    type="button"
                                    onClick={() => openNotesPopup(idx)}
                                    title={notesSummary || 'Isi Keterangan Pengeluaran'}
                                    className="w-full cursor-pointer rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-8 pl-2.5 text-left text-xs text-[#1D2129] transition-colors hover:border-[#1677FF] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                                  >
                                    {notesSummary ? (
                                      <span className="block truncate">{notesSummary}</span>
                                    ) : (
                                      <span className="block truncate text-slate-400">
                                        Isi keterangan...
                                      </span>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openNotesPopup(idx)}
                                    title="Buka Popup Keterangan"
                                    aria-label="Buka Popup Keterangan"
                                    className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-[#E6F4FF] hover:text-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              );
                            })()}
                          </td>

                          {/* 8. Upload Bukti */}
                          <td className="px-3 py-3">
                            <div className="space-y-1">
                              {row.proofUrl ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewProofUrl(row.proofUrl)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-[#1677FF] transition hover:bg-[#E6F4FF] dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
                                  >
                                    {isPdfUrl(row.proofUrl) ? (
                                      <FileText className="h-3 w-3" />
                                    ) : (
                                      <Eye className="h-3 w-3" />
                                    )}
                                    Lihat
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateRowField(idx, 'proofUrl', '')}
                                    title="Hapus Bukti"
                                    className="rounded p-1 text-slate-400 hover:text-red-500 dark:hover:text-red-400"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <div>
                                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-dashed border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700">
                                    {row.uploading ? (
                                      <RefreshCw className="h-3 w-3 animate-spin text-[#1677FF]" />
                                    ) : (
                                      <Upload className="h-3 w-3 text-slate-500" />
                                    )}
                                    <span>{row.uploading ? 'Upload...' : 'Upload'}</span>
                                    <input
                                      type="file"
                                      accept="image/*,application/pdf,.heic,.heif"
                                      className="hidden"
                                      disabled={row.uploading}
                                      onChange={(e) => handleRowUploadProof(idx, e)}
                                    />
                                  </label>
                                </div>
                              )}

                              {row.uploadError && (
                                <p className="text-[10px] leading-tight text-red-500">
                                  {row.uploadError}
                                </p>
                              )}
                            </div>
                          </td>

                          {/* Action: Delete Row */}
                          <td className="px-3 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(idx)}
                              title="Hapus Baris"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Bottom Total Summary */}
              <div className="flex flex-wrap items-center justify-end gap-4 border-t border-[#E6E8EC] bg-[#FAFAFB] px-5 py-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="text-right">
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Total {formRows.length} Baris Pengeluaran:
                  </span>
                  <span className="font-mono-tabular text-lg font-bold text-[#1677FF]">
                    {formatRupiah(formTotalAmount)}
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Submit Actions */}
            <section className="flex flex-wrap items-center justify-end gap-2.5 rounded-xl border border-[#E6E8EC] bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setActiveRoute({ view: 'list' })}
                disabled={saving}
                className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
              >
                {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                <span>{isEditMode ? 'Simpan Perubahan' : 'Simpan Pengeluaran (Pending)'}</span>
              </button>
            </section>
          </form>
        )}

        {/* ===================================================================
            COLUMN LOOKUP POPUP MODALS (Nama Pengguna, Jenis, Aktivitas, Market, Kas/Bank)
            =================================================================== */}
        {pickerState && activePickerRow && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => setPickerState(null)}
          >
            <div
              className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                    {pickerState.type === 'user' &&
                      `Cari & Pilih Nama Pengguna (Baris #${pickerState.rowIndex + 1})`}
                    {pickerState.type === 'category' &&
                      `Pilih Jenis Pengeluaran (Baris #${pickerState.rowIndex + 1})`}
                    {pickerState.type === 'activity' &&
                      `Pilih Contoh Aktivitas Pengeluaran (Baris #${pickerState.rowIndex + 1})`}
                    {pickerState.type === 'market' &&
                      `Pilih Market / Lini Bisnis (Baris #${pickerState.rowIndex + 1})`}
                    {pickerState.type === 'cashBank' &&
                      `Pilih Sumber Kas / Bank (Baris #${pickerState.rowIndex + 1})`}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {pickerState.type === 'user' &&
                      'Pilih PIC / pengguna dari daftar Pengguna & Role atau gunakan nama manual.'}
                    {pickerState.type === 'category' &&
                      'Tentukan kategori akuntansi untuk baris pengeluaran ini.'}
                    {pickerState.type === 'activity' &&
                      'Pilih contoh aktivitas standar atau ketik aktivitas khusus.'}
                    {pickerState.type === 'market' &&
                      'Pilih alokasi biaya untuk Holding pusat atau lini bisnis tertentu.'}
                    {pickerState.type === 'cashBank' &&
                      'Pilih akun kas atau rekening bank yang akan dipotong saat transaksi disetujui.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerState(null)}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                  aria-label="Tutup popup pilihan"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Search & Filter Bar */}
              <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E6E8EC] bg-[#FAFAFB] px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setPickerState(null);
                      else if (e.key === 'Enter') e.preventDefault();
                    }}
                    placeholder={
                      pickerState.type === 'user'
                        ? 'Cari kode, nama pengguna, email, atau role...'
                        : pickerState.type === 'category'
                          ? 'Cari jenis pengeluaran atau contoh biaya...'
                          : pickerState.type === 'activity'
                            ? 'Cari contoh aktivitas atau ketik nama aktivitas baru...'
                            : pickerState.type === 'market'
                              ? 'Cari nama market atau kode key...'
                              : 'Cari kode, nama akun, nama bank, atau no. rekening...'
                    }
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pr-3 pl-8 text-xs focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                {pickerState.type === 'user' && (
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value as 'all' | UserRole)}
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="all">Semua Role</option>
                    <option value="super_admin">Super Admin</option>
                    <option value="admin">Admin</option>
                    <option value="partner">Partner</option>
                    <option value="client">Client</option>
                  </select>
                )}

                {pickerState.type === 'activity' && (
                  <select
                    value={activityCategoryFilter}
                    onChange={(e) =>
                      setActivityCategoryFilter(e.target.value as 'all' | CostCategory)
                    }
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="all">Semua Jenis Pengeluaran</option>
                    {activeCategoryOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}

                {pickerState.type === 'cashBank' && (
                  <select
                    value={cashBankTypeFilter}
                    onChange={(e) =>
                      setCashBankTypeFilter(e.target.value as 'all' | CashBankAccountType)
                    }
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="all">Semua Tipe Akun</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="qris">QRIS</option>
                    <option value="ewallet">E-Wallet</option>
                    <option value="virtual_account">Virtual Account</option>
                    <option value="cash">Kas Tunai</option>
                  </select>
                )}
              </div>

              {/* Modal Table Body */}
              <div className="flex-1 overflow-y-auto">
                {/* 1. USER PICKER */}
                {pickerState.type === 'user' && (
                  <>
                    {pickerSearch.trim() && (
                      <div className="flex items-center justify-between border-b border-[#E6E8EC] bg-[#F0F7FF] px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-blue-950/30">
                        <span className="text-slate-600 dark:text-slate-300">
                          Gunakan nama manual:{' '}
                          <strong className="text-[#1D2129] dark:text-white">
                            &ldquo;{pickerSearch.trim()}&rdquo;
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateRowField(
                              pickerState.rowIndex,
                              'userName',
                              pickerSearch.trim(),
                            );
                            setPickerState(null);
                          }}
                          className="rounded-md bg-[#1677FF] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0958D9]"
                        >
                          Pakai Nama Ini
                        </button>
                      </div>
                    )}
                    {filteredPickerUsers.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        Tidak ada pengguna yang cocok dengan pencarian.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Kode</th>
                            <th className="px-4 py-2.5 font-medium">Nama &amp; Role</th>
                            <th className="px-4 py-2.5 font-medium">Email &amp; WhatsApp</th>
                            <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                          {filteredPickerUsers.map((u) => {
                            const isSelected =
                              activePickerRow.userName.trim().toLowerCase() ===
                              u.name.trim().toLowerCase();
                            return (
                              <tr
                                key={u.id}
                                onClick={() => {
                                  handleUpdateRowField(pickerState.rowIndex, 'userName', u.name);
                                  setPickerState(null);
                                }}
                                className={`cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50 ${
                                  isSelected ? 'bg-[#F0F7FF]/70 dark:bg-blue-950/20' : ''
                                }`}
                              >
                                <td className="font-mono-tabular px-4 py-3 font-bold text-[#1677FF] whitespace-nowrap">
                                  {u.userCode}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-medium text-[#1D2129] dark:text-white">
                                    {u.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {USER_ROLE_LABELS[u.role]}
                                    {u.partnerCode ? ` · ${u.partnerCode}` : ''}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="text-[#1D2129] dark:text-slate-200">{u.email}</div>
                                  <div className="font-mono-tabular text-[11px] text-slate-500">
                                    +{u.phone}
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateRowField(pickerState.rowIndex, 'userName', u.name);
                                      setPickerState(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                                  >
                                    {isSelected && <Check className="h-3 w-3" />}
                                    <span>{isSelected ? 'Terpilih' : 'Pilih'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </>
                )}

                {/* 2. CATEGORY (JENIS PENGELUARAN) PICKER */}
                {pickerState.type === 'category' && (
                  <>
                    {filteredPickerCategories.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        Tidak ada jenis pengeluaran yang cocok dengan pencarian.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Jenis Pengeluaran</th>
                            <th className="px-4 py-2.5 font-medium">Cakupan &amp; Contoh Biaya</th>
                            <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                          {filteredPickerCategories.map((opt) => {
                            const isSelected = activePickerRow.category === opt.value;
                            return (
                              <tr
                                key={opt.value}
                                onClick={() => {
                                  updateRowCategory(pickerState.rowIndex, opt.value);
                                  setPickerState(null);
                                }}
                                className={`cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50 ${
                                  isSelected ? 'bg-[#F0F7FF]/70 dark:bg-blue-950/20' : ''
                                }`}
                              >
                                <td className="px-4 py-3 font-semibold text-[#1D2129] dark:text-white whitespace-nowrap">
                                  {opt.label}
                                </td>
                                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                                  {opt.description}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateRowCategory(pickerState.rowIndex, opt.value);
                                      setPickerState(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                                  >
                                    {isSelected && <Check className="h-3 w-3" />}
                                    <span>{isSelected ? 'Terpilih' : 'Pilih'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </>
                )}

                {/* 3. ACTIVITY (AKTIVITAS) PICKER */}
                {pickerState.type === 'activity' && (
                  <>
                    {pickerSearch.trim() && (
                      <div className="flex items-center justify-between border-b border-[#E6E8EC] bg-[#F0F7FF] px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-blue-950/30">
                        <span className="text-slate-600 dark:text-slate-300">
                          Gunakan aktivitas khusus:{' '}
                          <strong className="text-[#1D2129] dark:text-white">
                            &ldquo;{pickerSearch.trim()}&rdquo;
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateRowField(
                              pickerState.rowIndex,
                              'activity',
                              pickerSearch.trim(),
                            );
                            setPickerState(null);
                          }}
                          className="rounded-md bg-[#1677FF] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0958D9]"
                        >
                          Pakai Aktivitas Ini
                        </button>
                      </div>
                    )}
                    {filteredPickerActivities.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        Tidak ada contoh aktivitas yang cocok. Anda dapat memakai teks di atas.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Contoh Aktivitas</th>
                            <th className="px-4 py-2.5 font-medium">Jenis Pengeluaran</th>
                            <th className="px-4 py-2.5 font-medium">Keterangan</th>
                            <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                          {filteredPickerActivities.map((item) => {
                            const isSelected =
                              activePickerRow.activity.trim().toLowerCase() ===
                              item.title.toLowerCase();
                            return (
                              <tr
                                key={item.title}
                                onClick={() => {
                                  handleUpdateRowField(pickerState.rowIndex, 'activity', item.title);
                                  updateRowCategory(pickerState.rowIndex, item.category);
                                  setPickerState(null);
                                }}
                                className={`cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50 ${
                                  isSelected ? 'bg-[#F0F7FF]/70 dark:bg-blue-950/20' : ''
                                }`}
                              >
                                <td className="px-4 py-3 font-medium text-[#1D2129] dark:text-white">
                                  {item.title}
                                </td>
                                <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                  {categoryLabelMap[item.category] || item.category}
                                </td>
                                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                                  {item.hint}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateRowField(
                                        pickerState.rowIndex,
                                        'activity',
                                        item.title,
                                      );
                                      updateRowCategory(pickerState.rowIndex, item.category);
                                      setPickerState(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                                  >
                                    {isSelected && <Check className="h-3 w-3" />}
                                    <span>{isSelected ? 'Terpilih' : 'Pilih'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </>
                )}

                {/* 4. MARKET / BUSINESS LINE PICKER */}
                {pickerState.type === 'market' && (
                  <>
                    {filteredPickerMarkets.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        Tidak ada market / lini bisnis yang cocok dengan pencarian.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Kode Key</th>
                            <th className="px-4 py-2.5 font-medium">Nama Market / Lini Bisnis</th>
                            <th className="px-4 py-2.5 font-medium">Keterangan</th>
                            <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                          {filteredPickerMarkets.map((mkt) => {
                            const isSelected = activePickerRow.businessLineKey === mkt.key;
                            return (
                              <tr
                                key={mkt.key}
                                onClick={() => {
                                  handleUpdateRowField(
                                    pickerState.rowIndex,
                                    'businessLineKey',
                                    mkt.key,
                                  );
                                  setPickerState(null);
                                }}
                                className={`cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50 ${
                                  isSelected ? 'bg-[#F0F7FF]/70 dark:bg-blue-950/20' : ''
                                }`}
                              >
                                <td className="font-mono-tabular px-4 py-3 font-bold text-[#1677FF] whitespace-nowrap">
                                  {mkt.key}
                                </td>
                                <td className="px-4 py-3 font-semibold text-[#1D2129] dark:text-white whitespace-nowrap">
                                  {mkt.name}
                                </td>
                                <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                                  {mkt.tagline}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateRowField(
                                        pickerState.rowIndex,
                                        'businessLineKey',
                                        mkt.key,
                                      );
                                      setPickerState(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                                  >
                                    {isSelected && <Check className="h-3 w-3" />}
                                    <span>{isSelected ? 'Terpilih' : 'Pilih'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </>
                )}

                {/* 5. CASH & BANK PICKER */}
                {pickerState.type === 'cashBank' && (
                  <>
                    {filteredPickerCashBanks.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        Tidak ada akun Kas / Bank aktif yang cocok dengan pencarian.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Akun &amp; Bank</th>
                            <th className="px-4 py-2.5 font-medium">Tipe &amp; No. Rekening</th>
                            <th className="px-4 py-2.5 text-right font-medium">Saldo</th>
                            <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                          {filteredPickerCashBanks.map((acc) => {
                            const isSelected = activePickerRow.cashBankAccountId === acc.id;
                            return (
                              <tr
                                key={acc.id}
                                onClick={() => {
                                  handleUpdateRowField(
                                    pickerState.rowIndex,
                                    'cashBankAccountId',
                                    acc.id,
                                  );
                                  setPickerState(null);
                                }}
                                className={`cursor-pointer transition-colors hover:bg-[#F0F7FF] dark:hover:bg-slate-800/50 ${
                                  isSelected ? 'bg-[#F0F7FF]/70 dark:bg-blue-950/20' : ''
                                }`}
                              >
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-2.5">
                                    <BankLogoBadge
                                      bankLogoSlug={acc.bankLogoSlug}
                                      bankName={acc.bankName}
                                      accountType={acc.accountType}
                                    />
                                    <div>
                                      <div className="font-semibold text-[#1D2129] dark:text-white">
                                        {acc.name}
                                      </div>
                                      <div className="font-mono-tabular text-[11px] text-slate-500">
                                        {acc.code} · {acc.bankName}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-medium text-slate-700 dark:text-slate-200">
                                    {ACCOUNT_TYPE_LABELS[acc.accountType]}
                                  </div>
                                  <div className="font-mono-tabular text-[11px] text-slate-500">
                                    {acc.accountNumber || '-'} · {acc.accountHolder}
                                  </div>
                                </td>
                                <td className="font-mono-tabular px-4 py-3 text-right font-semibold text-[#1D2129] dark:text-white whitespace-nowrap">
                                  {acc.balance !== undefined ? formatRupiah(acc.balance) : '-'}
                                </td>
                                <td className="px-5 py-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateRowField(
                                        pickerState.rowIndex,
                                        'cashBankAccountId',
                                        acc.id,
                                      );
                                      setPickerState(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#1677FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0958D9]"
                                  >
                                    {isSelected && <Check className="h-3 w-3" />}
                                    <span>{isSelected ? 'Terpilih' : 'Pilih'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            KETERANGAN POPUP MODAL (Dinamis: Kendaraan vs Operasional/Lainnya)
            =================================================================== */}
        {notesPopupRowIndex !== null && formRows[notesPopupRowIndex] && (() => {
          const targetRow = formRows[notesPopupRowIndex];
          const isVehicleCategory = vehicleCategoryKeys.has(targetRow.category);
          const categoryLabel = targetRow.category
            ? categoryLabelMap[targetRow.category] || targetRow.category
            : 'Belum Dipilih';

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
              role="dialog"
              aria-modal="true"
              aria-label="Popup Keterangan Pengeluaran"
              onClick={() => setNotesPopupRowIndex(null)}
            >
              <div
                className="flex w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                        Keterangan Pengeluaran (Baris #{notesPopupRowIndex + 1})
                      </h3>
                      <span className="rounded-md bg-[#F0F7FF] px-2 py-0.5 text-[11px] font-semibold text-[#1677FF] dark:bg-blue-950/40 dark:text-blue-300">
                        {categoryLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {isVehicleCategory
                        ? 'Lengkapi Tanggal Pembelian, Nopol, Liter, dan Keterangan kendaraan.'
                        : 'Lengkapi Tanggal Pembelian dan Keterangan pengeluaran.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNotesPopupRowIndex(null)}
                    className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                    aria-label="Tutup popup keterangan"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-4 p-5 text-xs">
                  {!targetRow.category && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                      Jenis pengeluaran belum dipilih. Pilih jenis pengeluaran{' '}
                      <strong>Kendaraan</strong> pada tabel jika ingin mengisi Nopol &amp; Liter.
                    </div>
                  )}

                  {notesDraftError && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                      {notesDraftError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Tanggal Pembelian
                    </label>
                    <input
                      type="date"
                      value={notesDraftDate}
                      onChange={(e) => setNotesDraftDate(e.target.value)}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>

                  {isVehicleCategory && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Nopol
                        </label>
                        <input
                          type="text"
                          value={notesDraftPlate}
                          onChange={(e) => setNotesDraftPlate(e.target.value.toUpperCase())}
                          placeholder="Contoh: B 1234 XYZ"
                          className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-mono uppercase text-[#1D2129] placeholder:normal-case placeholder:font-sans focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Liter
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={notesDraftLiters}
                          onChange={(e) => setNotesDraftLiters(e.target.value)}
                          placeholder="Contoh: 25"
                          className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Keterangan
                    </label>
                    <textarea
                      rows={3}
                      value={notesDraftText}
                      onChange={(e) => setNotesDraftText(e.target.value)}
                      placeholder={
                        isVehicleCategory
                          ? 'Contoh: Pengisian Pertamax untuk operasional lapangan...'
                          : 'Contoh: Detail pembelian atau catatan pengeluaran...'
                      }
                      className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[#E6E8EC] bg-[#FAFAFB] px-5 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <button
                    type="button"
                    onClick={() => setNotesPopupRowIndex(null)}
                    className="rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveNotesPopup}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Masukkan ke Tabel</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
        {previewProofUrl && isSafeMediaUrl(resolveMediaUrl(previewProofUrl)) && (() => {
          const safePreview = resolveMediaUrl(previewProofUrl);
          return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Pratinjau Bukti Pengeluaran"
            onClick={() => setPreviewProofUrl(null)}
          >
            <div
              className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-3.5 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-[#1D2129] dark:text-white">
                  Pratinjau Bukti / Nota Pengeluaran
                </h3>
                <div className="flex items-center gap-2">
                  <a
                    href={safePreview}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-[#E6E8EC] px-2.5 py-1 text-xs font-medium text-[#1677FF] hover:bg-[#F0F7FF] dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <span>Buka Tab Baru</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewProofUrl(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800"
                    aria-label="Tutup pratinjau bukti"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-auto bg-[#FAFAFB] p-4 dark:bg-slate-950">
                {isPdfUrl(safePreview) ? (
                  <iframe
                    src={safePreview}
                    title="Pratinjau Dokumen Bukti PDF"
                    className="h-[70vh] w-full rounded-lg border border-[#E6E8EC] bg-white dark:border-slate-800"
                  />
                ) : (
                  <img
                    src={safePreview}
                    alt="Bukti Pengeluaran"
                    className="mx-auto max-h-[70vh] rounded-lg object-contain"
                  />
                )}
              </div>
            </div>
          </div>
          );
        })()}
      </div>
    );
  }

  // =========================================================================
  // VIEW: LIST TRANSAKSI PENGELUARAN
  // =========================================================================
  return (
    <div className="space-y-4">
      {/* Metric Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Pengeluaran Bulan Ini
          </span>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-[#1D2129] dark:text-white">
            {formatRupiah(stats.totalThisMonth)}
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">Periode {currentMonthPrefix}</span>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Menunggu Approval (Pending)
            </span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-amber-600 dark:text-amber-400">
            {formatRupiah(stats.totalPending)}
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">Kas belum berkurang</span>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Disetujui (Approved)
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {formatRupiah(stats.totalApproved)}
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">Kas/Bank telah terpotong</span>
        </div>

        <div className="rounded-xl border border-[#E6E8EC] bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Transaksi
          </span>
          <div className="font-mono-tabular mt-2 text-xl font-bold text-[#1D2129] dark:text-white">
            {stats.count} Transaksi
          </div>
          <span className="mt-1 block text-[11px] text-slate-400">
            Akumulasi: {formatRupiah(stats.totalAll)}
          </span>
        </div>
      </div>

      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode transaksi, PIC, aktivitas, market, atau sumber kas..."
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={setDateFrom}
        onDateToChange={setDateTo}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ExpenseStatus)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status</option>
              <option value="pending">Pending</option>
              <option value="approved">Disetujui (Approved)</option>
              <option value="rejected">Ditolak</option>
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setFeedback(null);
            setActiveRoute({ view: 'create' });
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Tambah Pengeluaran</span>
        </button>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {displayedTransactions.length} dari {filteredTransactions.length} transaksi · Total{' '}
          <span className="font-semibold text-[#1D2129] dark:text-white">
            {formatRupiah(filteredTotalAmount)}
          </span>
        </div>
      </div>

      {/* Feedback Banner */}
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

      {/* Main List Table Card */}
      <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900">
        {displayedTransactions.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada transaksi pengeluaran yang sesuai filter. Klik{' '}
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setActiveRoute({ view: 'create' });
              }}
              className="font-semibold text-[#1677FF] hover:underline"
            >
              Tambah Pengeluaran
            </button>{' '}
            untuk mencatat transaksi pengeluaran baru.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Kode Transaksi</th>
                  <th className="px-4 py-3 font-medium">Tanggal</th>
                  <th className="px-4 py-3 font-medium">Dibuat Oleh</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Total Nominal</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {displayedTransactions.map((tx) => {
                  return (
                    <tr
                      key={tx.id}
                      className="transition-colors hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30"
                    >
                      {/* Kode Transaksi */}
                      <td className="px-5 py-3.5 font-mono font-semibold text-[#1677FF]">
                        {tx.code}
                      </td>

                      {/* Tanggal */}
                      <td className="font-mono-tabular px-4 py-3.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatDateShort(tx.transactionDate)}
                      </td>

                      {/* Dibuat Oleh */}
                      <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        <div className="text-xs font-medium text-[#1D2129] dark:text-white">
                          {tx.recordedBy}
                        </div>
                        {tx.approvedBy && (
                          <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                            Disetujui: {tx.approvedBy}
                          </div>
                        )}
                      </td>

                      {/* Status Badge */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            tx.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                              : tx.status === 'rejected'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                                : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                          }`}
                        >
                          {tx.status === 'approved' && <CheckCircle2 className="h-3 w-3" />}
                          {tx.status === 'pending' && <Clock className="h-3 w-3" />}
                          {tx.status === 'rejected' && <XCircle className="h-3 w-3" />}
                          {tx.status === 'approved'
                            ? 'Disetujui'
                            : tx.status === 'rejected'
                              ? 'Ditolak'
                              : 'Pending'}
                        </span>
                      </td>

                      {/* Total Nominal */}
                      <td className="font-mono-tabular px-4 py-3.5 font-semibold text-[#1D2129] dark:text-white whitespace-nowrap">
                        {formatRupiah(tx.totalAmount)}
                      </td>

                      {/* Aksi (Icon saja sesuai preferensi) */}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {/* Detail - Eye icon */}
                          <button
                            type="button"
                            onClick={() => setDetailTransaction(tx)}
                            title="Lihat Detail Transaksi"
                            aria-label={`Lihat detail ${tx.code}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          {/* Edit - Pencil icon */}
                          <button
                            type="button"
                            onClick={() => setActiveRoute({ view: 'edit', expenseId: tx.id })}
                            title="Ubah Transaksi & Approval"
                            aria-label={`Ubah transaksi ${tx.code}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          {/* Delete - Trash icon */}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTx(tx)}
                              title="Hapus Transaksi"
                              aria-label={`Hapus transaksi ${tx.code}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                            >
                              <Trash2 className="h-4 w-4" />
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

      {/* =====================================================================
          DETAIL MODAL
          ===================================================================== */}
      {detailTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="relative max-h-[90vh] w-full max-w-7xl overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-mono text-base font-bold text-[#1D2129] dark:text-white">
                      {detailTransaction.code}
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        detailTransaction.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : detailTransaction.status === 'rejected'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300'
                            : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      {detailTransaction.status === 'approved' && <CheckCircle2 className="h-3 w-3" />}
                      {detailTransaction.status === 'pending' && <Clock className="h-3 w-3" />}
                      {detailTransaction.status === 'rejected' && <XCircle className="h-3 w-3" />}
                      {detailTransaction.status === 'approved'
                        ? 'Disetujui (Kas Terpotong)'
                        : detailTransaction.status === 'rejected'
                          ? 'Ditolak'
                          : 'Pending (Menunggu Approval)'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tanggal: {formatDateShort(detailTransaction.transactionDate)} • Dicatat oleh:{' '}
                    {detailTransaction.recordedBy}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDetailTransaction(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto p-6 space-y-5 flex-1">
              {/* Meta Grid */}
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 rounded-xl border border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <span className="block text-[11px] text-slate-400">Total Pengeluaran</span>
                  <span className="font-mono-tabular font-display text-base font-bold text-blue-600 dark:text-blue-400">
                    {formatRupiah(detailTransaction.totalAmount)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Jumlah Baris</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {detailTransaction.items.length} Baris Item
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Pencatat Transaksi</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {detailTransaction.recordedBy}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-400">Disetujui Oleh</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {detailTransaction.approvedBy ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {detailTransaction.approvedBy}
                      </span>
                    ) : (
                      <span className="italic text-slate-400">Belum disetujui</span>
                    )}
                  </span>
                </div>
              </div>

              {detailTransaction.notes && (
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-white">Catatan Transaksi: </span>
                  {detailTransaction.notes}
                </div>
              )}

              {/* Items Table */}
              <div>
                <h4 className="font-display text-xs font-semibold text-[#1D2129] dark:text-white mb-2">
                  Rincian 8 Kolom Pengeluaran:
                </h4>
                <div className="overflow-x-auto rounded-lg border border-[#E6E8EC] dark:border-slate-800">
                  <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6E8EC] bg-[#F8F9FB] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                        <th className="px-3 py-2.5 text-center">#</th>
                        <th className="px-3 py-2.5">Nama Pengguna</th>
                        <th className="px-3 py-2.5">Jenis Pengeluaran</th>
                        <th className="px-3 py-2.5">Aktivitas</th>
                        <th className="px-3 py-2.5">Market</th>
                        <th className="px-3 py-2.5">Sumber Kas / Bank</th>
                        <th className="px-3 py-2.5 text-right">Nominal</th>
                        <th className="px-3 py-2.5">Keterangan</th>
                        <th className="px-3 py-2.5 text-center">Bukti</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                      {detailTransaction.items.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td className="px-3 py-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                            {it.userName}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                            {categoryLabelMap[it.category] || it.category}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-[#1D2129] dark:text-white">
                            {it.activity}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                            {it.businessLineName}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                            {it.cashBankAccountName || '-'}
                          </td>
                          <td className="font-mono-tabular px-3 py-2.5 text-right font-semibold text-[#1D2129] dark:text-white">
                            {formatRupiah(it.amount)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500 max-w-xs">
                            {formatNotesSummary({
                              category: it.category,
                              isVehicleCategory: vehicleCategoryKeys.has(it.category),
                              purchaseDate: it.purchaseDate,
                              vehiclePlate: it.vehiclePlate,
                              fuelLiters: it.fuelLiters,
                              notes: it.notes,
                            }) || '-'}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {it.proofUrl && isSafeMediaUrl(resolveMediaUrl(it.proofUrl)) ? (
                              <a
                                href={resolveMediaUrl(it.proofUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-400"
                              >
                                {isPdfUrl(resolveMediaUrl(it.proofUrl)) ? (
                                  <FileText className="h-3 w-3" />
                                ) : (
                                  <Eye className="h-3 w-3" />
                                )}
                                Lihat
                              </a>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E8EC] bg-[#F8F9FB] px-6 py-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                {detailTransaction.status === 'pending' && canApprove && (
                  <button
                    type="button"
                    onClick={() => handleDirectApprove(detailTransaction)}
                    disabled={approvingDirect}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {approvingDirect ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Setujui Sekarang (Approve & Potong Kas)
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = detailTransaction.id;
                    setDetailTransaction(null);
                    setActiveRoute({ view: 'edit', expenseId: id });
                  }}
                  className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Ubah Transaksi
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTransaction(null)}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          DELETE CONFIRMATION MODAL
          ===================================================================== */}
      {confirmDeleteTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[#E6E8EC] bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertTriangle className="h-6 w-6" />
            </div>

            <h3 className="mt-4 font-display text-base font-bold text-[#1D2129] dark:text-white">
              Hapus Transaksi {confirmDeleteTx.code}?
            </h3>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Transaksi pengeluaran ini memiliki {confirmDeleteTx.items.length} baris dengan total{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                {formatRupiah(confirmDeleteTx.totalAmount)}
              </span>
              .
            </p>

            {confirmDeleteTx.status === 'approved' && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                <span className="font-semibold">Catatan Kas:</span> Karena transaksi ini sudah Disetujui,
                menghapus transaksi akan otomatis mengembalikan (refund) saldo kas/bank yang terpotong.
              </div>
            )}

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteTx(null)}
                disabled={deleting}
                className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Tidak
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-red-700 disabled:opacity-50"
              >
                {deleting && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
