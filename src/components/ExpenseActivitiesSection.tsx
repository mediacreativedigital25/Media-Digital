import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ListChecks, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  ExpenseActivityRecord,
  ExpenseCategoryRecord,
  PublicUser,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface ExpenseActivitiesSectionProps {
  authToken: string;
  currentUser: PublicUser;
  expenseCategories: ExpenseCategoryRecord[];
  expenseActivities: ExpenseActivityRecord[];
  onRefresh: () => Promise<void>;
}

function getNextPreviewCode(activities: ExpenseActivityRecord[]): string {
  let maxSeq = 0;
  for (const a of activities) {
    const m = /^AKT(\d+)$/i.exec((a.code || '').trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `AKT${String(maxSeq + 1).padStart(3, '0')}`;
}

export function ExpenseActivitiesSection({
  authToken,
  currentUser,
  expenseCategories,
  expenseActivities,
  onRefresh,
}: ExpenseActivitiesSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ExpenseActivityRecord | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ExpenseActivityRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Form state
  const [title, setTitle] = useState('');
  const [categoryKey, setCategoryKey] = useState('');
  const [hint, setHint] = useState('');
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

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of expenseCategories) {
      map.set(c.key, c.name);
    }
    return map;
  }, [expenseCategories]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenseActivities.filter((act) => {
      const matchCat = categoryFilter === 'all' || act.categoryKey === categoryFilter;
      const matchStatus =
        statusFilter === 'all' || (statusFilter === 'active' ? act.isActive : !act.isActive);
      const catLabel = categoryNameMap.get(act.categoryKey) || act.categoryName || act.categoryKey;
      const matchQ =
        !q ||
        act.code.toLowerCase().includes(q) ||
        act.title.toLowerCase().includes(q) ||
        catLabel.toLowerCase().includes(q) ||
        act.hint.toLowerCase().includes(q);
      return matchCat && matchStatus && matchQ;
    });
  }, [expenseActivities, searchQuery, categoryFilter, statusFilter, categoryNameMap]);

  const visible = useMemo(() => filtered.slice(0, pageSize), [filtered, pageSize]);

  function openCreateModal() {
    setEditingItem(null);
    setTitle('');
    const firstActive = expenseCategories.find((c) => c.isActive) || expenseCategories[0];
    setCategoryKey(firstActive?.key || '');
    setHint('');
    setIsActive(true);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(act: ExpenseActivityRecord) {
    setEditingItem(act);
    setTitle(act.title);
    setCategoryKey(act.categoryKey);
    setHint(act.hint);
    setIsActive(act.isActive);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setFormError('');

    if (!categoryKey.trim()) {
      setFormError('Silakan pilih Jenis Pengeluaran terlebih dahulu.');
      return;
    }
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError('Nama Aktivitas wajib diisi.');
      return;
    }

    const ok = await confirm({
      title: editingItem ? 'Simpan Perubahan Aktivitas' : 'Tambah Aktivitas Baru',
      message: editingItem
        ? `Simpan perubahan aktivitas "${cleanTitle}"?`
        : `Simpan aktivitas baru "${cleanTitle}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Batal',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    loading.start('Menyimpan aktivitas...');
    try {
      if (editingItem) {
        await apiFetch(`/api/finance/expense-activities/${encodeURIComponent(editingItem.id)}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            title: cleanTitle,
            categoryKey: categoryKey.trim(),
            hint: hint.trim(),
            isActive,
          }),
        });
      } else {
        await apiFetch('/api/finance/expense-activities', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify({
            title: cleanTitle,
            categoryKey: categoryKey.trim(),
            hint: hint.trim(),
            isActive,
          }),
        });
      }
      const msg = editingItem
        ? `Aktivitas "${cleanTitle}" berhasil diperbarui.`
        : `Aktivitas "${cleanTitle}" berhasil ditambahkan.`;
      setModalOpen(false);
      setFeedback({ type: 'success', text: msg });
      await onRefresh();
      loading.stop();
      await showAlert({ title: 'Berhasil Disimpan', message: msg, variant: 'success' });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan aktivitas.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteItem || !isSuperAdmin) return;
    loading.start('Menghapus aktivitas...');
    setBusyId(confirmDeleteItem.id);
    setFeedback(null);
    try {
      await apiFetch(
        `/api/finance/expense-activities/${encodeURIComponent(confirmDeleteItem.id)}`,
        {
          method: 'DELETE',
          token: authToken,
        },
      );
      const deletedTitle = confirmDeleteItem.title;
      setConfirmDeleteItem(null);
      setFeedback({ type: 'success', text: `Aktivitas "${deletedTitle}" telah dihapus.` });
      await onRefresh();
      loading.stop();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: `Aktivitas "${deletedTitle}" telah dihapus.`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus aktivitas.',
      });
      setConfirmDeleteItem(null);
    } finally {
      setBusyId(null);
    }
  }

  if (!isSuperAdmin) {
    return (
      <div className="rounded-xl border border-[#E6E8EC] bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Halaman Master Aktivitas Pengeluaran hanya dapat diakses oleh Super Admin.
      </div>
    );
  }

  const previewCode = editingItem ? editingItem.code : getNextPreviewCode(expenseActivities);

  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode, nama aktivitas, jenis pengeluaran, atau keterangan..."
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        filters={
          <>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Jenis Pengeluaran</option>
              {expenseCategories.map((cat) => (
                <option key={cat.id} value={cat.key}>
                  {cat.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Tambah Aktivitas</span>
        </button>

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {visible.length} dari {filtered.length} aktivitas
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
            <ListChecks className="h-6 w-6 text-slate-300 dark:text-slate-600" />
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tidak ada aktivitas yang cocok dengan filter saat ini.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Kode</th>
                  <th className="px-4 py-3 font-medium">Nama Aktivitas</th>
                  <th className="px-4 py-3 font-medium">Jenis Pengeluaran</th>
                  <th className="px-4 py-3 font-medium">Keterangan</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {visible.map((act) => {
                  const catName =
                    categoryNameMap.get(act.categoryKey) || act.categoryName || act.categoryKey;
                  return (
                    <tr key={act.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="font-mono-tabular px-5 py-3 font-semibold text-[#1677FF] whitespace-nowrap">
                        {act.code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#1D2129] dark:text-white">
                        {act.title}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {catName}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-slate-500 dark:text-slate-400">
                        <p className="line-clamp-2">{act.hint || '-'}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            act.isActive ? 'text-[#52C41A]' : 'text-slate-400'
                          }`}
                        >
                          {act.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(act)}
                            className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-600 transition-colors hover:bg-[#F5F6F8] hover:text-[#1677FF] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            title={`Edit ${act.title}`}
                            aria-label={`Edit ${act.title}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteItem(act)}
                            className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-800 dark:hover:bg-red-950/30"
                            title={`Hapus ${act.title}`}
                            aria-label={`Hapus ${act.title}`}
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
                {editingItem ? `Ubah Aktivitas: ${editingItem.title}` : 'Tambah Aktivitas Baru'}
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
                    <span>Kode Aktivitas</span>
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
                  <label className="block text-xs font-medium">Jenis Pengeluaran *</label>
                  <select
                    required
                    value={categoryKey}
                    onChange={(e) => setCategoryKey(e.target.value)}
                    className={`mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 ${
                      !categoryKey ? 'text-slate-400' : 'text-[#1D2129] dark:text-white'
                    }`}
                  >
                    <option value="" disabled>
                      Pilih Jenis Pengeluaran
                    </option>
                    {expenseCategories.map((cat) => (
                      <option
                        key={cat.id}
                        value={cat.key}
                        className="text-[#1D2129] dark:text-white"
                      >
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium">Nama Aktivitas *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Contoh: Pembayaran Pajak Bulanan"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium">Keterangan / Petunjuk</label>
                <textarea
                  rows={3}
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder="Penjelasan singkat kapan aktivitas ini dipilih saat input pengeluaran"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E6E8EC] px-3 py-2.5 text-xs dark:border-slate-700">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
                <span className="font-medium text-[#1D2129] dark:text-slate-200">
                  Aktivitas aktif dan tampil pada daftar pilihan Pengeluaran
                </span>
              </label>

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
                  {saving ? 'Menyimpan...' : 'Simpan Aktivitas'}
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
              <h3 className="font-display text-base font-semibold">Konfirmasi Hapus Aktivitas</h3>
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
                Hapus aktivitas{' '}
                <span className="font-semibold text-[#1D2129] dark:text-white">
                  {confirmDeleteItem.title}
                </span>{' '}
                (<span className="font-mono-tabular">{confirmDeleteItem.code}</span>)?
              </p>
              <p className="text-[11px] text-slate-400">
                Riwayat transaksi pengeluaran yang sudah ada tetap menyimpan nama aktivitas sebelumnya.
              </p>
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
