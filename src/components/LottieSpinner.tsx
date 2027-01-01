import { Component, useState, type ReactNode } from 'react';
import { DotLottieReact } from '@lottiefiles/dotlottie-react';
import { Loader2 } from 'lucide-react';

export const DEFAULT_LOTTIE_SPINNER_URL =
  'https://lottie.host/78c82248-4e60-489d-a25b-6ab3732d61ac/dpEIZ0eP2d.lottie';

interface LottieSpinnerProps {
  src?: string;
  sizeClass?: string;
  fallbackIconClass?: string;
}

class LottieErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export function LottieSpinner({
  src = DEFAULT_LOTTIE_SPINNER_URL,
  sizeClass = 'h-16 w-16',
  fallbackIconClass = 'h-6 w-6',
}: LottieSpinnerProps) {
  const [failed, setFailed] = useState(false);

  const fallback = (
    <div
      className={`flex ${sizeClass} items-center justify-center rounded-full bg-[#E6F4FF] text-[#1677FF] dark:bg-blue-950/50 dark:text-blue-400`}
    >
      <Loader2 className={`${fallbackIconClass} animate-spin`} />
    </div>
  );

  if (failed) {
    return fallback;
  }

  return (
    <LottieErrorBoundary fallback={fallback}>
      <div className={`flex ${sizeClass} items-center justify-center`} aria-hidden="true">
        <DotLottieReact
          src={src}
          loop
          autoplay
          className="h-full w-full"
          dotLottieRefCallback={(instance) => {
            if (!instance) return;
            instance.addEventListener('loadError', () => {
              setFailed(true);
            });
          }}
        />
      </div>
    </LottieErrorBoundary>
  );
}
