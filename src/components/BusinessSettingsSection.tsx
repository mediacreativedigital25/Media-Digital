import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Building2,
  CheckCircle2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MapPin,
  MessageSquare,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, isSafeMediaUrl } from '../lib/api.ts';
import type {
  BusinessSettings,
  MediaAsset,
  PublicUser,
} from '../types/domain.ts';
import { useConfirm } from './ConfirmDialog.tsx';

type SettingsTab = 'identity' | 'contact' | 'invoice' | 'whatsapp';

interface BusinessSettingsSectionProps {
  authToken: string;
  currentUser: PublicUser;
  mediaAssets: MediaAsset[];
  onUpdated: (next: BusinessSettings) => void;
  onRefresh: () => Promise<void>;
}

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs text-[#1D2129] transition-colors focus:border-[#1677FF] focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50';

const TEXTAREA_CLASS =
  'mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs leading-relaxed text-[#1D2129] transition-colors focus:border-[#1677FF] focus:outline-none disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50';

const LABEL_CLASS = 'block text-[11px] font-medium text-slate-600 dark:text-slate-300';

const EMPTY_FORM: BusinessSettings = {
  businessName: '',
  tagline: '',
  logoUrl: '',
  address: '',
  whatsapp: '',
  email: '',
  website: '',
  operatingHours: '',
  taxId: '',
  invoiceFooterNote: '',
  paymentNote: '',
  waNotifyOnInvoice: true,
  waNotifyOnPaymentApproved: true,
  waNotifyOnWpPublish: true,
  waInvoiceTemplate: '',
  waPaymentApprovedTemplate: '',
};

const INVOICE_VARS = [
  '{customerName}',
  '{businessName}',
  '{invoiceNumber}',
  '{invoiceDate}',
  '{dueDate}',
  '{productName}',
  '{totalAmount}',
  '{paymentMethods}',
  '{payUrl}',
  '{businessWhatsapp}',
];

const PAYMENT_VARS = [
  '{customerName}',
  '{businessName}',
  '{invoiceNumber}',
  '{paymentDate}',
  '{amountPaid}',
  '{remainingAmount}',
  '{paymentStatus}',
  '{payUrl}',
  '{businessWhatsapp}',
];

export function BusinessSettingsSection({
  authToken,
  currentUser,
  mediaAssets,
  onUpdated,
  onRefresh,
}: BusinessSettingsSectionProps) {
  const confirm = useConfirm();
  const isSuperAdmin = currentUser.role === 'super_admin';

  const [tab, setTab] = useState<SettingsTab>('identity');
  const [form, setForm] = useState<BusinessSettings>(EMPTY_FORM);
  const [savedSnapshot, setSavedSnapshot] = useState<BusinessSettings | null>(null);
  const [fonnteConfigured, setFonnteConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Test WhatsApp state
  const [testPhone, setTestPhone] = useState(currentUser.phone || '');
  const [testMessage, setTestMessage] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch<{ businessSettings: BusinessSettings; fonnteConfigured: boolean }>(
      '/api/settings/business',
      { token: authToken },
    )
      .then((res) => {
        if (cancelled) return;
        setForm({ ...EMPTY_FORM, ...res.businessSettings });
        setSavedSnapshot({ ...EMPTY_FORM, ...res.businessSettings });
        setFonnteConfigured(Boolean(res.fonnteConfigured));
        setLogoPreviewFailed(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Gagal memuat pengaturan bisnis.',
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  const imageAssets = useMemo(
    () =>
      mediaAssets.filter(
        (asset) =>
          (asset.mimeType?.startsWith('image/') ||
            /\.(jpg|jpeg|png|webp|avif|gif|svg)$/i.test(asset.url)) &&
          isSafeMediaUrl(asset.url),
      ),
    [mediaAssets],
  );

  const hasChanges = useMemo(() => {
    if (!savedSnapshot) return false;
    const keys: Array<keyof BusinessSettings> = [
      'businessName',
      'tagline',
      'logoUrl',
      'address',
      'whatsapp',
      'email',
      'website',
      'operatingHours',
      'taxId',
      'invoiceFooterNote',
      'paymentNote',
      'waNotifyOnInvoice',
      'waNotifyOnPaymentApproved',
      'waNotifyOnWpPublish',
      'waInvoiceTemplate',
      'waPaymentApprovedTemplate',
    ];
    return keys.some((k) => (form[k] ?? '') !== (savedSnapshot[k] ?? ''));
  }, [form, savedSnapshot]);

  function updateField<K extends keyof BusinessSettings>(key: K, value: BusinessSettings[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function appendVar(field: 'waInvoiceTemplate' | 'waPaymentApprovedTemplate', token: string) {
    if (!isSuperAdmin) return;
    setForm((prev) => {
      const current = prev[field] || '';
      const sep = current && !current.endsWith(' ') && !current.endsWith('\n') ? ' ' : '';
      return { ...prev, [field]: `${current}${sep}${token}` };
    });
  }

  async function handleLogoUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !isSuperAdmin) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'File logo harus berupa gambar (PNG, JPG, WebP).' });
      return;
    }

    setFeedback(null);
    setUploadingLogo(true);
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
        throw new Error(data.error || 'Gagal mengunggah logo.');
      }
      updateField('logoUrl', data.url);
      setLogoPreviewFailed(false);
      setFeedback({
        type: 'success',
        text: 'Logo berhasil diunggah. Klik "Simpan Pengaturan" untuk menerapkan perubahan.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunggah logo.',
      });
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleSave() {
    if (!isSuperAdmin) return;
    setFeedback(null);

    if (!form.businessName.trim()) {
      setFeedback({ type: 'error', text: 'Nama bisnis wajib diisi.' });
      setTab('identity');
      return;
    }
    const cleanLogo = (form.logoUrl || '').trim();
    if (cleanLogo && !isSafeMediaUrl(cleanLogo)) {
      setFeedback({
        type: 'error',
        text: 'URL logo tidak valid. Gunakan unggahan media atau tautan https:// yang valid.',
      });
      setTab('identity');
      return;
    }

    const ok = await confirm({
      title: 'Simpan Settingan Bisnis',
      message:
        'Perubahan profil bisnis, logo, kontak, dan template pesan WhatsApp akan langsung digunakan di seluruh sistem.',
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Batal',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await apiFetch<{
        businessSettings: BusinessSettings;
        fonnteConfigured: boolean;
      }>('/api/settings/business', {
        method: 'PUT',
        token: authToken,
        body: JSON.stringify({ ...form, logoUrl: cleanLogo }),
      });
      setForm({ ...EMPTY_FORM, ...res.businessSettings });
      setSavedSnapshot({ ...EMPTY_FORM, ...res.businessSettings });
      setFonnteConfigured(Boolean(res.fonnteConfigured));
      onUpdated(res.businessSettings);
      setFeedback({
        type: 'success',
        text: 'Settingan Bisnis & Pesan WhatsApp (Fonnte) berhasil disimpan.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan bisnis.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestWhatsapp() {
    setTestFeedback(null);
    const cleanPhone = testPhone.trim();
    if (!cleanPhone) {
      setTestFeedback({
        type: 'error',
        text: 'Masukkan nomor WhatsApp tujuan pengujian (contoh: 085158636606).',
      });
      return;
    }

    setSendingTest(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        deliveryMode: 'fonnte_live' | 'simulasi';
        status: 'sent' | 'failed' | 'simulated';
        providerResponse: string;
      }>('/api/settings/business/test-whatsapp', {
        method: 'POST',
        token: authToken,
        body: JSON.stringify({
          phone: cleanPhone,
          message: testMessage.trim() || undefined,
        }),
      });
      if (res.deliveryMode === 'simulasi') {
        setTestFeedback({
          type: 'success',
          text: 'Mode simulasi: pesan uji tercatat di log WhatsApp (server belum mengaktifkan token Fonnte).',
        });
      } else if (res.ok) {
        setTestFeedback({
          type: 'success',
          text: 'Pesan uji coba berhasil dikirim via Fonnte ke ' + cleanPhone + '.',
        });
      } else {
        setTestFeedback({
          type: 'error',
          text: `Pengiriman gagal: ${res.providerResponse || 'Periksa nomor tujuan dan perangkat Fonnte.'}`,
        });
      }
      await onRefresh();
    } catch (err) {
      setTestFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pesan uji coba.',
      });
    } finally {
      setSendingTest(false);
    }
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Building2 }> = [
    { id: 'identity', label: 'Identitas & Logo', icon: Building2 },
    { id: 'contact', label: 'Kontak & Alamat', icon: MapPin },
    { id: 'invoice', label: 'Invoice & Legalitas', icon: FileText },
    { id: 'whatsapp', label: 'Pesan WhatsApp (Fonnte)', icon: MessageSquare },
  ];

  if (loading) {
    return (
      <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-[#E6E8EC] bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-[#1677FF]" />
          <span>Memuat pengaturan bisnis...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6E8EC] bg-white p-4 sm:flex-row sm:items-center sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="font-display text-base font-bold text-[#1D2129] sm:text-lg dark:text-white">
            Settingan Bisnis &amp; Pesan WhatsApp
          </h1>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Kelola identitas usaha, logo, alamat, kontak, catatan invoice, serta template notifikasi Fonnte.
            {savedSnapshot?.updatedAt && (
              <>
                {' '}
                Diperbarui {formatDateTime(savedSnapshot.updatedAt)}
                {savedSnapshot.updatedBy ? ` oleh ${savedSnapshot.updatedBy}` : ''}.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSuperAdmin ? (
            <button
              type="button"
              disabled={saving || uploadingLogo}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Hanya Super Admin yang dapat menyimpan</span>
            </span>
          )}
        </div>
      </div>

      {hasChanges && isSuperAdmin && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          Ada perubahan yang belum disimpan. Klik <strong>Simpan Pengaturan</strong> untuk menerapkan ke seluruh halaman.
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-xs ${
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

      {/* Compact Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E6E8EC] bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                  : 'text-slate-600 hover:bg-[#F5F6F8] hover:text-[#1D2129] dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === 'identity' && (
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-7">
              <div>
                <label htmlFor="biz-name" className={LABEL_CLASS}>
                  Nama Bisnis / Perusahaan
                </label>
                <input
                  id="biz-name"
                  type="text"
                  disabled={!isSuperAdmin}
                  value={form.businessName}
                  onChange={(e) => updateField('businessName', e.target.value)}
                  placeholder="Media Creative Digital"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="biz-tagline" className={LABEL_CLASS}>
                  Tagline / Slogan Bisnis
                </label>
                <input
                  id="biz-tagline"
                  type="text"
                  disabled={!isSuperAdmin}
                  value={form.tagline}
                  onChange={(e) => updateField('tagline', e.target.value)}
                  placeholder="Digital Solutions & Creative Technology"
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="biz-logo-url" className={LABEL_CLASS}>
                  URL Logo (otomatis terisi saat upload)
                </label>
                <input
                  id="biz-logo-url"
                  type="text"
                  disabled={!isSuperAdmin}
                  value={form.logoUrl || ''}
                  onChange={(e) => {
                    updateField('logoUrl', e.target.value);
                    setLogoPreviewFailed(false);
                  }}
                  placeholder="https://... atau hasil unggahan media"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="flex flex-col gap-3 lg:col-span-5">
              <span className={LABEL_CLASS}>Pratinjau Logo</span>
              <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-[#E6E8EC] bg-[#FAFAFB] p-4 dark:border-slate-700 dark:bg-slate-800/50">
                {form.logoUrl && isSafeMediaUrl(form.logoUrl) && !logoPreviewFailed ? (
                  <img
                    src={form.logoUrl}
                    alt={form.businessName || 'Logo Bisnis'}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoPreviewFailed(true)}
                    className="max-h-28 max-w-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-slate-400">
                    <ImageIcon className="h-7 w-7" />
                    <span className="text-[11px]">Belum ada logo terpasang</span>
                  </div>
                )}
              </div>

              {isSuperAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e)}
                  />
                  <button
                    type="button"
                    disabled={uploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF5FF] px-3 py-1.5 text-xs font-medium text-[#1677FF] transition-colors hover:bg-[#DCE8FA] disabled:opacity-60 dark:bg-blue-950/50 dark:text-blue-300"
                  >
                    {uploadingLogo ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{uploadingLogo ? 'Mengunggah...' : 'Upload Logo'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Pilih Media</span>
                  </button>
                  {form.logoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        updateField('logoUrl', '');
                        setLogoPreviewFailed(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#FF4D4F] hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              )}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Disarankan format PNG transparan atau WebP. Logo akan tampil di Beranda, halaman Login, Cek Tagihan, dan sidebar Portal.
              </p>
            </div>
          </div>
        </section>
      )}

      {tab === 'contact' && (
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="biz-whatsapp" className={LABEL_CLASS}>
                Nomor WhatsApp Resmi
              </label>
              <input
                id="biz-whatsapp"
                type="text"
                disabled={!isSuperAdmin}
                value={form.whatsapp}
                onChange={(e) => updateField('whatsapp', e.target.value)}
                placeholder="085158636606"
                className={`${INPUT_CLASS} font-mono-tabular`}
              />
            </div>

            <div>
              <label htmlFor="biz-email" className={LABEL_CLASS}>
                Email Bisnis
              </label>
              <input
                id="biz-email"
                type="email"
                disabled={!isSuperAdmin}
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                placeholder="admin@bisnis.id"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="biz-website" className={LABEL_CLASS}>
                Website
              </label>
              <input
                id="biz-website"
                type="text"
                disabled={!isSuperAdmin}
                value={form.website}
                onChange={(e) => updateField('website', e.target.value)}
                placeholder="https://mediacreativedigital.id"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="biz-hours" className={LABEL_CLASS}>
                Jam Operasional
              </label>
              <input
                id="biz-hours"
                type="text"
                disabled={!isSuperAdmin}
                value={form.operatingHours}
                onChange={(e) => updateField('operatingHours', e.target.value)}
                placeholder="Senin - Sabtu, 09.00 - 17.00 WIB"
                className={INPUT_CLASS}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="biz-address" className={LABEL_CLASS}>
                Alamat Lengkap Bisnis
              </label>
              <textarea
                id="biz-address"
                rows={3}
                disabled={!isSuperAdmin}
                value={form.address}
                onChange={(e) => updateField('address', e.target.value)}
                placeholder="Jl. Contoh No. 123, Kota, Provinsi, Kode Pos"
                className={TEXTAREA_CLASS}
              />
            </div>
          </div>
        </section>
      )}

      {tab === 'invoice' && (
        <section className="rounded-xl border border-[#E6E8EC] bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-3.5">
            <div className="max-w-md">
              <label htmlFor="biz-tax-id" className={LABEL_CLASS}>
                NPWP / Nomor Legalitas (Opsional)
              </label>
              <input
                id="biz-tax-id"
                type="text"
                disabled={!isSuperAdmin}
                value={form.taxId || ''}
                onChange={(e) => updateField('taxId', e.target.value)}
                placeholder="00.000.000.0-000.000"
                className={`${INPUT_CLASS} font-mono-tabular`}
              />
            </div>

            <div>
              <label htmlFor="biz-payment-note" className={LABEL_CLASS}>
                Catatan Pembayaran (ditampilkan di Invoice / Tagihan)
              </label>
              <textarea
                id="biz-payment-note"
                rows={3}
                disabled={!isSuperAdmin}
                value={form.paymentNote}
                onChange={(e) => updateField('paymentNote', e.target.value)}
                placeholder="Mohon lakukan transfer sesuai nominal tagihan dan unggah bukti bayar di halaman Cek Tagihan."
                className={TEXTAREA_CLASS}
              />
            </div>

            <div>
              <label htmlFor="biz-invoice-footer" className={LABEL_CLASS}>
                Catatan Footer Invoice
              </label>
              <textarea
                id="biz-invoice-footer"
                rows={3}
                disabled={!isSuperAdmin}
                value={form.invoiceFooterNote}
                onChange={(e) => updateField('invoiceFooterNote', e.target.value)}
                placeholder="Terima kasih telah mempercayakan layanan digital Anda kepada kami."
                className={TEXTAREA_CLASS}
              />
            </div>
          </div>
        </section>
      )}

      {tab === 'whatsapp' && (
        <div className="space-y-4">
          {/* Fonnte Status & Toggles */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                  Pengiriman Otomatis WhatsApp (Fonnte)
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Pilih kapan pesan WhatsApp otomatis dikirim kepada pelanggan.
                </p>
              </div>
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                  fonnteConfigured
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  {fonnteConfigured ? 'Fonnte Server Aktif' : 'Mode Simulasi (Token belum diatur)'}
                </span>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E6E8EC] p-3 text-xs transition-colors hover:bg-[#FAFAFB] dark:border-slate-800 dark:hover:bg-slate-800/50">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={form.waNotifyOnInvoice}
                  onChange={(e) => updateField('waNotifyOnInvoice', e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
                <span>
                  <span className="block font-semibold text-[#1D2129] dark:text-white">
                    Invoice Baru
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Kirim rincian tagihan saat invoice diterbitkan.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E6E8EC] p-3 text-xs transition-colors hover:bg-[#FAFAFB] dark:border-slate-800 dark:hover:bg-slate-800/50">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={form.waNotifyOnPaymentApproved}
                  onChange={(e) => updateField('waNotifyOnPaymentApproved', e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
                <span>
                  <span className="block font-semibold text-[#1D2129] dark:text-white">
                    Pembayaran Disetujui
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Kirim konfirmasi saat bukti bayar di-approve admin.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E6E8EC] p-3 text-xs transition-colors hover:bg-[#FAFAFB] dark:border-slate-800 dark:hover:bg-slate-800/50">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={form.waNotifyOnWpPublish}
                  onChange={(e) => updateField('waNotifyOnWpPublish', e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-[#1677FF] focus:ring-[#1677FF]"
                />
                <span>
                  <span className="block font-semibold text-[#1D2129] dark:text-white">
                    Webhook WordPress
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Kirim tagihan otomatis saat postingan terbit.
                  </span>
                </span>
              </label>
            </div>
          </section>

          {/* Message Templates */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Template Pesan WhatsApp
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Klik variabel di bawah kotak teks untuk menyisipkan data otomatis. Kosongkan template jika ingin memakai format bawaan sistem.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="wa-tpl-invoice" className={LABEL_CLASS}>
                  Template Pesan Invoice Baru
                </label>
                <textarea
                  id="wa-tpl-invoice"
                  rows={8}
                  disabled={!isSuperAdmin}
                  value={form.waInvoiceTemplate}
                  onChange={(e) => updateField('waInvoiceTemplate', e.target.value)}
                  placeholder="Halo {customerName}, tagihan {invoiceNumber} sebesar {totalAmount} telah diterbitkan..."
                  className={`${TEXTAREA_CLASS} font-mono text-[11px]`}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {INVOICE_VARS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={!isSuperAdmin}
                      onClick={() => appendVar('waInvoiceTemplate', v)}
                      className="rounded border border-[#E6E8EC] bg-[#FAFAFB] px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:border-[#1677FF] hover:text-[#1677FF] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="wa-tpl-payment" className={LABEL_CLASS}>
                  Template Pesan Pembayaran Disetujui
                </label>
                <textarea
                  id="wa-tpl-payment"
                  rows={8}
                  disabled={!isSuperAdmin}
                  value={form.waPaymentApprovedTemplate}
                  onChange={(e) => updateField('waPaymentApprovedTemplate', e.target.value)}
                  placeholder="Terima kasih {customerName}, pembayaran untuk {invoiceNumber} sebesar {amountPaid} telah kami terima..."
                  className={`${TEXTAREA_CLASS} font-mono text-[11px]`}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PAYMENT_VARS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={!isSuperAdmin}
                      onClick={() => appendVar('waPaymentApprovedTemplate', v)}
                      className="rounded border border-[#E6E8EC] bg-[#FAFAFB] px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:border-[#1677FF] hover:text-[#1677FF] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Test Send WhatsApp */}
          <section className="rounded-xl border border-[#E6E8EC] bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
              Tes Kirim Pesan WhatsApp (Fonnte)
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Uji koneksi pengiriman pesan WhatsApp ke nomor tujuan Anda. Riwayat pengiriman dapat dilihat di menu <strong>Pesan WhatsApp (Fonnte)</strong>.
            </p>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-4">
                <label htmlFor="wa-test-phone" className={LABEL_CLASS}>
                  Nomor Tujuan
                </label>
                <input
                  id="wa-test-phone"
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="085158636606"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div className="sm:col-span-6">
                <label htmlFor="wa-test-msg" className={LABEL_CLASS}>
                  Isi Pesan (Opsional)
                </label>
                <input
                  id="wa-test-msg"
                  type="text"
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  placeholder={`Halo! Tes pesan Fonnte dari ${form.businessName || 'sistem'}.`}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={() => void handleTestWhatsapp()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#15803D] disabled:opacity-60"
                >
                  {sendingTest ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  <span>{sendingTest ? 'Mengirim...' : 'Tes Kirim'}</span>
                </button>
              </div>
            </div>

            {testFeedback && (
              <div
                className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                  testFeedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
                }`}
              >
                {testFeedback.text}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Logo Media Picker Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logo-picker-title"
        >
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-[#E6E8EC] px-4 py-3 dark:border-slate-800">
              <div>
                <h2
                  id="logo-picker-title"
                  className="font-display text-sm font-semibold text-[#1D2129] dark:text-white"
                >
                  Pilih Logo dari Pustaka Media
                </h2>
                <p className="text-[11px] text-slate-500">
                  Klik salah satu gambar untuk digunakan sebagai logo bisnis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="Tutup pustaka media"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-[#F5F6F8] dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {imageAssets.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Belum ada file gambar di Pustaka Media. Silakan unggah logo langsung.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {imageAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => {
                        updateField('logoUrl', asset.url);
                        setLogoPreviewFailed(false);
                        setPickerOpen(false);
                      }}
                      className="group overflow-hidden rounded-lg border border-[#E6E8EC] bg-white text-left transition-colors hover:border-[#1677FF] dark:border-slate-700 dark:bg-slate-800"
                    >
                      <div className="flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-[#F4F7FC] p-2 dark:bg-slate-900">
                        <img
                          src={asset.url}
                          alt={asset.fileName}
                          referrerPolicy="no-referrer"
                          className="max-h-full max-w-full object-contain transition-transform duration-150 group-hover:scale-105"
                        />
                      </div>
                      <div className="truncate px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200">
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
