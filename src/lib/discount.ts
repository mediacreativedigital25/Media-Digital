import type { PublicUser, UserAddress, UserDiscountRule } from '../types/domain.ts';

export function formatDiscountRule(rule?: UserDiscountRule): string {
  if (!rule || rule.type === 'none' || rule.value <= 0) return 'Tanpa Diskon';
  if (rule.type === 'fixed') {
    const base = `Rp ${Math.round(rule.value).toLocaleString('id-ID')}`;
    return rule.minOrderAmount && rule.minOrderAmount > 0
      ? `${base} (min. Rp ${Math.round(rule.minOrderAmount).toLocaleString('id-ID')})`
      : base;
  }
  const pct = `${Math.min(100, Math.max(0, rule.value))}%`;
  const parts: string[] = [pct];
  if (rule.minOrderAmount && rule.minOrderAmount > 0) {
    parts.push(`min. Rp ${Math.round(rule.minOrderAmount).toLocaleString('id-ID')}`);
  }
  if (rule.maxDiscountAmount && rule.maxDiscountAmount > 0) {
    parts.push(`maks. Rp ${Math.round(rule.maxDiscountAmount).toLocaleString('id-ID')}`);
  }
  return parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(', ')})` : parts[0];
}

export function formatUserAddressShort(address?: UserAddress): string {
  if (!address) return '-';
  const parts = [
    address.streetAddress,
    address.villageName,
    address.districtName,
    address.regencyName,
    address.provinceName,
    address.postalCode,
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : '-';
}

function evaluateRule(rule: UserDiscountRule | undefined, subtotal: number): number {
  if (!rule || rule.type === 'none' || rule.value <= 0 || subtotal <= 0) return 0;
  if (rule.minOrderAmount && rule.minOrderAmount > 0 && subtotal < rule.minOrderAmount) {
    return 0;
  }
  if (rule.type === 'fixed') {
    return Math.min(subtotal, Math.max(0, Math.round(rule.value)));
  }
  const pct = Math.min(100, Math.max(0, rule.value));
  let amount = Math.round((subtotal * pct) / 100);
  if (rule.maxDiscountAmount && rule.maxDiscountAmount > 0) {
    amount = Math.min(amount, Math.round(rule.maxDiscountAmount));
  }
  return Math.min(subtotal, Math.max(0, amount));
}

export function calculateUserDiscountForLines(
  user: PublicUser | null | undefined,
  lineItems: Array<{ businessLineKey: string; subtotal: number }>,
): number {
  if (!user || lineItems.length === 0) return 0;

  const grouped = new Map<string, number>();
  let grandSubtotal = 0;
  for (const item of lineItems) {
    const cleanSubtotal = Math.max(0, Math.round(item.subtotal));
    grandSubtotal += cleanSubtotal;
    grouped.set(item.businessLineKey, (grouped.get(item.businessLineKey) ?? 0) + cleanSubtotal);
  }

  let totalDiscount = 0;
  const activeMarkets = user.marketBusinessLineKeys ?? [];

  for (const [lineKey, lineSubtotal] of grouped.entries()) {
    const perLineRule = user.marketDiscounts?.[lineKey];
    if (perLineRule) {
      totalDiscount += evaluateRule(perLineRule, lineSubtotal);
      continue;
    }

    const eligibleForDefault = activeMarkets.length === 0 || activeMarkets.includes(lineKey);
    if (eligibleForDefault && user.discountSetting) {
      totalDiscount += evaluateRule(user.discountSetting, lineSubtotal);
    }
  }

  return Math.min(grandSubtotal, Math.max(0, totalDiscount));
}
