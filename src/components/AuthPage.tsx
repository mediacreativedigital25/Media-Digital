import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { apiFetch, isSafeMediaUrl } from '../lib/api.ts';
import type { PublicBusinessSettings, PublicUser } from '../types/domain.ts';

export type AuthPageTab = 'login' | 'register' | 'bootstrap';

interface AuthPageProps {
  initialTab: 'login' | 'register';
  isDark: boolean;
  onToggleTheme: () => void;
  onBackHome: () => void;
  onTabChange: (tab: 'login' | 'register') => void;
  onAuthenticated: (token: string, user: PublicUser) => void;
  notice?: string;
  businessSettings?: PublicBusinessSettings | null;
}

const INPUT_CLASS =
  'mt-1 w-full rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs text-[#1D2129] transition-colors focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

const PASSWORD_INPUT_CLASS =
  'w-full rounded-lg border border-[#E6E8EC] bg-white py-1.5 pr-9 pl-3 text-xs text-[#1D2129] transition-colors focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

const LABEL_CLASS = 'block text-[11px] font-medium text-slate-700 dark:text-slate-300';

const SUBMIT_BTN_CLASS =
  'inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#1677FF] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0958D9] disabled:opacity-60';

export function AuthPage({
  initialTab,
  isDark,
  onToggleTheme,
  onBackHome,
  onTabChange,
  onAuthenticated,
  notice,
  businessSettings,
}: AuthPageProps) {
  const brandName = businessSettings?.businessName || 'Media Creative Digital';
  const brandLogoUrl =
    businessSettings?.logoUrl && isSafeMediaUrl(businessSettings.logoUrl)
      ? businessSettings.logoUrl
      : '';
  const [tab, setTab] = useState<AuthPageTab>(initialTab);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register / Bootstrap fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    setError('');
    setShowPassword(false);
    apiFetch<{ needsSuperAdminSetup: boolean; envAdminConfigured: boolean }>(
      '/api/auth/bootstrap-status',
    )
      .then((res) => {
        setNeedsSetup(res.needsSuperAdminSetup);
        if (res.needsSuperAdminSetup) {
          setTab('bootstrap');
          setName('Media Creative Digital');
          setEmail('mediacreativedigital25@gmail.com');
        } else {
          setTab(initialTab);
        }
      })
      .catch(() => {
        setNeedsSetup(false);
        setTab(initialTab);
      });
  }, [initialTab]);

  function selectTab(nextTab: AuthPageTab) {
    setTab(nextTab);
    setError('');
    setShowPassword(false);
    if (nextTab === 'login' || nextTab === 'register') {
      onTabChange(nextTab);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke portal.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, password }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftar akun Client.');
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrap(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone: phone || '6281100000001', password }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktifkan Super Admin.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F7FA] text-[#1D2129] transition-colors dark:bg-[#0B1220] dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#E6E8EC] bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-[#0F172A]/95">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:px-6">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Kembali ke Beranda</span>
            <span className="sm:hidden">Beranda</span>
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="flex min-w-0 items-center gap-2"
          >
            {brandLogoUrl ? (
              <img
                src={brandLogoUrl}
                alt={brandName}
                referrerPolicy="no-referrer"
                className="h-7 w-7 shrink-0 rounded-lg border border-[#E6E8EC] bg-white object-contain p-0.5 dark:border-slate-700"
              />
            ) : (
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1677FF] text-[10px] font-bold text-white">
                {brandName.slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="truncate font-display text-xs font-bold tracking-tight sm:text-sm">
              {brandName}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center px-3 py-5 sm:px-6 sm:py-8 lg:py-10">
        <div className="grid w-full overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-sm lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
          {/* Left Brand Panel (compact banner on mobile/tablet, side column on desktop) */}
          <aside className="flex flex-col justify-between bg-gradient-to-br from-[#1677FF] via-[#0E5FD9] to-[#0B439E] p-5 text-white sm:p-6 lg:col-span-5 lg:p-7">
            <div>
              <div className="flex items-center gap-3 lg:block">
                <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 backdrop-blur-xs lg:h-9 lg:w-9">
                  <Lock className="h-4 w-4" />
                </div>
                <h1 className="font-display text-base font-bold leading-snug tracking-tight sm:text-lg lg:mt-4 lg:text-xl">
                  Portal {brandName}
                </h1>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-blue-100 sm:text-xs">
                Kelola pesanan, tagihan, validasi pembayaran, komisi partner, dan laporan operasional dalam satu dashboard.
              </p>

              <ul className="mt-4 hidden space-y-2 text-[11px] text-blue-50 sm:grid sm:grid-cols-3 sm:gap-3 sm:space-y-0 lg:mt-6 lg:block lg:space-y-2.5">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-200" />
                  <span>Akses sesuai peran: Super Admin, Admin, Partner &amp; Client.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-200" />
                  <span>Sesi login tetap aktif meski halaman di-refresh.</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-200" />
                  <span>Pantau Sales Order, Invoice &amp; bukti bayar real-time.</span>
                </li>
              </ul>
            </div>

            <div className="mt-5 hidden items-center gap-2 border-t border-white/15 pt-4 text-[11px] text-blue-100 lg:flex">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Koneksi terenkripsi &amp; autentikasi token aman.</span>
            </div>
          </aside>

          {/* Right Form Panel */}
          <section className="p-4 sm:p-6 lg:col-span-7 lg:p-7">
            <div className="border-b border-[#E6E8EC] pb-3 dark:border-slate-800">
              <h2 className="font-display text-base font-bold text-[#1D2129] sm:text-lg dark:text-white">
                {tab === 'bootstrap'
                  ? 'Aktivasi Akun Owner'
                  : tab === 'register'
                  ? 'Daftar Akun Client'
                  : 'Masuk ke Portal'}
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                {tab === 'bootstrap'
                  ? 'Siapkan kata sandi Super Admin untuk aktivasi pertama kali.'
                  : tab === 'register'
                  ? 'Buat akun baru untuk memantau pesanan dan riwayat tagihan Anda.'
                  : 'Masukkan email dan kata sandi akun Anda untuk melanjutkan.'}
              </p>
            </div>

            {notice && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                {notice}
              </div>
            )}

            <div className="mt-3.5 flex items-center gap-1 rounded-lg bg-[#F5F6F8] p-1 dark:bg-slate-800">
              {needsSetup && (
                <button
                  type="button"
                  onClick={() => selectTab('bootstrap')}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    tab === 'bootstrap'
                      ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-blue-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Aktivasi Owner
                </button>
              )}
              <button
                type="button"
                onClick={() => selectTab('login')}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  tab === 'login'
                    ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Masuk Portal
              </button>
              <button
                type="button"
                onClick={() => selectTab('register')}
                className={`flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  tab === 'register'
                    ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-blue-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Daftar Client
              </button>
            </div>

            {error && (
              <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </div>
            )}

            {tab === 'bootstrap' && needsSetup && (
              <form onSubmit={handleBootstrap} className="mt-4 space-y-3">
                <p className="rounded-lg border border-blue-200 bg-[#E6F4FF]/60 px-3 py-2 text-[11px] leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
                  Aktivasi perdana: tetapkan kata sandi akun <strong>Super Admin</strong>. Setelah selesai, formulir ini otomatis terkunci.
                </p>
                <div>
                  <label className={LABEL_CLASS}>Nama Lengkap / Holding</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS}>Email Super Admin</label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Nomor WhatsApp</label>
                    <input
                      type="tel"
                      value={phone}
                      placeholder="081234567890"
                      onChange={(e) => setPhone(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Buat Kata Sandi (minimal 6 karakter)</label>
                  <div className="relative mt-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi baru"
                      className={PASSWORD_INPUT_CLASS}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={loading} className={SUBMIT_BTN_CLASS}>
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{loading ? 'Mengaktifkan...' : 'Aktifkan Super Admin & Masuk'}</span>
                </button>
              </form>
            )}

            {tab === 'login' && (
              <form onSubmit={handleLogin} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="auth-login-email" className={LABEL_CLASS}>
                    Email Akun
                  </label>
                  <input
                    id="auth-login-email"
                    type="email"
                    required
                    autoComplete="email"
                    autoFocus
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="nama@perusahaan.id"
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label htmlFor="auth-login-password" className={LABEL_CLASS}>
                    Kata Sandi
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="auth-login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="••••••••"
                      className={PASSWORD_INPUT_CLASS}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="pt-0.5">
                  <button type="submit" disabled={loading} className={SUBMIT_BTN_CLASS}>
                    {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{loading ? 'Memverifikasi...' : 'Masuk ke Dashboard'}</span>
                  </button>
                </div>
                <p className="pt-1 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Belum punya akun client?{' '}
                  <button
                    type="button"
                    onClick={() => selectTab('register')}
                    className="font-semibold text-[#1677FF] hover:underline dark:text-[#60A5FA]"
                  >
                    Daftar di sini
                  </button>
                </p>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="mt-4 space-y-3">
                <div>
                  <label className={LABEL_CLASS}>Nama Lengkap / Perusahaan</label>
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Nama Anda"
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={LABEL_CLASS}>Email</label>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="client@email.com"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>WhatsApp Aktif</label>
                    <input
                      type="tel"
                      required
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="081234567890"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div>
                  <label className={LABEL_CLASS}>Kata Sandi (minimal 6 karakter)</label>
                  <div className="relative mt-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className={PASSWORD_INPUT_CLASS}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="pt-0.5">
                  <button type="submit" disabled={loading} className={SUBMIT_BTN_CLASS}>
                    {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{loading ? 'Mendaftarkan...' : 'Daftar & Lihat Pesanan'}</span>
                  </button>
                </div>
                <p className="pt-1 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Sudah memiliki akun?{' '}
                  <button
                    type="button"
                    onClick={() => selectTab('login')}
                    className="font-semibold text-[#1677FF] hover:underline dark:text-[#60A5FA]"
                  >
                    Masuk di sini
                  </button>
                </p>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
