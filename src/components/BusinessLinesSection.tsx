import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Image as ImageIcon, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, isSafeMediaUrl } from '../lib/api.ts';
import type { BusinessLine, PublicUser } from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';
import { PageFilterBar } from './PageFilterBar.tsx';

interface BusinessLinesSectionProps {
  authToken: string;
  currentUser: PublicUser;
  businessLines: BusinessLine[];
  onRefresh: () => Promise<void>;
}

export function BusinessLinesSection({
  authToken,
  currentUser,
  businessLines,
  onRefresh,
}: BusinessLinesSectionProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLine, setEditingLine] = useState<BusinessLine | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Form fields
  const [name, setName] = useState('');
  const [keySlug, setKeySlug] = useState('');
  const [tagline, setTagline] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('');
  const [targetMarginPct, setTargetMarginPct] = useState('60');
  const [description, setDescription] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const isSuperAdmin = currentUser.role === 'super_admin';

  const filteredLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return businessLines
      .filter((bl) => {
        if (!q) return true;
        return (
          bl.name.toLowerCase().includes(q) ||
          bl.key.toLowerCase().includes(q) ||
          bl.invoicePrefix.toLowerCase().includes(q) ||
          bl.tagline.toLowerCase().includes(q)
        );
      })
      .slice(0, pageSize);
  }, [businessLines, searchQuery, pageSize]);

  function openCreateModal() {
    setEditingLine(null);
    setName('');
    setKeySlug('');
    setTagline('');
    setInvoicePrefix('');
    setTargetMarginPct('60');
    setDescription('');
    setLogoUrl('');
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(bl: BusinessLine) {
    setEditingLine(bl);
    setName(bl.name);
    setKeySlug(bl.key);
    setTagline(bl.tagline);
    setInvoicePrefix(bl.invoicePrefix);
    setTargetMarginPct(String(bl.targetMarginPct));
    setDescription(bl.description);
    setLogoUrl(bl.logoUrl || '');
    setFormError('');
    setModalOpen(true);
  }

  async function handleUploadLogo(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('File logo harus berupa gambar (PNG, JPG, WebP, SVG).');
      return;
    }
    setFormError('');
    setUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'business-lines');
      const res = await fetch('/api/media/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        body: formData,
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Gagal mengunggah logo.');
      }
      setLogoUrl(data.url);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal mengunggah logo.');
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    const ok = await confirm({
      title: editingLine ? 'Konfirmasi Simpan Perubahan' : 'Konfirmasi Simpan Lini Bisnis',
      message: editingLine
        ? `Apakah Anda yakin ingin menyimpan perubahan lini bisnis "${name.trim()}"?`
        : `Apakah Anda yakin ingin menyimpan lini bisnis baru "${name.trim()}"?`,
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      if (editingLine) {
        await apiFetch(`/api/business-lines/${encodeURIComponent(editingLine.id)}`, {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify({
            name,
            tagline,
            invoicePrefix,
            targetMarginPct: Number(targetMarginPct) || 0,
            description,
            logoUrl: logoUrl.trim(),
          }),
        });
        setFeedback({ type: 'success', text: `Lini bisnis ${name} berhasil diperbarui.` });
      } else {
        await apiFetch('/api/business-lines', {
          method: 'POST',
          token: authToken,
          body: JSON.stringify({
            name,
            key: keySlug || undefined,
            tagline,
            invoicePrefix,
            targetMarginPct: Number(targetMarginPct) || 0,
            description,
            logoUrl: logoUrl.trim(),
          }),
        });
        setFeedback({ type: 'success', text: `Lini bisnis ${name} berhasil ditambahkan.` });
      }
      const savedMsg = editingLine
        ? `Lini bisnis "${name.trim()}" berhasil diperbarui.`
        : `Lini bisnis "${name.trim()}" berhasil disimpan.`;
      setModalOpen(false);
      await onRefresh();
      await showAlert({
        title: 'Berhasil Disimpan',
        message: savedMsg,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan lini bisnis.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(bl: BusinessLine) {
    const ok = await confirm({
      title: 'Konfirmasi Hapus Lini Bisnis',
      message: `Apakah Anda yakin ingin menghapus lini bisnis "${bl.name}"?`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Tidak',
      variant: 'delete',
    });
    if (!ok) return;

    setBusyId(bl.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/business-lines/${encodeURIComponent(bl.id)}`, {
        method: 'DELETE',
        token: authToken,
      });
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: `Lini bisnis ${bl.name} telah dihapus.` });
      await onRefresh();
      await showAlert({
        title: 'Berhasil Dihapus',
        message: `Lini bisnis "${bl.name}" telah dihapus.`,
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus lini bisnis.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari nama lini bisnis, kode key, atau prefix invoice..."
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {isSuperAdmin ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Lini Bisnis</span>
          </button>
        ) : (
          <div />
        )}

        <div className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          Menampilkan {filteredLines.length} dari {businessLines.length} lini bisnis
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
        {filteredLines.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Tidak ada lini bisnis yang cocok dengan pencarian.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E6E8EC] bg-[#FAFAFB] text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Kode Key</th>
                  <th className="px-4 py-3 font-medium">Nama Lini Bisnis &amp; Tagline</th>
                  <th className="px-4 py-3 font-medium">Prefix Invoice</th>
                  <th className="px-4 py-3 text-right font-medium">Target Margin</th>
                  <th className="px-4 py-3 font-medium">Deskripsi</th>
                  {isSuperAdmin && <th className="px-5 py-3 text-right font-medium">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8EC] dark:divide-slate-800">
                {filteredLines.map((bl) => {
                  const confirming = confirmDeleteId === bl.id;
                  return (
                    <tr key={bl.id} className="hover:bg-[#FAFAFB] dark:hover:bg-slate-800/30">
                      <td className="font-mono-tabular px-5 py-3 font-semibold text-[#1677FF] whitespace-nowrap">
                        {bl.key}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#F8FAFC] dark:border-slate-700 dark:bg-slate-800">
                            {isSafeMediaUrl(bl.logoUrl) ? (
                              <img
                                src={bl.logoUrl}
                                alt={`Logo ${bl.name}`}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-contain p-1"
                              />
                            ) : (
                              <ImageIcon className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-[#1D2129] dark:text-white">
                              {bl.name}
                            </div>
                            <div className="text-[11px] text-slate-400">{bl.tagline}</div>
                          </div>
                        </div>
                      </td>
                      <td className="font-mono-tabular px-4 py-3 font-medium whitespace-nowrap">
                        {bl.invoicePrefix}
                      </td>
                      <td className="font-mono-tabular px-4 py-3 text-right font-semibold text-[#52C41A]">
                        {bl.targetMarginPct}%
                      </td>
                      <td className="max-w-xs px-4 py-3 text-slate-500 dark:text-slate-400">
                        <p className="line-clamp-2">{bl.description}</p>
                      </td>
                      {isSuperAdmin && (
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          {confirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === bl.id}
                                onClick={() => handleDelete(bl)}
                                className="rounded-md bg-[#FF4D4F] px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                {busyId === bl.id ? '...' : 'Hapus'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-md border border-[#E6E8EC] px-2 py-1 text-[11px] dark:border-slate-700"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditModal(bl)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E6E8EC] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F5F6F8] dark:border-slate-700 dark:hover:bg-slate-800"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Ubah</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(bl)}
                                className="rounded-md border border-[#E6E8EC] p-1 text-slate-400 hover:border-red-300 hover:text-red-600 dark:border-slate-700"
                                aria-label={`Hapus ${bl.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-semibold">
                {editingLine ? `Ubah Lini Bisnis: ${editingLine.name}` : 'Tambah Lini Bisnis Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Nama Lini Bisnis</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Contoh: Studio Konten"
                    className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Kode Key</label>
                  <input
                    type="text"
                    value={keySlug}
                    readOnly={Boolean(editingLine)}
                    onChange={(e) => setKeySlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    placeholder="Otomatis dari nama"
                    className={`font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] px-3 py-2 text-xs dark:border-slate-700 ${
                      editingLine ? 'bg-[#F5F6F8] text-slate-500 dark:bg-slate-800/50' : 'bg-white dark:bg-slate-800'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Prefix Invoice</label>
                  <input
                    type="text"
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                    placeholder="INV-SK"
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs uppercase dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Target Margin (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={targetMarginPct}
                    onChange={(e) => setTargetMarginPct(e.target.value)}
                    className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium">Tagline</label>
                <input
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="Deskripsi singkat 1 baris"
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium">Deskripsi Lengkap</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-medium">Logo Lini Bisnis (Opsional)</label>
                <div className="mt-1.5 flex items-center gap-3">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E6E8EC] bg-[#F8FAFC] dark:border-slate-700 dark:bg-slate-800">
                    {isSafeMediaUrl(logoUrl) ? (
                      <img
                        src={logoUrl}
                        alt="Pratinjau logo"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain p-1"
                      />
                    ) : (
                      <ImageIcon className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 space-y-2">
                    <input
                      type="text"
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="/api/media/file/... atau https://..."
                      className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handleUploadLogo(e)}
                      />
                      <button
                        type="button"
                        disabled={uploadingLogo}
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF5FF] px-3 py-1.5 text-[11px] font-medium text-[#1677FF] hover:bg-[#DCE8FA] disabled:opacity-60 dark:bg-blue-950/50 dark:text-blue-300"
                      >
                        <Upload className="h-3 w-3" />
                        <span>{uploadingLogo ? 'Mengunggah...' : 'Upload Logo'}</span>
                      </button>
                      {logoUrl && (
                        <button
                          type="button"
                          onClick={() => setLogoUrl('')}
                          className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          Hapus Logo
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium dark:border-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
