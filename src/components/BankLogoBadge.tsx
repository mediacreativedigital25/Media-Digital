import { Banknote, Landmark, QrCode, Smartphone } from 'lucide-react';
import { resolveFinLogo } from '../lib/finlogos.ts';
import type { CashBankAccountType } from '../types/domain.ts';

interface BankLogoBadgeProps {
  bankLogoSlug?: string | null;
  bankName?: string | null;
  accountType?: CashBankAccountType;
  size?: 'sm' | 'md';
}

export function BankLogoBadge({
  bankLogoSlug,
  bankName,
  accountType,
  size = 'sm',
}: BankLogoBadgeProps) {
  const logo = resolveFinLogo(bankLogoSlug, bankName, accountType);
  const boxClass =
    size === 'md'
      ? 'h-8 w-12 rounded-md px-1.5 py-1'
      : 'h-6 w-10 rounded px-1 py-0.5';

  if (logo) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center border border-[#E6E8EC] bg-white dark:border-slate-700 ${boxClass}`}
        title={logo.name}
      >
        <img
          src={logo.dataUri}
          alt={logo.name}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  const iconSize = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border border-[#E6E8EC] bg-[#F5F6F8] text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 ${boxClass}`}
      title={bankName || 'Metode Pembayaran'}
    >
      {accountType === 'qris' ? (
        <QrCode className={iconSize} />
      ) : accountType === 'cash' ? (
        <Banknote className={iconSize} />
      ) : accountType === 'ewallet' ? (
        <Smartphone className={iconSize} />
      ) : (
        <Landmark className={iconSize} />
      )}
    </span>
  );
}
