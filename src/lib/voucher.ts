import type { BusinessLineKey, VoucherRecord } from '../types/domain.ts';

export interface VoucherEvaluatedLine {
  businessLineKey: BusinessLineKey;
  subtotal: number;
}

export interface VoucherEvaluationSuccess {
  valid: true;
  voucher: VoucherRecord;
  discountAmount: number;
  eligibleSubtotal: number;
  totalSubtotal: number;
  finalAmount: number;
}

export interface VoucherEvaluationFailure {
  valid: false;
  error: string;
}

export type VoucherEvaluationResult = VoucherEvaluationSuccess | VoucherEvaluationFailure;

export function getJakartaTodayDateStr(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function normalizeVoucherCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isVoucherExpired(voucher: VoucherRecord, todayStr: string = getJakartaTodayDateStr()): boolean {
  const end = voucher.endDate?.trim();
  if (!end) return false;
  return todayStr > end;
}

export function isVoucherScheduled(voucher: VoucherRecord, todayStr: string = getJakartaTodayDateStr()): boolean {
  const start = voucher.startDate?.trim();
  if (!start) return false;
  return todayStr < start;
}

export function isVoucherQuotaExhausted(voucher: VoucherRecord): boolean {
  return typeof voucher.usageLimit === 'number' && voucher.usageLimit > 0 && voucher.usedCount >= voucher.usageLimit;
}

export function evaluateVoucherDiscount(
  voucher: VoucherRecord | undefined,
  lines: VoucherEvaluatedLine[],
  todayStr: string = getJakartaTodayDateStr(),
): VoucherEvaluationResult {
  if (!voucher) {
    return { valid: false, error: 'Kode voucher tidak ditemukan.' };
  }
  if (!voucher.isActive) {
    return { valid: false, error: `Voucher ${voucher.code} sedang dinonaktifkan.` };
  }
  if (isVoucherScheduled(voucher, todayStr)) {
    return {
      valid: false,
      error: `Voucher ${voucher.code} baru mulai berlaku pada ${voucher.startDate}.`,
    };
  }
  if (isVoucherExpired(voucher, todayStr)) {
    return {
      valid: false,
      error: `Voucher ${voucher.code} sudah kedaluwarsa (berakhir ${voucher.endDate}).`,
    };
  }
  if (isVoucherQuotaExhausted(voucher)) {
    return {
      valid: false,
      error: `Kuota pemakaian voucher ${voucher.code} sudah habis.`,
    };
  }

  const totalSubtotal = lines.reduce((sum, it) => sum + Math.max(0, Math.round(it.subtotal || 0)), 0);
  if (totalSubtotal <= 0) {
    return { valid: false, error: 'Total pesanan harus lebih dari Rp 0 untuk menggunakan voucher.' };
  }

  const allowedKeys = Array.isArray(voucher.businessLineKeys)
    ? voucher.businessLineKeys.map((k) => k.trim()).filter(Boolean)
    : [];

  const eligibleSubtotal =
    allowedKeys.length > 0
      ? lines
          .filter((it) => allowedKeys.includes(it.businessLineKey))
          .reduce((sum, it) => sum + Math.max(0, Math.round(it.subtotal || 0)), 0)
      : totalSubtotal;

  if (eligibleSubtotal <= 0) {
    return {
      valid: false,
      error: `Voucher ${voucher.code} hanya berlaku untuk lini bisnis tertentu yang tidak ada di pesanan ini.`,
    };
  }

  const minPurchase = Math.max(0, Math.round(voucher.minPurchaseAmount || 0));
  if (eligibleSubtotal < minPurchase) {
    return {
      valid: false,
      error: `Minimal belanja produk terkait untuk voucher ${voucher.code} adalah Rp ${minPurchase.toLocaleString('id-ID')}.`,
    };
  }

  let discountAmount = 0;
  if (voucher.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, Number(voucher.discountValue) || 0));
    discountAmount = Math.round((eligibleSubtotal * pct) / 100);
    if (voucher.maxDiscountAmount && voucher.maxDiscountAmount > 0) {
      discountAmount = Math.min(discountAmount, Math.round(voucher.maxDiscountAmount));
    }
  } else {
    discountAmount = Math.round(Math.max(0, Number(voucher.discountValue) || 0));
  }

  discountAmount = Math.max(0, Math.min(eligibleSubtotal, discountAmount));
  if (discountAmount <= 0) {
    return { valid: false, error: `Nominal diskon voucher ${voucher.code} tidak berlaku pada pesanan ini.` };
  }

  return {
    valid: true,
    voucher,
    discountAmount,
    eligibleSubtotal,
    totalSubtotal,
    finalAmount: Math.max(0, totalSubtotal - discountAmount),
  };
}
