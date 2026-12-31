import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Car, Lock, Pencil, Plus, Tags, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  CostEntry,
  ExpenseActivityRecord,
  ExpenseCategoryRecord,
  ExpenseTransaction,
  PublicUser,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface ExpenseCategoriesSectionProps {
  authToken: string;
  currentUser: PublicUser;
  expenseCategories: ExpenseCategoryRecord[];
  expenseActivities: ExpenseActivityRecord[];
  costs: CostEntry[];
  expenseTransactions: ExpenseTransaction[];
  onRefresh: () => Promise<void>;
}

function getNextPreviewCode(categories: ExpenseCategoryRecord[]): string {
  let maxSeq = 0;
  for (const c of categories) {
    const m = /^JNS(\d+)$/i.exec((c.code || '').trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `JNS${String(maxSeq + 1).padStart(3, '0')}`;
}

export function ExpenseCategoriesSection({
  authToken,
  currentUser,
  expenseCategories,
  expenseActivities,
  costs,
  expenseTransactions,
  onRefresh,
}: ExpenseCategoriesSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ExpenseCategoryRecord | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ExpenseCategoryRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Form state
  const [name, setName] = useState('');
  const [keySlug, setKeySlug] = useState('');
  const [description, setDescription] = useState('');
  const [requiresVehicleDetails, setRequiresVehicleDetails] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const isSuperAdmin = currentUser.role === 'super_admin';

  useEffect(() => {
    if (!modalOpen && !confirmDeleteItem) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [modalOpen, confirmDeleteItem]);

  const activityCountByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const act of expenseActivities) {
      const k = (act.categoryKey || '').trim().toLowerCase();
      if (!k) continue;
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [expenseActivities]);

  const usageCountByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of costs) {
      const k = (c.category || '').trim().toLowerCase();
      if (!k) continue;
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    for (const tx of expenseTransactions) {
      for (const it of tx.items || []) {
        const k = (it.category || '').trim().toLowerCase();
        if (!k) continue;
        map.set(k, (map.get(k) ?? 0) + 1);
      }
    }
    return map;
  }, [costs, expenseTransactions]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenseCategories.filter((cat) => {
      const matchStatus =
        statusFilter === 'all' || (statusFilter === 'active' ? cat.isActive : !cat.isActive);
      const matchQ =
        !q ||
        cat.code.toLowerCase().includes(q) ||
        cat.name.toLowerCase().includes(q) ||
        cat.key.toLowerCase().includes(q) ||
        cat.description.toLowerCase().includes(q);
      return matchStatus && matchQ;
    });
  }, [expenseCategories, searchQuery, statusFilter]);

  const visible = useMemo(() => filtered.slice(0, pageSize), [filtered, pageSize]);

  function openCreateModal() {
    setEditingItem(null);
    setName('');
    setKeySlug('');
    setDescription('');
    setRequiresVehicleDetails(false);
    setIsActive(true);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(cat: ExpenseCategoryRecord) {
    setEditingItem(cat);
    setName(cat.name);
    setKeySlug(cat.key);
    setDescription(cat.description);
    setRequiresVehicleDetails(Boolean(cat.requiresVehicleDetails));
    setIsActive(cat.isActive);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setFormError('');
    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Nama Jenis Pengeluaran wajib diisi.');
      return;
    }

    const ok = await confirm({
      title: editingItem ? 'Simpan Perubahan Jenis Pengeluaran' : 'Tambah Jenis Pengeluaran Baru',
      message: editingItem
        ? `Simpan perubahan jenis pengeluaran "${cleanName}"?`
        : `Simpan jenis pengeluaran baru "${cleanName}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Batal',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    loading.start('Menyimpan jenis pengeluaran...');
    try {
      if (editingItem) {
        await apiFetch(`/api/finance/expense-categories/${encodeURIComponent(editingItem.id)}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            name: cleanName,
            description: description.trim(),
            requiresVehicleDetails,
            isActive,
          }),
        });
      } else {
        await apiFetch('/api/finance/expense-categories', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify({
            name: cleanName,
            key: keySlug.trim() || undefined,
            description: description.trim(),
            requiresVehicleDetails,
            isActive,
          }),
        });
      }
      const msg = editingItem
        ? `Jenis pengeluaran "${cleanName}" berhasil diperbarui.`
        : `Jenis pengeluaran "${cleanName}" berhasil ditambahkan.`;
      setModalOpen(false);
      setFeedback({ type: 'success', text: msg });
      await onRefresh();
      loading.stop();
      await showAlert({ title: 'Berhasil Disimpan', message: msg, variant: 'success' });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan jenis pengeluaran.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteItem || !isSuperAdmin) return;
    loading.start('Menghapus jenis pengeluaran...');
    setBusyId(confirmDeleteItem.id);
    setFeedback(null);
    try {
      await apiFetch(
        `/api/finance/expense-categories/${encodeURIComponent(confirmDeleteItem.id)}`,
        {
          method: 'DELETE',
          token: authToken,
        },
      );
      const deletedName = confirmDeleteItem.name;
      setConfirmDeleteItem(null);
      setFeedback({ type: 'success', text: `Jenis pengeluaran "${deletedName}" telah dihapus.` });
      await onRefresh();
      loading.stop();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: `Jenis pengeluaran "${deletedName}" telah dihapus.`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus jenis pengeluaran.',
      });
      setConfirmDeleteItem(null);
    } finally {
      setBusyId(null);
    }
  }

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl border border-[#E6E8EC] bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Halaman Master Jenis Pengeluaran hanya dapat diakses oleh Super Admin.
      </div>
    );
  }

  const previewCode = editingItem ? editingItem.code : getNextPreviewCode(expenseCategories);
  const autoKeyPreview = editingItem
    ? editingItem.key
    : (keySlug.trim() || name)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || '-';

  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode, nama jenis pengeluaran, key, atau keterangan..."
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Tambah Jenis Pengeluaran</span>
        </button>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {visible.length} dari {filtered.length} jenis pengeluaran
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
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
            <Tags className="h-6 w-6 text-slate-300 dark:text-slate-600" />
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tidak ada jenis pengeluaran yang cocok dengan filter saat ini.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Kode</th>
                  <th className="px-4 py-3 font-medium">Jenis Pengeluaran</th>
                  <th className="px-4 py-3 font-medium">Mode Input</th>
                  <th className="px-4 py-3 text-center font-medium">Aktivitas</th>
                  <th className="px-4 py-3 text-center font-medium">Transaksi</th>
                  <th className="px-4 py-3 font-medium">Deskripsi</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {visible.map((cat) => {
                  const actCount = activityCountByKey.get(cat.key.toLowerCase()) ?? 0;
                  const txCount = usageCountByKey.get(cat.key.toLowerCase()) ?? 0;
                  return (
                    <tr key={cat.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="font-mono-tabular px-5 py-3 font-semibold text-[#1677FF] whitespace-nowrap">
                        {cat.code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#1D2129] dark:text-white">
                          {cat.name}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-slate-400">
                          {cat.key}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {cat.requiresVehicleDetails ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#1677FF]">
                            <Car className="h-3.5 w-3.5" />
                            <span>Nopol & Liter</span>
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">Standar</span>
                        )}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-[#1D2129] dark:text-white">
                        {actCount}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-center text-slate-600 dark:text-slate-300">
                        {txCount}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-slate-500 dark:text-slate-400">
                        <p className="line-clamp-2">{cat.description || '-'}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            cat.isActive ? 'text-[#52C41A]' : 'text-slate-400'
                          }`}
                        >
                          {cat.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(cat)}
                            className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-600 transition-colors hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            title={`Edit ${cat.name}`}
                            aria-label={`Edit ${cat.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteItem(cat)}
                            className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-800 dark:hover:bg-red-950/30"
                            title={`Hapus ${cat.name}`}
                            aria-label={`Hapus ${cat.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      {/* Modal Tambah / Edit */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                {editingItem
                  ? `Ubah Jenis Pengeluaran: ${editingItem.name}`
                  : 'Tambah Jenis Pengeluaran Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Kode Jenis</span>
                    <Lock className="h-3 w-3 text-slate-400" />
                  </label>
                  <input
                    type="text"
                    value={previewCode}
                    readOnly
                    className="font-mono-tabular mt-1 w-full cursor-not-allowed rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400"
                  />
                  <p className="mt-1 text-[10px] text-slate-400">
                    Dibuat otomatis oleh sistem.
                  </p>
                </div>

                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <span>Key Sistem</span>
                    {editingItem && <Lock className="h-3 w-3 text-slate-400" />}
                  </label>
                  {editingItem ? (
                    <input
                      type="text"
                      value={editingItem.key}
                      readOnly
                      className="font-mono-tabular mt-1 w-full cursor-not-allowed rounded-lg border border-[#E6E8EC] bg-[#F5F6F8] px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400"
                    />
                  ) : (
                    <input
                      type="text"
                      value={keySlug}
                      onChange={(e) => setKeySlug(e.target.value)}
                      placeholder={autoKeyPreview === '-' ? 'otomatis_dari_nama' : autoKeyPreview}
                      className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  )}
                  <p className="mt-1 text-[10px] text-slate-400">
                    {editingItem
                      ? 'Key bersifat tetap agar riwayat transaksi tetap sinkron.'
                      : 'Opsional, otomatis dibuat dari nama jika dikosongkan.'}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium">Nama Jenis Pengeluaran *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Pajak & Legalitas"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium">Deskripsi</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Penjelasan cakupan biaya pada jenis pengeluaran ini"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E6E8EC] px-3 py-2.5 text-xs dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={requiresVehicleDetails}
                    onChange={(e) => setRequiresVehicleDetails(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                  />
                  <span className="font-medium text-[#1D2129] dark:text-slate-200">
                    Aktifkan input Nopol & Liter kendaraan
                  </span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E6E8EC] px-3 py-2.5 text-xs dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                  />
                  <span className="font-medium text-[#1D2129] dark:text-slate-200">
                    Aktif dan tampil di pilihan form pengeluaran
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Jenis Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {confirmDeleteItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                Konfirmasi Hapus Jenis Pengeluaran
              </h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Hapus jenis pengeluaran{' '}
                <span className="font-semibold text-[#1D2129] dark:text-white">
                  {confirmDeleteItem.name}
                </span>{' '}
                (<span className="font-mono-tabular">{confirmDeleteItem.code}</span>)?
              </p>
              {((activityCountByKey.get(confirmDeleteItem.key.toLowerCase()) ?? 0) > 0 ||
                (usageCountByKey.get(confirmDeleteItem.key.toLowerCase()) ?? 0) > 0) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  Jenis pengeluaran ini masih terhubung dengan{' '}
                  {activityCountByKey.get(confirmDeleteItem.key.toLowerCase()) ?? 0} aktivitas dan{' '}
                  {usageCountByKey.get(confirmDeleteItem.key.toLowerCase()) ?? 0} baris transaksi.
                  Nonaktifkan statusnya jika ingin menyembunyikan tanpa menghapus histori.
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Tidak
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeleteItem.id}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-[#FF4D4F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#cf1322] disabled:opacity-60"
              >
                {busyId === confirmDeleteItem.id ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
