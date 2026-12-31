import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Lock, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  BusinessLine,
  BusinessLineKey,
  Product,
  ProductCategory,
  PublicUser,
} from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface ProductCategoriesSectionProps {
  authToken: string;
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  categories: ProductCategory[];
  products: Product[];
  onRefresh: () => Promise<void>;
}

function getNextPreviewCode(categories: ProductCategory[]): string {
  let maxSeq = 0;
  for (const c of categories) {
    const m = /^KAT(\d+)$/i.exec((c.code || '').trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `KAT${String(maxSeq + 1).padStart(3, '0')}`;
}

export function ProductCategoriesSection({
  authToken,
  currentUser,
  businessLines,
  categories,
  products,
  onRefresh,
}: ProductCategoriesSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const [searchQuery, setSearchQuery] = useState('');
  const [lineFilter, setLineFilter] = useState<'all' | BusinessLineKey>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ProductCategory | null>(null);
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState<ProductCategory | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Form fields
  const [name, setName] = useState('');
  const [businessLineKey, setBusinessLineKey] = useState<string>('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const canManage = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  // Lock background page scroll while any modal is open
  useEffect(() => {
    if (!modalOpen && !confirmDeleteCategory) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [modalOpen, confirmDeleteCategory]);

  const productCountByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      const key = (p.category || '').trim().toLowerCase();
      if (!key) continue;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [products]);

  const businessLineNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const bl of businessLines) {
      map.set(bl.key, bl.name);
    }
    return map;
  }, [businessLines]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categories.filter((cat) => {
      const matchLine =
        lineFilter === 'all' || (cat.businessLineKey || '') === lineFilter;
      const matchStatus =
        statusFilter === 'all' || (statusFilter === 'active' ? cat.isActive : !cat.isActive);
      const lineName = cat.businessLineKey
        ? businessLineNameMap.get(cat.businessLineKey) || cat.businessLineKey
        : 'Semua Lini';
      const matchQ =
        !q ||
        cat.code.toLowerCase().includes(q) ||
        cat.name.toLowerCase().includes(q) ||
        cat.description.toLowerCase().includes(q) ||
        lineName.toLowerCase().includes(q);
      return matchLine && matchStatus && matchQ;
    });
  }, [categories, searchQuery, lineFilter, statusFilter, businessLineNameMap]);

  const visibleCategories = useMemo(
    () => filteredCategories.slice(0, pageSize),
    [filteredCategories, pageSize],
  );

  function openCreateModal() {
    setEditingCategory(null);
    setName('');
    setBusinessLineKey('');
    setDescription('');
    setIsActive(true);
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(cat: ProductCategory) {
    setEditingCategory(cat);
    setName(cat.name);
    setBusinessLineKey(cat.businessLineKey || '');
    setDescription(cat.description);
    setIsActive(cat.isActive);
    setFormError('');
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!businessLineKey.trim()) {
      setFormError('Silakan pilih Lini Bisnis terlebih dahulu.');
      return;
    }
    if (!name.trim()) {
      setFormError('Nama Kategori wajib diisi.');
      return;
    }
    const ok = await confirm({
      title: editingCategory ? 'Konfirmasi Simpan Perubahan' : 'Konfirmasi Simpan Kategori',
      message: editingCategory
        ? `Apakah Anda yakin ingin menyimpan perubahan kategori "${name.trim()}"?`
        : `Apakah Anda yakin ingin menyimpan kategori baru "${name.trim()}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      if (editingCategory) {
        await apiFetch(`/api/product-categories/${encodeURIComponent(editingCategory.id)}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            name: name.trim(),
            businessLineKey,
            description: description.trim(),
            isActive,
          }),
        });
        setFeedback({ type: 'success', text: `Kategori "${name.trim()}" berhasil diperbarui.` });
      } else {
        await apiFetch('/api/product-categories', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify({
            name: name.trim(),
            businessLineKey: businessLineKey || undefined,
            description: description.trim(),
            isActive,
          }),
        });
        setFeedback({ type: 'success', text: `Kategori "${name.trim()}" berhasil ditambahkan.` });
      }
      const savedName = name.trim();
      const savedMsg = editingCategory
        ? `Kategori "${savedName}" berhasil diperbarui.`
        : `Kategori "${savedName}" berhasil disimpan.`;
      setModalOpen(false);
      await onRefresh();
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan kategori.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteCategory) return;
    loading.start('Menghapus data...');
    setBusyId(confirmDeleteCategory.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/product-categories/${encodeURIComponent(confirmDeleteCategory.id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      const deletedName = confirmDeleteCategory.name;
      setConfirmDeleteCategory(null);
      setFeedback({ type: 'success', text: `Kategori "${deletedName}" telah dihapus.` });
      await onRefresh();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: `Kategori "${deletedName}" telah dihapus.`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus kategori.',
      });
      setConfirmDeleteCategory(null);
    } finally {
      setBusyId(null);
    }
  }

  const previewCode = editingCategory ? editingCategory.code : getNextPreviewCode(categories);

  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari kode, nama kategori, deskripsi, atau lini bisnis..."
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
        {canManage ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Kategori</span>
          </button>
        ) : (
          <div />
        )}

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {visibleCategories.length} dari {filteredCategories.length} kategori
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
        {visibleCategories.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-10 text-center">
            <Tag className="h-6 w-6 text-slate-300 dark:text-slate-600" />
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Tidak ada kategori produk yang cocok dengan filter saat ini.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Kode</th>
                  <th className="px-4 py-3 font-medium">Nama Kategori</th>
                  <th className="px-4 py-3 font-medium">Lini Bisnis</th>
                  <th className="px-4 py-3 text-center font-medium">Jumlah Produk</th>
                  <th className="px-4 py-3 font-medium">Deskripsi</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  {canManage && <th className="px-5 py-3 text-right font-medium">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {visibleCategories.map((cat) => {
                  const usedCount = productCountByCategory.get(cat.name.trim().toLowerCase()) ?? 0;
                  const lineLabel = cat.businessLineKey
                    ? businessLineNameMap.get(cat.businessLineKey) || cat.businessLineKey
                    : 'Semua Lini';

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
                          {cat.slug}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {lineLabel}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-center font-semibold text-[#1D2129] dark:text-white">
                        {usedCount}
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
                      {canManage && (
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
                              onClick={() => setConfirmDeleteCategory(cat)}
                              className="rounded-md border border-[#E6E8EC] p-1.5 text-slate-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-800 dark:hover:bg-red-950/30"
                              title={`Hapus ${cat.name}`}
                              aria-label={`Hapus ${cat.name}`}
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

      {/* Modal Tambah / Edit Kategori */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                {editingCategory
                  ? `Ubah Kategori: ${editingCategory.name}`
                  : 'Tambah Kategori Baru'}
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
                    <span>Kode Kategori</span>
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
                  <label className="block text-xs font-medium">Lini Bisnis *</label>
                  <select
                    required
                    value={businessLineKey}
                    onChange={(e) => setBusinessLineKey(e.target.value)}
                    className={`mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 ${
                      !businessLineKey ? 'text-slate-400' : 'text-[#1D2129] dark:text-white'
                    }`}
                  >
                    <option value="" disabled>
                      Pilih Lini Bisnis
                    </option>
                    {businessLines.map((bl) => (
                      <option
                        key={bl.id}
                        value={bl.key}
                        className="text-[#1D2129] dark:text-white"
                      >
                        {bl.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium">Nama Kategori *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Undangan Digital"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium">Deskripsi</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Keterangan singkat jenis produk pada kategori ini"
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
                  Kategori aktif dan tampil pada pilihan form produk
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
                  {saving ? 'Menyimpan...' : 'Simpan Kategori'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {confirmDeleteCategory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">Konfirmasi Hapus Kategori</h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteCategory(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Hapus kategori{' '}
                <span className="font-semibold text-[#1D2129] dark:text-white">
                  {confirmDeleteCategory.name}
                </span>{' '}
                (<span className="font-mono-tabular">{confirmDeleteCategory.code}</span>)?
              </p>
              {(productCountByCategory.get(confirmDeleteCategory.name.trim().toLowerCase()) ??
                0) > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                  Kategori ini masih digunakan oleh{' '}
                  {productCountByCategory.get(confirmDeleteCategory.name.trim().toLowerCase())}{' '}
                  produk. Penghapusan akan ditolak sampai produk dipindahkan ke kategori lain.
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmDeleteCategory(null)}
                className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Tidak
              </button>
              <button
                type="button"
                disabled={busyId === confirmDeleteCategory.id}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-[#FF4D4F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#cf1322] disabled:opacity-60"
              >
                {busyId === confirmDeleteCategory.id ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
