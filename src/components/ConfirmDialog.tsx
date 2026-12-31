import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  Loader2,
  Save,
  X,
} from 'lucide-react';

export type ConfirmVariant = 'save' | 'delete' | 'primary';
export type AlertVariant = 'success' | 'error' | 'info';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
}

export interface AlertOptions {
  title?: string;
  message: string;
  okLabel?: string;
  variant?: AlertVariant;
}

export interface LoadingController {
  start: (message?: string) => void;
  stop: () => void;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;
type AlertFn = (options: AlertOptions) => Promise<void>;

const MIN_SPINNER_MS = 380;
const EXIT_ANIMATION_MS = 160;

const ConfirmContext = createContext<ConfirmFn | null>(null);
const AlertContext = createContext<AlertFn | null>(null);
const LoadingContext = createContext<LoadingController | null>(null);

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within ConfirmProvider');
  }
  return ctx;
}

export function useAlert(): AlertFn {
  const ctx = useContext(AlertContext);
  if (!ctx) {
    throw new Error('useAlert must be used within ConfirmProvider');
  }
  return ctx;
}

export function useLoading(): LoadingController {
  const ctx = useContext(LoadingContext);
  if (!ctx) {
    throw new Error('useLoading must be used within ConfirmProvider');
  }
  return ctx;
}

type DialogPhase =
  | { kind: 'confirm'; key: number; options: ConfirmOptions }
  | { kind: 'loading'; key: number; message: string }
  | { kind: 'alert'; key: number; options: AlertOptions };

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [phase, setPhaseState] = useState<DialogPhase | null>(null);
  const [exiting, setExiting] = useState(false);

  const phaseRef = useRef<DialogPhase | null>(null);
  const setPhase = useCallback(
    (next: DialogPhase | null | ((prev: DialogPhase | null) => DialogPhase | null)) => {
      setPhaseState((prev) => {
        const value = typeof next === 'function' ? next(prev) : next;
        phaseRef.current = value;
        return value;
      });
    },
    [],
  );

  const keyCounterRef = useRef(0);
  const confirmResolveRef = useRef<((value: boolean) => void) | null>(null);
  const alertResolveRef = useRef<(() => void) | null>(null);
  const loadingStartedAtRef = useRef<number | null>(null);
  const pendingTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const beginExit = useCallback(() => {
    clearTimers();
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setPhase(null);
      setExiting(false);
    }, EXIT_ANIMATION_MS);
  }, [clearTimers]);

  const confirm = useCallback<ConfirmFn>(
    (options) => {
      clearTimers();
      setExiting(false);
      return new Promise<boolean>((resolve) => {
        if (confirmResolveRef.current) {
          confirmResolveRef.current(false);
        }
        confirmResolveRef.current = resolve;
        keyCounterRef.current += 1;
        setPhase({ kind: 'confirm', key: keyCounterRef.current, options });
      });
    },
    [clearTimers],
  );

  const startLoading = useCallback(
    (message = 'Memproses data...') => {
      clearTimers();
      setExiting(false);
      if (loadingStartedAtRef.current === null) {
        loadingStartedAtRef.current = Date.now();
      }
      setPhase((prev) => {
        if (prev?.kind === 'loading') {
          return { ...prev, message };
        }
        keyCounterRef.current += 1;
        return { kind: 'loading', key: keyCounterRef.current, message };
      });
    },
    [clearTimers],
  );

  const stopLoading = useCallback(() => {
    clearTimers();
    loadingStartedAtRef.current = null;
    if (phaseRef.current?.kind === 'loading') {
      setExiting(true);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        setPhase(null);
        setExiting(false);
      }, EXIT_ANIMATION_MS);
    }
  }, [clearTimers, setPhase]);

  const showAlert = useCallback<AlertFn>(
    (options) => {
      clearTimers();
      return new Promise<void>((resolve) => {
        if (alertResolveRef.current) {
          alertResolveRef.current();
        }
        alertResolveRef.current = resolve;

        const startedAt = loadingStartedAtRef.current;
        const elapsed = startedAt !== null ? Date.now() - startedAt : MIN_SPINNER_MS;
        const remaining = startedAt !== null ? Math.max(0, MIN_SPINNER_MS - elapsed) : 0;

        const reveal = () => {
          loadingStartedAtRef.current = null;
          setExiting(false);
          keyCounterRef.current += 1;
          setPhase({ kind: 'alert', key: keyCounterRef.current, options });
        };

        if (remaining > 0) {
          pendingTimerRef.current = window.setTimeout(() => {
            pendingTimerRef.current = null;
            reveal();
          }, remaining);
        } else {
          reveal();
        }
      });
    },
    [clearTimers],
  );

  const handleCloseConfirm = useCallback(
    (accepted: boolean) => {
      const resolver = confirmResolveRef.current;
      confirmResolveRef.current = null;

      if (accepted) {
        // Keep the same backdrop mounted and show smooth spinner right away;
        // callers should call loading.stop() in catch or showAlert() on success.
        const currentOpts = phaseRef.current?.kind === 'confirm' ? phaseRef.current.options : null;
        if (currentOpts?.variant === 'delete' || currentOpts?.variant === 'save') {
          startLoading(
            currentOpts.variant === 'delete' ? 'Menghapus data...' : 'Menyimpan data...',
          );
        } else {
          beginExit();
        }
      } else {
        beginExit();
      }

      if (resolver) resolver(accepted);
    },
    [beginExit, startLoading],
  );

  const handleCloseAlert = useCallback(() => {
    const resolver = alertResolveRef.current;
    alertResolveRef.current = null;
    beginExit();
    if (resolver) resolver();
  }, [beginExit]);

  useEffect(() => {
    if (!phase) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (phase.kind === 'alert') {
          e.preventDefault();
          handleCloseAlert();
        } else if (phase.kind === 'confirm') {
          e.preventDefault();
          handleCloseConfirm(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, handleCloseConfirm, handleCloseAlert]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const loadingController = useMemo<LoadingController>(
    () => ({
      start: startLoading,
      stop: stopLoading,
    }),
    [startLoading, stopLoading],
  );

  const confirmOpts = phase?.kind === 'confirm' ? phase.options : null;
  const confirmVariant: ConfirmVariant = confirmOpts?.variant ?? 'primary';
  const defaultConfirmLabel =
    confirmVariant === 'delete'
      ? 'Ya, Hapus'
      : confirmVariant === 'save'
        ? 'Ya, Simpan'
        : 'Ya';

  const alertOpts = phase?.kind === 'alert' ? phase.options : null;
  const alertVariant: AlertVariant = alertOpts?.variant ?? 'success';
  const defaultAlertTitle =
    alertVariant === 'success'
      ? 'Berhasil'
      : alertVariant === 'error'
        ? 'Gagal'
        : 'Informasi';

  return (
    <ConfirmContext.Provider value={confirm}>
      <AlertContext.Provider value={showAlert}>
        <LoadingContext.Provider value={loadingController}>
          {children}

          {phase && (
            <div
              className={`no-print fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px] ${
                exiting ? 'mcd-dialog-backdrop-out' : 'mcd-dialog-backdrop-in'
              }`}
              role={phase.kind === 'alert' ? 'alertdialog' : 'dialog'}
              aria-modal="true"
              aria-busy={phase.kind === 'loading' ? true : undefined}
              onClick={() => {
                if (phase.kind === 'confirm') handleCloseConfirm(false);
                else if (phase.kind === 'alert') handleCloseAlert();
              }}
            >
              <div
                key={phase.key}
                className={`w-full rounded-xl border border-[#E6E8EC] bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
                  phase.kind === 'loading' ? 'max-w-xs p-6' : 'max-w-md p-5'
                } ${exiting ? 'mcd-dialog-card-out' : 'mcd-dialog-card-in'}`}
                onClick={(e) => e.stopPropagation()}
              >
                {phase.kind === 'confirm' && confirmOpts && (
                  <>
                    <div className="flex items-start gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                          confirmVariant === 'delete'
                            ? 'bg-rose-50 text-[#DC2626] dark:bg-rose-950/50 dark:text-rose-400'
                            : 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                        }`}
                      >
                        {confirmVariant === 'delete' ? (
                          <AlertTriangle className="h-5 w-5" />
                        ) : confirmVariant === 'save' ? (
                          <Save className="h-5 w-5" />
                        ) : (
                          <HelpCircle className="h-5 w-5" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                          {confirmOpts.title}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {confirmOpts.message}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCloseConfirm(false)}
                        aria-label="Tutup dialog konfirmasi"
                        className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-5 flex items-center justify-end gap-2.5 border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleCloseConfirm(false)}
                        className="rounded-lg border border-[#E6E8EC] bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-[#F5F6F8] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {confirmOpts.cancelLabel ?? 'Tidak'}
                      </button>
                      <button
                        type="button"
                        autoFocus
                        onClick={() => handleCloseConfirm(true)}
                        className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors ${
                          confirmVariant === 'delete'
                            ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                            : 'bg-[#1677FF] hover:bg-[#0958D9]'
                        }`}
                      >
                        {confirmOpts.confirmLabel ?? defaultConfirmLabel}
                      </button>
                    </div>
                  </>
                )}

                {phase.kind === 'loading' && (
                  <div className="flex flex-col items-center justify-center gap-3 text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                    <p className="text-xs font-semibold text-[#1D2129] dark:text-white">
                      {phase.message}
                    </p>
                  </div>
                )}

                {phase.kind === 'alert' && alertOpts && (
                  <>
                    <div className="flex items-start gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                          alertVariant === 'success'
                            ? 'bg-emerald-50 text-[#52C41A] dark:bg-emerald-950/50 dark:text-emerald-400'
                            : alertVariant === 'error'
                              ? 'bg-rose-50 text-[#DC2626] dark:bg-rose-950/50 dark:text-rose-400'
                              : 'bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400'
                        }`}
                      >
                        {alertVariant === 'success' ? (
                          <CheckCircle2 className="h-5 w-5" />
                        ) : alertVariant === 'error' ? (
                          <AlertTriangle className="h-5 w-5" />
                        ) : (
                          <Info className="h-5 w-5" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h2 className="font-display text-sm font-semibold text-[#1D2129] dark:text-white">
                          {alertOpts.title ?? defaultAlertTitle}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {alertOpts.message}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleCloseAlert}
                        aria-label="Tutup dialog notifikasi"
                        className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-[#F5F6F8] hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-5 flex items-center justify-end border-t border-[#E6E8EC] pt-4 dark:border-slate-800">
                      <button
                        type="button"
                        autoFocus
                        onClick={handleCloseAlert}
                        className={`rounded-lg px-5 py-2 text-xs font-semibold text-white transition-colors ${
                          alertVariant === 'error'
                            ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                            : 'bg-[#1677FF] hover:bg-[#0958D9]'
                        }`}
                      >
                        {alertOpts.okLabel ?? 'OK'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </LoadingContext.Provider>
      </AlertContext.Provider>
    </ConfirmContext.Provider>
  );
}
