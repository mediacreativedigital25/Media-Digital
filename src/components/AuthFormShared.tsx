import { useEffect, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  MessageCircle,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api.ts';

export type AuthTab = 'login' | 'register' | 'bootstrap' | 'forgot';

export interface AuthFieldErrors {
  name?: string;
  email?: string;
  phone?: string;
  code?: string;
  password?: string;
  confirmPassword?: string;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  barColor: string;
  textColor: string;
  hint: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const AUTH_LABEL_CLASS =
  'block text-xs font-medium text-slate-700 dark:text-slate-200';

export const AUTH_SUBMIT_BTN_CLASS =
  'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#1677FF] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0958D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] disabled:cursor-not-allowed disabled:opacity-60';

export function getAuthInputClass(hasError: boolean, hasRightIcon = false): string {
  return [
    'min-h-11 w-full rounded-lg border bg-white py-2.5 text-base text-[#1D2129] transition-colors placeholder:text-slate-400 focus:outline-none focus:ring-2 sm:text-sm dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500',
    hasRightIcon ? 'pr-11 pl-3.5' : 'px-3.5',
    hasError
      ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20 dark:border-red-500/80 dark:focus:border-red-400'
      : 'border-[#E6E8EC] focus:border-[#1677FF] focus:ring-[#1677FF]/15 dark:border-slate-700 dark:focus:border-[#60A5FA] dark:focus:ring-blue-400/20',
  ].join(' ');
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function normalizePhoneInput(value: string): string {
  return value.replace(/[^\d+\s-]/g, '');
}

export function getPhoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function formatRetryCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) return `${safe} detik`;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes} menit ${String(seconds).padStart(2, '0')} detik`;
}

export function getPasswordStrength(password: string): PasswordStrength {
  if (!password) {
    return {
      score: 0,
      label: '',
      barColor: 'bg-slate-200 dark:bg-slate-700',
      textColor: 'text-slate-500 dark:text-slate-400',
      hint: 'Minimal 6 karakter. Campurkan huruf besar, angka, atau simbol agar lebih aman.',
    };
  }

  let score = 0;
  if (password.length >= 6) score += 1;
  if (password.length >= 10) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) || /[^a-zA-Z0-9]/.test(password)) score += 1;

  if (password.length < 6) {
    return {
      score: 1,
      label: 'Terlalu pendek',
      barColor: 'bg-red-500',
      textColor: 'text-red-600 dark:text-red-400',
      hint: 'Gunakan minimal 6 karakter.',
    };
  }
  if (score <= 1) {
    return {
      score: 1,
      label: 'Lemah',
      barColor: 'bg-red-500',
      textColor: 'text-red-600 dark:text-red-400',
      hint: 'Tambahkan huruf besar, angka, atau simbol.',
    };
  }
  if (score === 2) {
    return {
      score: 2,
      label: 'Cukup',
      barColor: 'bg-amber-500',
      textColor: 'text-amber-600 dark:text-amber-400',
      hint: 'Cukup baik. Perpanjang hingga 10+ karakter untuk keamanan lebih.',
    };
  }
  if (score === 3) {
    return {
      score: 3,
      label: 'Kuat',
      barColor: 'bg-[#1677FF]',
      textColor: 'text-[#1677FF] dark:text-[#60A5FA]',
      hint: 'Kata sandi kuat dan aman digunakan.',
    };
  }
  return {
    score: 4,
    label: 'Sangat kuat',
    barColor: 'bg-emerald-500',
    textColor: 'text-emerald-600 dark:text-emerald-400',
    hint: 'Kombinasi kata sandi sangat baik.',
  };
}

export function validateLoginFields(email: string, password: string): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const cleanedEmail = normalizeEmail(email);

  if (!cleanedEmail) {
    errors.email = 'Email wajib diisi.';
  } else if (!EMAIL_PATTERN.test(cleanedEmail)) {
    errors.email = 'Format email belum valid (contoh: nama@perusahaan.id).';
  }

  if (!password) {
    errors.password = 'Kata sandi wajib diisi.';
  }

  return errors;
}

export function validateForgotEmail(email: string): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const cleanedEmail = normalizeEmail(email);
  if (!cleanedEmail) {
    errors.email = 'Email wajib diisi.';
  } else if (!EMAIL_PATTERN.test(cleanedEmail)) {
    errors.email = 'Format email belum valid (contoh: nama@perusahaan.id).';
  }
  return errors;
}

export function validateResetPasswordFields(params: {
  email: string;
  code: string;
  password: string;
  confirmPassword: string;
}): AuthFieldErrors {
  const errors: AuthFieldErrors = validateForgotEmail(params.email);
  const digits = params.code.replace(/\D/g, '');
  if (!digits) {
    errors.code = 'Kode verifikasi 6 digit wajib diisi.';
  } else if (digits.length !== 6) {
    errors.code = 'Kode verifikasi harus terdiri dari tepat 6 digit angka.';
  }

  if (!params.password) {
    errors.password = 'Kata sandi baru wajib diisi.';
  } else if (params.password.length < 6) {
    errors.password = 'Kata sandi baru minimal terdiri dari 6 karakter.';
  }

  if (!params.confirmPassword) {
    errors.confirmPassword = 'Konfirmasi kata sandi wajib diisi.';
  } else if (params.password !== params.confirmPassword) {
    errors.confirmPassword = 'Konfirmasi kata sandi tidak cocok.';
  }

  return errors;
}

export function validateRegisterFields(params: {
  name: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
  phoneRequired: boolean;
}): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const cleanedEmail = normalizeEmail(params.email);
  const digits = getPhoneDigits(params.phone);

  if (!params.name.trim()) {
    errors.name = 'Nama lengkap atau perusahaan wajib diisi.';
  } else if (params.name.trim().length < 2) {
    errors.name = 'Nama minimal terdiri dari 2 karakter.';
  }

  if (!cleanedEmail) {
    errors.email = 'Email wajib diisi.';
  } else if (!EMAIL_PATTERN.test(cleanedEmail)) {
    errors.email = 'Format email belum valid (contoh: nama@email.com).';
  }

  if (params.phoneRequired && !params.phone.trim()) {
    errors.phone = 'Nomor WhatsApp aktif wajib diisi.';
  } else if (params.phone.trim() && (digits.length < 9 || digits.length > 15)) {
    errors.phone = 'Nomor WhatsApp harus terdiri dari 9–15 digit angka.';
  }

  if (!params.password) {
    errors.password = 'Kata sandi wajib diisi.';
  } else if (params.password.length < 6) {
    errors.password = 'Kata sandi minimal terdiri dari 6 karakter.';
  }

  if (!params.confirmPassword) {
    errors.confirmPassword = 'Konfirmasi kata sandi wajib diisi.';
  } else if (params.password !== params.confirmPassword) {
    errors.confirmPassword = 'Konfirmasi kata sandi tidak cocok.';
  }

  return errors;
}

export function focusFirstInvalidField(
  errors: AuthFieldErrors,
  idPrefix: string,
  order: Array<keyof AuthFieldErrors>,
): void {
  const firstKey = order.find((key) => Boolean(errors[key]));
  if (!firstKey) return;
  const el = document.getElementById(`${idPrefix}-${firstKey}`);
  if (el instanceof HTMLElement) {
    el.focus();
  }
}

interface AuthTabSwitcherProps {
  idPrefix: string;
  tab: AuthTab;
  needsSetup: boolean;
  onSelect: (tab: AuthTab) => void;
}

export function AuthTabSwitcher({
  idPrefix,
  tab,
  needsSetup,
  onSelect,
}: AuthTabSwitcherProps) {
  const tabs: Array<{ id: AuthTab; label: string }> = [
    ...(needsSetup ? [{ id: 'bootstrap' as const, label: 'Aktivasi Owner' }] : []),
    { id: 'login', label: 'Masuk Portal' },
    { id: 'register', label: 'Daftar Client' },
  ];

  return (
    <div
      role="tablist"
      aria-label="Pilihan akses akun"
      className="mt-4 flex items-center gap-1 rounded-lg bg-[#F5F6F8] p-1 dark:bg-slate-800"
    >
      {tabs.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            id={`${idPrefix}-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`${idPrefix}-panel-${item.id}`}
            onClick={() => onSelect(item.id)}
            className={`min-h-9 flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1677FF] ${
              active
                ? 'bg-white text-[#1677FF] shadow-xs dark:bg-slate-900 dark:text-[#60A5FA]'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

interface FieldErrorTextProps {
  id: string;
  message?: string;
}

export function FieldErrorText({ id, message }: FieldErrorTextProps) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400"
    >
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

interface AuthPasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  placeholder: string;
  error?: string;
  showStrength?: boolean;
  matchHint?: 'match' | 'mismatch' | null;
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function AuthPasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  error,
  showStrength = false,
  matchHint = null,
  inputRef,
}: AuthPasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const errorId = `${id}-error`;
  const capsId = `${id}-caps`;
  const strengthId = `${id}-strength`;
  const matchId = `${id}-match`;
  const strength = showStrength ? getPasswordStrength(value) : null;

  const describedBy = [
    error ? errorId : '',
    capsLockOn ? capsId : '',
    showStrength ? strengthId : '',
    matchHint ? matchId : '',
  ]
    .filter(Boolean)
    .join(' ');

  function handleKeyEvent(e: KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === 'function') {
      setCapsLockOn(e.getModifierState('CapsLock'));
    }
  }

  return (
    <div>
      <label htmlFor={id} className={AUTH_LABEL_CLASS}>
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          ref={inputRef}
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyEvent}
          onKeyUp={handleKeyEvent}
          onBlur={() => setCapsLockOn(false)}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy || undefined}
          className={getAuthInputClass(Boolean(error), true)}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
          aria-pressed={visible}
          className="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
        >
          {visible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>

      {capsLockOn && (
        <p
          id={capsId}
          role="status"
          aria-live="polite"
          className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300"
        >
          <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Caps Lock sedang aktif.</span>
        </p>
      )}

      {showStrength && strength && (
        <div id={strengthId} className="mt-2 space-y-1">
          <div className="flex items-center gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((segment) => (
              <span
                key={segment}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  strength.score >= segment
                    ? strength.barColor
                    : 'bg-slate-200 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">{strength.hint}</span>
            {strength.label && (
              <span className={`shrink-0 font-semibold ${strength.textColor}`}>
                {strength.label}
              </span>
            )}
          </div>
        </div>
      )}

      {matchHint === 'match' && !error && (
        <p
          id={matchId}
          className="mt-1.5 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Kata sandi cocok.</span>
        </p>
      )}

      <FieldErrorText id={errorId} message={error} />
    </div>
  );
}

interface AuthRememberMeAndForgotRowProps {
  id: string;
  rememberMe: boolean;
  onRememberMeChange: (checked: boolean) => void;
  onForgotPassword: () => void;
}

export function AuthRememberMeAndForgotRow({
  id,
  rememberMe,
  onRememberMeChange,
  onForgotPassword,
}: AuthRememberMeAndForgotRowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label
        htmlFor={id}
        className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none dark:text-slate-300"
      >
        <input
          id={id}
          type="checkbox"
          checked={rememberMe}
          onChange={(e) => onRememberMeChange(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-[#1677FF] accent-[#1677FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] dark:border-slate-600 dark:bg-slate-800"
        />
        <span>Ingat saya</span>
      </label>

      <button
        type="button"
        onClick={onForgotPassword}
        className="text-xs font-medium text-[#1677FF] transition-colors hover:text-[#0958D9] hover:underline focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:text-[#60A5FA]"
      >
        Lupa kata sandi?
      </button>
    </div>
  );
}

interface AuthLockoutNoticeProps {
  secondsLeft: number;
}

export function AuthLockoutNotice({ secondsLeft }: AuthLockoutNoticeProps) {
  if (secondsLeft <= 0) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        Percobaan login dibatasi sementara. Coba lagi dalam{' '}
        <strong>{formatRetryCountdown(secondsLeft)}</strong>.
      </span>
    </div>
  );
}

interface AuthForgotPasswordPanelProps {
  idPrefix: string;
  initialEmail: string;
  onBackToLogin: (prefillEmail?: string, successMessage?: string) => void;
}

export function AuthForgotPasswordPanel({
  idPrefix,
  initialEmail,
  onBackToLogin,
}: AuthForgotPasswordPanelProps) {
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  function clearFieldError(key: keyof AuthFieldErrors) {
    if (!fieldErrors[key]) return;
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  async function requestOtp(isResend = false) {
    setError('');
    const cleanedEmail = normalizeEmail(email);
    const errors = validateForgotEmail(cleanedEmail);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(errors, `${idPrefix}-forgot`, ['email']);
      return;
    }

    setEmail(cleanedEmail);
    setLoading(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        resendCooldownSeconds?: number;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: cleanedEmail }),
      });
      setInfoMessage(res.message);
      setStep('reset');
      setResendSeconds(res.resendCooldownSeconds ?? 60);
      if (isResend) {
        setCode('');
      }
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        setResendSeconds(err.retryAfterSeconds);
      }
      setError(err instanceof Error ? err.message : 'Gagal mengirim kode verifikasi.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestSubmit(e: FormEvent) {
    e.preventDefault();
    await requestOtp(false);
  }

  async function handleResetSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const cleanedEmail = normalizeEmail(email);
    const cleanedCode = code.replace(/\D/g, '');
    const errors = validateResetPasswordFields({
      email: cleanedEmail,
      code: cleanedCode,
      password: newPassword,
      confirmPassword,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstInvalidField(errors, `${idPrefix}-forgot`, [
        'email',
        'code',
        'password',
        'confirmPassword',
      ]);
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanedEmail,
          code: cleanedCode,
          newPassword,
        }),
      });
      onBackToLogin(cleanedEmail, res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengatur ulang kata sandi.');
    } finally {
      setLoading(false);
    }
  }

  const confirmMatchHint: 'match' | null =
    confirmPassword && newPassword && confirmPassword === newPassword ? 'match' : null;

  return (
    <div className="mt-4 space-y-4">
      {infoMessage && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-blue-200 bg-[#E6F4FF]/70 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-200"
        >
          <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#1677FF] dark:text-[#60A5FA]" aria-hidden="true" />
          <span>{infoMessage}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {step === 'request' ? (
        <form onSubmit={handleRequestSubmit} noValidate className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Masukkan email akun Anda. Kami akan mengirimkan kode verifikasi 6 digit ke nomor WhatsApp yang terdaftar pada akun tersebut.
          </p>

          <div>
            <label htmlFor={`${idPrefix}-forgot-email`} className={AUTH_LABEL_CLASS}>
              Email Akun
            </label>
            <input
              id={`${idPrefix}-forgot-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError('email');
              }}
              placeholder="nama@perusahaan.id"
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? `${idPrefix}-forgot-email-error` : undefined}
              className={`mt-1.5 ${getAuthInputClass(Boolean(fieldErrors.email))}`}
            />
            <FieldErrorText id={`${idPrefix}-forgot-email-error`} message={fieldErrors.email} />
          </div>

          <button
            type="submit"
            disabled={loading || resendSeconds > 0}
            className={AUTH_SUBMIT_BTN_CLASS}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>
              {loading
                ? 'Mengirim kode...'
                : resendSeconds > 0
                ? `Tunggu ${formatRetryCountdown(resendSeconds)}`
                : 'Kirim Kode via WhatsApp'}
            </span>
          </button>
        </form>
      ) : (
        <form onSubmit={handleResetSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor={`${idPrefix}-forgot-code`} className={AUTH_LABEL_CLASS}>
              Kode Verifikasi (6 Digit)
            </label>
            <input
              id={`${idPrefix}-forgot-code`}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                clearFieldError('code');
              }}
              placeholder="Contoh: 123456"
              aria-invalid={Boolean(fieldErrors.code)}
              aria-describedby={fieldErrors.code ? `${idPrefix}-forgot-code-error` : undefined}
              className={`mt-1.5 tracking-[0.25em] font-semibold ${getAuthInputClass(Boolean(fieldErrors.code))}`}
            />
            <FieldErrorText id={`${idPrefix}-forgot-code-error`} message={fieldErrors.code} />
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="truncate">Akun: {normalizeEmail(email)}</span>
              <button
                type="button"
                disabled={loading || resendSeconds > 0}
                onClick={() => void requestOtp(true)}
                className="shrink-0 font-medium text-[#1677FF] hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline dark:text-[#60A5FA]"
              >
                {resendSeconds > 0 ? `Kirim ulang (${resendSeconds}d)` : 'Kirim ulang kode'}
              </button>
            </div>
          </div>

          <AuthPasswordField
            id={`${idPrefix}-forgot-password`}
            label="Kata Sandi Baru"
            value={newPassword}
            onChange={(value) => {
              setNewPassword(value);
              clearFieldError('password');
              clearFieldError('confirmPassword');
            }}
            autoComplete="new-password"
            placeholder="Minimal 6 karakter"
            error={fieldErrors.password}
            showStrength
          />

          <AuthPasswordField
            id={`${idPrefix}-forgot-confirmPassword`}
            label="Konfirmasi Kata Sandi Baru"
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
            <span>{loading ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}</span>
          </button>
        </form>
      )}

      <div className="pt-1 text-center">
        <button
          type="button"
          onClick={() => onBackToLogin(normalizeEmail(email) || undefined)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 transition-colors hover:text-[#1677FF] focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:text-slate-300 dark:hover:text-[#60A5FA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Kembali ke Login</span>
        </button>
      </div>
    </div>
  );
}
