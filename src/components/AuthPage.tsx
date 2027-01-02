import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  Moon,
  Sun,
} from 'lucide-react';
import { ApiError, apiFetch, isSafeMediaUrl } from '../lib/api.ts';
import type { PublicBusinessSettings, PublicUser } from '../types/domain.ts';
import {
  AUTH_LABEL_CLASS,
  AUTH_SUBMIT_BTN_CLASS,
  AuthForgotPasswordPanel,
  AuthLockoutNotice,
  AuthPasswordField,
  AuthRememberMeAndForgotRow,
  FieldErrorText,
  focusFirstInvalidField,
  getAuthInputClass,
  normalizeEmail,
  normalizePhoneInput,
  validateLoginFields,
  validateRegisterFields,
  type AuthFieldErrors,
  type AuthTab,
} from './AuthFormShared.tsx';

export type AuthPageTab = AuthTab;

interface AuthPageProps {
  initialTab: 'login' | 'register';
  isDark: boolean;
  onToggleTheme: () => void;
  onBackHome: () => void;
  onTabChange: (tab: 'login' | 'register') => void;
  onAuthenticated: (token: string, user: PublicUser, rememberMe?: boolean) => void;
  notice?: string;
  businessSettings?: PublicBusinessSettings | null;
}

const ID_PREFIX = 'auth-page';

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
  const [successMessage, setSuccessMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Register / Bootstrap fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  useEffect(() => {
    setError('');
    setFieldErrors({});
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

  function clearFieldError(key: keyof AuthFieldErrors) {
    if (!fieldErrors[key]) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function selectTab(nextTab: AuthPageTab) {
    setTab(nextTab);
    setError('');
    setSuccessMessage('');
    setFieldErrors({});
    setConfirmPassword('');
    if (nextTab === 'login' || nextTab === 'register') {
      onTabChange(nextTab);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (lockoutSeconds > 0) return;
    setError('');
    setSuccessMessage('');
    const cleanedEmail = normalizeEmail(loginEmail);
    const errors = validateLoginFields(cleanedEmail, loginPassword);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(errors, `${ID_PREFIX}-login`, ['email', 'password']);
      return;
    }

    setLoginEmail(cleanedEmail);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: cleanedEmail, password: loginPassword, rememberMe }),
      });
      onAuthenticated(res.token, res.user, rememberMe);
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        setLockoutSeconds(err.retryAfterSeconds);
      }
      setError(err instanceof Error ? err.message : 'Gagal masuk ke portal.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError('');
    const cleanedEmail = normalizeEmail(email);
    const cleanedPhone = phone.trim();
    const errors = validateRegisterFields({
      name,
      email: cleanedEmail,
      phone: cleanedPhone,
      password,
      confirmPassword,
      phoneRequired: true,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(errors, `${ID_PREFIX}-register`, [
        'name',
        'email',
        'phone',
        'password',
        'confirmPassword',
      ]);
      return;
    }

    setEmail(cleanedEmail);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: cleanedEmail,
          phone: cleanedPhone,
          password,
        }),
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
    const cleanedEmail = normalizeEmail(email);
    const cleanedPhone = phone.trim();
    const errors = validateRegisterFields({
      name,
      email: cleanedEmail,
      phone: cleanedPhone,
      password,
      confirmPassword,
      phoneRequired: false,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(errors, `${ID_PREFIX}-bootstrap`, [
        'name',
        'email',
        'phone',
        'password',
        'confirmPassword',
      ]);
      return;
    }

    setEmail(cleanedEmail);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: cleanedEmail,
          phone: cleanedPhone || '6281100000001',
          password,
        }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktifkan Super Admin.');
    } finally {
      setLoading(false);
    }
  }

  const confirmMatchHint: 'match' | 'mismatch' | null =
    confirmPassword && password && confirmPassword === password ? 'match' : null;

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F7FA] text-[#1D2129] transition-colors dark:bg-[#0B1220] dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#E6E8EC] bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-[#0F172A]/95">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:px-6">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Kembali ke Beranda</span>
            <span className="sm:hidden">Beranda</span>
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="flex min-w-0 items-center gap-2 focus-visible:outline-2 focus-visible:outline-[#1677FF]"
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
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E6E8EC] bg-white text-slate-600 transition-colors hover:border-[#1677FF] hover:text-[#1677FF] focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-[#60A5FA] dark:hover:text-[#60A5FA]"
          >
            {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-md flex-1 items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          {/* Form Panel */}
          <section className="border-double p-5 sm:p-7">
            <div className="border-b border-[#E6E8EC] pb-3.5 dark:border-slate-800">
              <h1 className="font-display text-center text-[20px] font-bold text-[#1D2129] dark:text-white">
                {tab === 'bootstrap'
                  ? 'Aktivasi Akun Owner'
                  : tab === 'register'
                  ? 'Daftar Akun Client'
                  : tab === 'forgot'
                  ? 'Lupa Kata Sandi'
                  : 'Login'}
              </h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {tab === 'bootstrap'
                  ? 'Siapkan kata sandi Super Admin untuk aktivasi pertama kali.'
                  : tab === 'register'
                  ? 'Buat akun baru untuk memantau pesanan dan riwayat tagihan Anda.'
                  : tab === 'forgot'
                  ? 'Pulihkan akses akun Anda menggunakan kode verifikasi WhatsApp.'
                  : 'Masukkan email dan kata sandi akun Anda untuk melanjutkan.'}
              </p>
            </div>

            {notice && (
              <div
                role="status"
                aria-live="polite"
                className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {notice}
              </div>
            )}

            {successMessage && tab === 'login' && (
              <div
                role="status"
                aria-live="polite"
                className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                {successMessage}
              </div>
            )}

            {error && tab !== 'forgot' && (
              <div
                role="alert"
                aria-live="polite"
                className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {tab === 'login' && <AuthLockoutNotice secondsLeft={lockoutSeconds} />}

            {tab === 'forgot' && (
              <AuthForgotPasswordPanel
                idPrefix={ID_PREFIX}
                initialEmail={loginEmail}
                onBackToLogin={(prefillEmail, okMsg) => {
                  if (prefillEmail) setLoginEmail(prefillEmail);
                  setLoginPassword('');
                  setError('');
                  setFieldErrors({});
                  setSuccessMessage(okMsg || '');
                  setTab('login');
                  onTabChange('login');
                }}
              />
            )}

            {tab === 'bootstrap' && needsSetup && (
              <form
                id={`${ID_PREFIX}-panel-bootstrap`}
                onSubmit={handleBootstrap}
                noValidate
                className="mt-4 space-y-4"
              >
                <p className="rounded-lg border border-blue-200 bg-[#E6F4FF]/60 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-300">
                  Aktivasi perdana: tetapkan kata sandi akun <strong>Super Admin</strong>. Setelah selesai, formulir ini otomatis terkunci.
                </p>

                <div>
                  <label htmlFor={`${ID_PREFIX}-bootstrap-name`} className={AUTH_LABEL_CLASS}>
                    Nama Lengkap / Holding
                  </label>
                  <input
                    id={`${ID_PREFIX}-bootstrap-name`}
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="Nama Anda atau holding"
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? `${ID_PREFIX}-bootstrap-name-error` : undefined}
                    className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.name))}`}
                  />
                  <FieldErrorText id={`${ID_PREFIX}-bootstrap-name-error`} message={fieldErrors.name} />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${ID_PREFIX}-bootstrap-email`} className={AUTH_LABEL_CLASS}>
                      Email Super Admin
                    </label>
                    <input
                      id={`${ID_PREFIX}-bootstrap-email`}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError('email');
                      }}
                      placeholder="owner@perusahaan.id"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? `${ID_PREFIX}-bootstrap-email-error` : undefined}
                      className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.email))}`}
                    />
                    <FieldErrorText id={`${ID_PREFIX}-bootstrap-email-error`} message={fieldErrors.email} />
                  </div>
                  <div>
                    <label htmlFor={`${ID_PREFIX}-bootstrap-phone`} className={AUTH_LABEL_CLASS}>
                      Nomor WhatsApp
                    </label>
                    <input
                      id={`${ID_PREFIX}-bootstrap-phone`}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      placeholder="081234567890"
                      onChange={(e) => {
                        setPhone(normalizePhoneInput(e.target.value));
                        clearFieldError('phone');
                      }}
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={fieldErrors.phone ? `${ID_PREFIX}-bootstrap-phone-error` : undefined}
                      className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.phone))}`}
                    />
                    <FieldErrorText id={`${ID_PREFIX}-bootstrap-phone-error`} message={fieldErrors.phone} />
                  </div>
                </div>

                <AuthPasswordField
                  id={`${ID_PREFIX}-bootstrap-password`}
                  label="Buat Kata Sandi"
                  value={password}
                  onChange={(value) => {
                    setPassword(value);
                    clearFieldError('password');
                    clearFieldError('confirmPassword');
                  }}
                  autoComplete="new-password"
                  placeholder="Minimal 6 karakter"
                  error={fieldErrors.password}
                  showStrength
                />

                <AuthPasswordField
                  id={`${ID_PREFIX}-bootstrap-confirmPassword`}
                  label="Konfirmasi Kata Sandi"
                  value={confirmPassword}
                  onChange={(value) => {
                    setConfirmPassword(value);
                    clearFieldError('confirmPassword');
                  }}
                  autoComplete="new-password"
                  placeholder="Ulangi kata sandi baru"
                  error={fieldErrors.confirmPassword}
                  matchHint={confirmMatchHint}
                />

                <button type="submit" disabled={loading} className={AUTH_SUBMIT_BTN_CLASS}>
                  {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>{loading ? 'Mengaktifkan...' : 'Aktifkan Super Admin & Masuk'}</span>
                </button>
              </form>
            )}

            {tab === 'login' && (
              <form
                id={`${ID_PREFIX}-panel-login`}
                onSubmit={handleLogin}
                noValidate
                className="mt-4 space-y-4"
              >
                <div>
                  <label htmlFor={`${ID_PREFIX}-login-email`} className={AUTH_LABEL_CLASS}>
                    Email Akun
                  </label>
                  <input
                    id={`${ID_PREFIX}-login-email`}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      clearFieldError('email');
                    }}
                    placeholder="nama@perusahaan.id"
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? `${ID_PREFIX}-login-email-error` : undefined}
                    className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.email))}`}
                  />
                  <FieldErrorText id={`${ID_PREFIX}-login-email-error`} message={fieldErrors.email} />
                </div>

                <AuthPasswordField
                  id={`${ID_PREFIX}-login-password`}
                  label="Kata Sandi"
                  value={loginPassword}
                  onChange={(value) => {
                    setLoginPassword(value);
                    clearFieldError('password');
                  }}
                  autoComplete="current-password"
                  placeholder="Masukkan kata sandi"
                  error={fieldErrors.password}
                />

                <AuthRememberMeAndForgotRow
                  id={`${ID_PREFIX}-remember-me`}
                  rememberMe={rememberMe}
                  onRememberMeChange={setRememberMe}
                  onForgotPassword={() => {
                    setError('');
                    setSuccessMessage('');
                    setFieldErrors({});
                    setTab('forgot');
                  }}
                />

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={loading || lockoutSeconds > 0}
                    className={AUTH_SUBMIT_BTN_CLASS}
                  >
                    {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    <span>
                      {loading
                        ? 'Memverifikasi...'
                        : lockoutSeconds > 0
                        ? 'Login Dibatasi Sementara'
                        : 'Masuk ke Dashboard'}
                    </span>
                  </button>
                </div>

                <p className="pt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum punya akun client?{' '}
                  <button
                    type="button"
                    onClick={() => selectTab('register')}
                    className="font-semibold text-[#1677FF] hover:underline focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:text-[#60A5FA]"
                  >
                    Daftar di sini
                  </button>
                </p>
              </form>
            )}

            {tab === 'register' && (
              <form
                id={`${ID_PREFIX}-panel-register`}
                onSubmit={handleRegister}
                noValidate
                className="mt-4 space-y-4"
              >
                <div>
                  <label htmlFor={`${ID_PREFIX}-register-name`} className={AUTH_LABEL_CLASS}>
                    Nama Lengkap / Perusahaan
                  </label>
                  <input
                    id={`${ID_PREFIX}-register-name`}
                    type="text"
                    autoComplete="name"
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      clearFieldError('name');
                    }}
                    placeholder="Nama Anda atau perusahaan"
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? `${ID_PREFIX}-register-name-error` : undefined}
                    className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.name))}`}
                  />
                  <FieldErrorText id={`${ID_PREFIX}-register-name-error`} message={fieldErrors.name} />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`${ID_PREFIX}-register-email`} className={AUTH_LABEL_CLASS}>
                      Email
                    </label>
                    <input
                      id={`${ID_PREFIX}-register-email`}
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError('email');
                      }}
                      placeholder="client@email.com"
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? `${ID_PREFIX}-register-email-error` : undefined}
                      className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.email))}`}
                    />
                    <FieldErrorText id={`${ID_PREFIX}-register-email-error`} message={fieldErrors.email} />
                  </div>
                  <div>
                    <label htmlFor={`${ID_PREFIX}-register-phone`} className={AUTH_LABEL_CLASS}>
                      WhatsApp Aktif
                    </label>
                    <input
                      id={`${ID_PREFIX}-register-phone`}
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(normalizePhoneInput(e.target.value));
                        clearFieldError('phone');
                      }}
                      placeholder="081234567890"
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={fieldErrors.phone ? `${ID_PREFIX}-register-phone-error` : undefined}
                      className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.phone))}`}
                    />
                    <FieldErrorText id={`${ID_PREFIX}-register-phone-error`} message={fieldErrors.phone} />
                  </div>
                </div>

                <AuthPasswordField
                  id={`${ID_PREFIX}-register-password`}
                  label="Kata Sandi"
                  value={password}
                  onChange={(value) => {
                    setPassword(value);
                    clearFieldError('password');
                    clearFieldError('confirmPassword');
                  }}
                  autoComplete="new-password"
                  placeholder="Minimal 6 karakter"
                  error={fieldErrors.password}
                  showStrength
                />

                <AuthPasswordField
                  id={`${ID_PREFIX}-register-confirmPassword`}
                  label="Konfirmasi Kata Sandi"
                  value={confirmPassword}
                  onChange={(value) => {
                    setConfirmPassword(value);
                    clearFieldError('confirmPassword');
                  }}
                  autoComplete="new-password"
                  placeholder="Ulangi kata sandi"
                  error={fieldErrors.confirmPassword}
                  matchHint={confirmMatchHint}
                />

                <div className="pt-1">
                  <button type="submit" disabled={loading} className={AUTH_SUBMIT_BTN_CLASS}>
                    {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    <span>{loading ? 'Mendaftarkan...' : 'Daftar & Lihat Pesanan'}</span>
                  </button>
                </div>

                <p className="pt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                  Sudah memiliki akun?{' '}
                  <button
                    type="button"
                    onClick={() => selectTab('login')}
                    className="font-semibold text-[#1677FF] hover:underline focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:text-[#60A5FA]"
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
