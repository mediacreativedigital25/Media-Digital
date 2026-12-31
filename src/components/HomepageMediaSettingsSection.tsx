import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { FolderOpen, Image as ImageIcon, RotateCcw, Save, Upload, X } from 'lucide-react';
import { apiFetch, formatDateTime, isSafeMediaUrl } from '../lib/api.ts';
import type { HomepageMediaSettings, MediaAsset } from '../types/domain.ts';
import { useConfirm } from './ConfirmDialog.tsx';

type SlotKey = 'heroImageUrl' | 'queinviteImageUrl' | 'guestlyImageUrl' | 'webappImageUrl';

const DEFAULT_IMAGES: Record<SlotKey, string> = {
  heroImageUrl: '/src/assets/images/hero_digital_studio_1798303124426.jpg',
  queinviteImageUrl: '/src/assets/images/product_queinvite_mockup_1798303126318.jpg',
  guestlyImageUrl: '/src/assets/images/product_guestly_checkin_1798303125189.jpg',
  webappImageUrl: '/src/assets/images/product_webapp_system_1798303126154.jpg',
};

const SLOTS: Array<{
  key: SlotKey;
  title: string;
  sectionLabel: string;
  ratioLabel: string;
  description: string;
}> = [
  {
    key: 'heroImageUrl',
    title: 'Foto Utama Hero',
    sectionLabel: 'Bagian Atas Beranda (#beranda)',
    ratioLabel: 'Rasio disarankan 16:9',
    description: 'Banner visual utama yang tampil tepat di bawah headline Beranda.',
  },
  {
    key: 'queinviteImageUrl',
    title: 'Showcase Queinvite',
    sectionLabel: 'Lini Bisnis (#lini-bisnis)',
    ratioLabel: 'Rasio disarankan 16:10',
    description: 'Foto tampilan mockup produk undangan digital Queinvite.',
  },
  {
    key: 'guestlyImageUrl',
    title: 'Showcase Guestly',
    sectionLabel: 'Lini Bisnis (#lini-bisnis)',
    ratioLabel: 'Rasio disarankan 16:10',
    description: 'Foto sistem manajemen acara dan check-in QR Guestly.',
  },
  {
    key: 'webappImageUrl',
    title: 'Showcase Web & App',
    sectionLabel: 'Lini Bisnis (#lini-bisnis)',
    ratioLabel: 'Rasio disarankan 16:10',
    description: 'Foto showcase pengembangan website profesional dan aplikasi bisnis.',
  },
];

interface HomepageMediaSettingsSectionProps {
  authToken: string;
  homepageMedia: HomepageMediaSettings | null;
  mediaAssets: MediaAsset[];
  onUpdated: (next: HomepageMediaSettings) => void;
  onRefresh: () => Promise<void>;
}

export function HomepageMediaSettingsSection({
  authToken,
  homepageMedia,
  mediaAssets,
  onUpdated,
  onRefresh,
}: HomepageMediaSettingsSectionProps) {
  const confirm = useConfirm();
  const [draft, setDraft] = useState<Record<SlotKey, string>>({
    heroImageUrl: homepageMedia?.heroImageUrl || DEFAULT_IMAGES.heroImageUrl,
    queinviteImageUrl: homepageMedia?.queinviteImageUrl || DEFAULT_IMAGES.queinviteImageUrl,
    guestlyImageUrl: homepageMedia?.guestlyImageUrl || DEFAULT_IMAGES.guestlyImageUrl,
    webappImageUrl: homepageMedia?.webappImageUrl || DEFAULT_IMAGES.webappImageUrl,
  });
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<SlotKey | null>(null);
  const [pickerSlot, setPickerSlot] = useState<SlotKey | null>(null);
  const [failedPreview, setFailedPreview] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const fileInputRefs = useRef<Partial<Record<SlotKey, HTMLInputElement | null>>>({});

  useEffect(() => {
    if (!homepageMedia) return;
    setDraft({
      heroImageUrl: homepageMedia.heroImageUrl || DEFAULT_IMAGES.heroImageUrl,
      queinviteImageUrl: homepageMedia.queinviteImageUrl || DEFAULT_IMAGES.queinviteImageUrl,
      guestlyImageUrl: homepageMedia.guestlyImageUrl || DEFAULT_IMAGES.guestlyImageUrl,
      webappImageUrl: homepageMedia.webappImageUrl || DEFAULT_IMAGES.webappImageUrl,
    });
    setFailedPreview({});
  }, [homepageMedia]);

  const imageAssets = useMemo(
    () =>
      mediaAssets.filter(
        (asset) =>
          (asset.mimeType?.startsWith('image/') ||
            /\.(jpg|jpeg|png|webp|avif|gif)$/i.test(asset.url)) &&
          isSafeMediaUrl(asset.url),
      ),
    [mediaAssets],
  );

  const hasUnsavedChanges = useMemo(() => {
    const base = homepageMedia ?? DEFAULT_IMAGES;
    return SLOTS.some((slot) => draft[slot.key].trim() !== (base[slot.key] || '').trim());
  }, [draft, homepageMedia]);

  async function handleUploadFile(slot: SlotKey, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'File yang diunggah harus berupa gambar (JPG, PNG, WebP).' });
      return;
    }

    setFeedback(null);
    setUploadingSlot(slot);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'homepage');

      const res = await fetch('/api/media/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
        body: formData,
      });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Gagal mengunggah foto.');
      }
      setDraft((prev) => ({ ...prev, [slot]: data.url! }));
      setFailedPreview((prev) => ({ ...prev, [slot]: false }));
      setFeedback({
        type: 'success',
        text: 'Foto berhasil diunggah. Klik "Simpan Foto Beranda" untuk menerapkannya ke halaman utama.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunggah foto.',
      });
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleSave() {
    setFeedback(null);
    for (const slot of SLOTS) {
      const url = draft[slot.key].trim();
      if (url && !isSafeMediaUrl(url)) {
        setFeedback({
          type: 'error',
          text: `URL pada "${slot.title}" tidak valid. Gunakan unggahan media, path /src/assets/..., atau https://.`,
        });
        return;
      }
    }

    const ok = await confirm({
      title: 'Simpan Pengaturan Foto Beranda',
      message: 'Foto pada halaman Beranda akan langsung diperbarui untuk seluruh pengunjung.',
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Batal',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await apiFetch<{ homepageMedia: HomepageMediaSettings }>(
        '/api/settings/homepage-media',
        {
          method: 'PATCH',
          token: authToken,
          body: JSON.stringify(draft),
        },
      );
      onUpdated(res.homepageMedia);
      setFeedback({
        type: 'success',
        text: 'Pengaturan Foto Beranda berhasil disimpan dan sudah aktif di halaman utama.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan foto beranda.',
      });
    } finally {
      setSaving(false);
    }
  }

  function handleResetSlot(slot: SlotKey) {
    setDraft((prev) => ({ ...prev, [slot]: DEFAULT_IMAGES[slot] }));
    setFailedPreview((prev) => ({ ...prev, [slot]: false }));
  }

  function handleResetAll() {
    setDraft({ ...DEFAULT_IMAGES });
    setFailedPreview({});
    setFeedback({
      type: 'success',
      text: 'Semua slot dikembalikan ke foto bawaan. Klik "Simpan Foto Beranda" untuk menerapkan.',
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#E6E8EC] bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-lg font-bold text-[#1D2129] dark:text-white">
            Pengaturan Foto Beranda
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Atur foto Hero utama dan gambar showcase tiap lini bisnis di halaman Beranda publik.
            {homepageMedia?.updatedAt && (
              <>
                {' '}
                Terakhir diperbarui {formatDateTime(homepageMedia.updatedAt)}
                {homepageMedia.updatedBy ? ` oleh ${homepageMedia.updatedBy}` : ''}.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Semua</span>
          </button>
          <button
            type="button"
            disabled={saving || uploadingSlot !== null}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Foto Beranda'}</span>
          </button>
        </div>
      </div>

      {hasUnsavedChanges && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          Ada perubahan foto yang belum disimpan. Klik <strong>Simpan Foto Beranda</strong> agar perubahan tampil di halaman utama.
        </div>
      )}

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

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {SLOTS.map((slot) => {
          const currentUrl = draft[slot.key].trim() || DEFAULT_IMAGES[slot.key];
          const isUploading = uploadingSlot === slot.key;
          return (
            <section
              key={slot.key}
              className="flex flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                    {slot.title}
                  </h2>
                  <span className="text-[11px] font-medium text-[#1677FF] dark:text-[#60A5FA]">
                    {slot.ratioLabel}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {slot.sectionLabel} · {slot.description}
                </p>
              </div>

              <div className="flex flex-1 flex-col gap-4 p-5">
                <div className="overflow-hidden rounded-xl border border-[#E6E8EC] bg-[#F4F7FC] dark:border-slate-700/80 dark:bg-slate-800">
                  {isSafeMediaUrl(currentUrl) && !failedPreview[slot.key] ? (
                    <img
                      src={currentUrl}
                      alt={slot.title}
                      referrerPolicy="no-referrer"
                      onError={() => setFailedPreview((prev) => ({ ...prev, [slot.key]: true }))}
                      className="aspect-[16/10] w-full object-cover"
                    />
                  ) : (
                    <div className="flex aspect-[16/10] w-full flex-col items-center justify-center p-6 text-center text-slate-400">
                      <ImageIcon className="h-8 w-8" />
                      <p className="mt-2 text-xs">Pratinjau gambar tidak dapat dimuat.</p>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`input-${slot.key}`}
                    className="mb-1.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                  >
                    URL / Path Foto
                  </label>
                  <input
                    id={`input-${slot.key}`}
                    type="text"
                    value={draft[slot.key]}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraft((prev) => ({ ...prev, [slot.key]: val }));
                      setFailedPreview((prev) => ({ ...prev, [slot.key]: false }));
                    }}
                    placeholder="/src/assets/images/... atau https://..."
                    className="w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-2">
                  <input
                    ref={(el) => {
                      fileInputRefs.current[slot.key] = el;
                    }}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleUploadFile(slot.key, e)}
                  />
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRefs.current[slot.key]?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF5FF] px-3 py-2 text-xs font-medium text-[#1677FF] transition-colors hover:bg-[#DCE8FA] disabled:opacity-60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-900/60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{isUploading ? 'Mengunggah...' : 'Upload Foto'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPickerSlot(slot.key)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Pustaka Media</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleResetSlot(slot.key)}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-[#F5F6F8] hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Default</span>
                  </button>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Media Picker Modal */}
      {pickerSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="media-picker-title"
        >
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-5 py-4 dark:border-slate-800">
              <div>
                <h2
                  id="media-picker-title"
                  className="font-display text-sm font-semibold text-[#1D2129] dark:text-white"
                >
                  Pilih dari Pustaka Media
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Klik salah satu foto untuk dipasang pada{' '}
                  {SLOTS.find((s) => s.key === pickerSlot)?.title}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerSlot(null)}
                aria-label="Tutup pustaka media"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {imageAssets.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Belum ada file gambar di Pustaka Media. Silakan unggah foto baru langsung dari kartu.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
                  {imageAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, [pickerSlot]: asset.url }));
                        setFailedPreview((prev) => ({ ...prev, [pickerSlot]: false }));
                        setPickerSlot(null);
                      }}
                      className="group overflow-hidden rounded-lg border border-[#E6E8EC] bg-white text-left transition-colors hover:border-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:hover:border-[#60A5FA]"
                    >
                      <div className="aspect-[16/10] w-full overflow-hidden bg-[#F4F7FC] dark:bg-slate-900">
                        <img
                          src={asset.url}
                          alt={asset.fileName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                        />
                      </div>
                      <div className="truncate px-2.5 py-2 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        {asset.fileName}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
