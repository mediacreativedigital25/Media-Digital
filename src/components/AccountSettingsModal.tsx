import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { PublicUser } from '../types/domain.ts';
import { useAlert, useConfirm, useLoading } from './ConfirmDialog.tsx';

interface AccountSettingsModalProps {
  isOpen: boolean;
  user: PublicUser;
  authToken: string;
  onClose: () => void;
  onUpdated: (user: PublicUser) => void;
  onOpenInfrastructure?: () => void;
}

export function AccountSettingsModal({
  isOpen,
  user,
  authToken,
  onClose,
  onUpdated,
  onOpenInfrastructure,
}: AccountSettingsModalProps) {
  const confirm = useConfirm();
  const showAlert = useAlert();
  const loading = useLoading();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setName(user.name);
    setPhone(user.phone);
    setNewPassword('');
    setError('');
    setSuccess('');
  }, [isOpen, user]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const ok = await confirm({
      title: 'Konfirmasi Simpan Pengaturan Akun',
      message: 'Apakah Anda yakin ingin menyimpan perubahan pengaturan akun Anda?',
      confirmLabel: 'Ya, Simpan',
      cancelLabel: 'Tidak',
      variant: 'save',
    });
    if (!ok) return;

    setSaving(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/me', {
        method: 'PATCH',
        token: authToken,
        body: JSON.stringify({
          name,
          phone,
          newPassword: newPassword.trim() || undefined,
        }),
      });
      onUpdated(res.user);
      setNewPassword('');
      setSuccess('Pengaturan akun berhasil disimpan.');
      await showAlert({
        title: 'Berhasil Disimpan',
        message: 'Pengaturan akun berhasil disimpan.',
        variant: 'success',
      });
    } catch (err) {
      loading.stop();
      setError(err instanceof Error ? err.message : 'Gagal memperbarui pengaturan akun.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-setting-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#E6E8EC] bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-[#E6E8EC] pb-4 dark:border-slate-800">
          <div>
            <h2
              id="account-setting-title"
              className="font-display text-base font-semibold text-[#1D2129] dark:text-white"
            >
              Setting Akun
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            aria-label="Tutup pengaturan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
              {success}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Nama Tampilan
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Nomor WhatsApp
            </label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="font-mono-tabular mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Ganti Kata Sandi Baru (Opsional)
            </label>
            <input
              type="password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Kosongkan jika tidak ingin mengubah"
              className="mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-sm focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {onOpenInfrastructure &&
            (user.role === 'super_admin' || user.role === 'admin') ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenInfrastructure();
                }}
                className="text-xs font-medium text-[#1677FF] hover:underline"
              >
                Buka Pengaturan Infrastruktur
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E6E8EC] px-4 py-2 text-xs font-medium dark:border-slate-700"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#1677FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0958D9] disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
