export interface CartItem {
  productId: string;
  quantity: number;
}

const CART_STORAGE_KEY = 'mcd_cart_items_v1';

export function readStoredCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const merged = new Map<string, number>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const pid = typeof entry.productId === 'string' ? entry.productId.trim() : '';
      const qty = Math.max(1, Math.min(100, Math.round(Number(entry.quantity) || 1)));
      if (!pid) continue;
      merged.set(pid, Math.min(100, (merged.get(pid) ?? 0) + qty));
    }
    return Array.from(merged.entries()).map(([productId, quantity]) => ({ productId, quantity }));
  } catch {
    return [];
  }
}

export function saveStoredCart(items: CartItem[]): void {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredCart(): void {
  try {
    window.localStorage.removeItem(CART_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
