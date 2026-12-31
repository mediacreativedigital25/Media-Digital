import type {
  BusinessLineKey,
  OrderRecord,
  PaymentStatus,
  SalesInvoice,
  SalesOrder,
} from '../types/domain.ts';

export type SalesSourceType = 'invoice' | 'so_pending' | 'storefront';

export interface UnifiedSalesRow {
  id: string;
  sourceType: SalesSourceType;
  sourceLabel: string;
  date: string;
  refNumber: string;
  secondaryRef?: string;
  customerName: string;
  customerCode?: string;
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  partnerCode?: string;
  partnerName?: string;
  partnerLabel: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  statusLabel: string;
  statusTone: 'success' | 'info' | 'warning' | 'danger' | 'neutral';
  items: Array<{
    productId?: string;
    productName: string;
    businessLineKey: BusinessLineKey;
    businessLineName: string;
    qty: number;
    unitPrice: number;
    subtotal: number;
  }>;
}

const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: 'Belum Lunas',
  submitted: 'Verifikasi Bayar',
  dp: 'DP',
  cicil: 'Cicilan',
  paid: 'Lunas',
  refunded: 'Refund',
  void: 'Dibatalkan (Void)',
};

export function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildUnifiedSalesRows(params: {
  salesInvoices: SalesInvoice[];
  salesOrders: SalesOrder[];
  orders: OrderRecord[];
}): UnifiedSalesRow[] {
  const { salesInvoices, salesOrders, orders } = params;
  const rows: UnifiedSalesRow[] = [];
  const invoicedSoIds = new Set<string>();
  const invoicedOrderIds = new Set<string>();
  const invoicedNumbers = new Set<string>();

  // 1. Faktur & Invoice
  for (const inv of salesInvoices) {
    invoicedSoIds.add(inv.soId);
    if (inv.linkedOrderId) invoicedOrderIds.add(inv.linkedOrderId);
    invoicedNumbers.add(inv.invoiceNumber.trim().toUpperCase());

    const isVoid = inv.paymentStatus === 'void';
    const paid = isVoid
      ? 0
      : Math.max(0, inv.paidAmount ?? (inv.paymentStatus === 'paid' ? inv.totalAmount : 0));
    const remaining = isVoid
      ? 0
      : Math.max(0, inv.remainingAmount ?? inv.totalAmount - paid);

    let tone: UnifiedSalesRow['statusTone'] = 'warning';
    if (inv.paymentStatus === 'paid') tone = 'success';
    else if (
      inv.paymentStatus === 'dp' ||
      inv.paymentStatus === 'cicil' ||
      inv.paymentStatus === 'submitted'
    ) {
      tone = 'info';
    } else if (inv.paymentStatus === 'refunded' || inv.paymentStatus === 'void') {
      tone = 'danger';
    }

    rows.push({
      id: `inv-${inv.id}`,
      sourceType: 'invoice',
      sourceLabel: 'Faktur & Invoice',
      date: inv.invoiceDate,
      refNumber: inv.invoiceNumber,
      secondaryRef: inv.soNumber,
      customerName: inv.customerName,
      customerCode: inv.customerCode,
      businessLineKey: inv.businessLineKey,
      businessLineName: inv.businessLineName,
      partnerCode: inv.partnerCode,
      partnerName: inv.partnerName,
      partnerLabel: inv.partnerCode
        ? `${inv.partnerCode}${inv.partnerName ? ` · ${inv.partnerName}` : ''}`
        : '-',
      subtotalAmount: isVoid ? 0 : inv.subtotalAmount,
      discountAmount: isVoid ? 0 : inv.discountAmount,
      totalAmount: isVoid ? 0 : inv.totalAmount,
      paidAmount: paid,
      remainingAmount: remaining,
      statusLabel: PAYMENT_STATUS_LABEL[inv.paymentStatus] || inv.paymentStatus,
      statusTone: tone,
      items: inv.items.map((it) => ({
        productId: it.productId,
        productName: it.productName,
        businessLineKey: it.businessLineKey,
        businessLineName: it.businessLineName,
        qty: it.qty,
        unitPrice: it.unitPrice,
        subtotal: it.subtotal,
      })),
    });
  }

  // 2. Sales Order yang belum memiliki Faktur & Invoice
  for (const so of salesOrders) {
    if (invoicedSoIds.has(so.id) || so.linkedInvoiceNumber) continue;

    const isCancelled = so.status === 'cancelled';
    const statusLabel =
      so.status === 'confirmed'
        ? 'Confirmed (Belum Invoice)'
        : so.status === 'cancelled'
          ? 'Dibatalkan'
          : so.status === 'completed'
            ? 'Selesai'
            : 'Pending SO';
    const tone: UnifiedSalesRow['statusTone'] = isCancelled
      ? 'danger'
      : so.status === 'confirmed'
        ? 'info'
        : 'warning';

    rows.push({
      id: `so-${so.id}`,
      sourceType: 'so_pending',
      sourceLabel: 'Sales Order',
      date: so.soDate,
      refNumber: so.soNumber,
      customerName: so.customerName,
      customerCode: so.customerCode,
      businessLineKey: so.businessLineKey,
      businessLineName: so.businessLineName,
      partnerCode: so.partnerCode,
      partnerName: so.partnerName,
      partnerLabel: so.partnerCode
        ? `${so.partnerCode}${so.partnerName ? ` · ${so.partnerName}` : ''}`
        : '-',
      subtotalAmount: so.subtotalAmount,
      discountAmount: so.discountAmount,
      totalAmount: isCancelled ? 0 : so.totalAmount,
      paidAmount: 0,
      remainingAmount: isCancelled ? 0 : so.totalAmount,
      statusLabel,
      statusTone: tone,
      items: so.items.map((it) => ({
        productId: it.productId,
        productName: it.productName,
        businessLineKey: it.businessLineKey,
        businessLineName: it.businessLineName,
        qty: it.qty,
        unitPrice: it.unitPrice,
        subtotal: it.subtotal,
      })),
    });
  }

  // 3. Order Etalase langsung yang belum tercatat di SalesInvoice
  for (const ord of orders) {
    if (invoicedOrderIds.has(ord.id)) continue;
    if (invoicedNumbers.has(ord.invoiceNumber.trim().toUpperCase())) continue;

    const isCancelled = ord.orderStatus === 'dibatalkan';
    const isPaid = ord.paymentStatus === 'paid';
    const paidAmount = isPaid ? ord.totalAmount : 0;
    const remainingAmount = isCancelled ? 0 : Math.max(0, ord.totalAmount - paidAmount);

    rows.push({
      id: `ord-${ord.id}`,
      sourceType: 'storefront',
      sourceLabel: 'Order Etalase',
      date: ord.createdAt.slice(0, 10),
      refNumber: ord.invoiceNumber,
      customerName: ord.clientName,
      businessLineKey: ord.businessLineKey,
      businessLineName: ord.businessLineName,
      partnerCode: ord.partnerCode,
      partnerName: ord.partnerName,
      partnerLabel: ord.partnerCode
        ? `${ord.partnerCode}${ord.partnerName ? ` · ${ord.partnerName}` : ''}`
        : '-',
      subtotalAmount: ord.totalAmount + (ord.discountAmount || 0),
      discountAmount: ord.discountAmount || 0,
      totalAmount: isCancelled ? 0 : ord.totalAmount,
      paidAmount,
      remainingAmount,
      statusLabel: isCancelled
        ? 'Dibatalkan'
        : PAYMENT_STATUS_LABEL[ord.paymentStatus] || ord.paymentStatus,
      statusTone: isCancelled ? 'danger' : isPaid ? 'success' : 'warning',
      items: [
        {
          productId: ord.productId,
          productName: ord.productName,
          businessLineKey: ord.businessLineKey,
          businessLineName: ord.businessLineName,
          qty: ord.quantity,
          unitPrice: ord.unitPrice,
          subtotal: ord.totalAmount,
        },
      ],
    });
  }

  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export interface SalesRowBusinessLineAllocation {
  businessLineKey: BusinessLineKey;
  businessLineName: string;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  productNames: string[];
}

export function getJakartaToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

export function allocateAmountByWeights(total: number, weights: number[]): number[] {
  const count = weights.length;
  if (count === 0) return [];
  if (count === 1) return [total];

  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (weightSum <= 0) {
    const base = Math.floor(total / count);
    const rem = total - base * count;
    return weights.map((_, idx) => base + (idx === count - 1 ? rem : 0));
  }

  // Allocate using largest share last so rounding remainder doesn't distort small items
  let largestIdx = 0;
  for (let i = 1; i < count; i += 1) {
    if (weights[i] > weights[largestIdx]) largestIdx = i;
  }

  const out = new Array<number>(count).fill(0);
  let allocated = 0;
  for (let i = 0; i < count; i += 1) {
    if (i === largestIdx) continue;
    const part = Math.round((total * weights[i]) / weightSum);
    out[i] = part;
    allocated += part;
  }
  out[largestIdx] = total - allocated;
  return out;
}

export function allocateSalesRowByBusinessLine(
  row: UnifiedSalesRow,
): SalesRowBusinessLineAllocation[] {
  if (!row.items || row.items.length === 0) {
    return [
      {
        businessLineKey: row.businessLineKey,
        businessLineName: row.businessLineName,
        subtotalAmount: row.subtotalAmount,
        discountAmount: row.discountAmount,
        totalAmount: row.totalAmount,
        paidAmount: row.paidAmount,
        remainingAmount: row.remainingAmount,
        productNames: [],
      },
    ];
  }

  const grouped = new Map<
    BusinessLineKey,
    {
      businessLineKey: BusinessLineKey;
      businessLineName: string;
      itemSubtotal: number;
      productNames: string[];
    }
  >();

  for (const it of row.items) {
    const key = it.businessLineKey || row.businessLineKey;
    const name = it.businessLineName || row.businessLineName;
    const itemSub = Math.max(0, it.subtotal ?? it.qty * it.unitPrice);
    const existing = grouped.get(key) ?? {
      businessLineKey: key,
      businessLineName: name,
      itemSubtotal: 0,
      productNames: [],
    };
    existing.itemSubtotal += itemSub;
    if (it.productName && !existing.productNames.includes(it.productName)) {
      existing.productNames.push(it.productName);
    }
    grouped.set(key, existing);
  }

  const groups = Array.from(grouped.values());
  if (groups.length === 1) {
    return [
      {
        businessLineKey: groups[0].businessLineKey,
        businessLineName: groups[0].businessLineName,
        subtotalAmount: row.subtotalAmount,
        discountAmount: row.discountAmount,
        totalAmount: row.totalAmount,
        paidAmount: row.paidAmount,
        remainingAmount: row.remainingAmount,
        productNames: groups[0].productNames,
      },
    ];
  }

  const weights = groups.map((g) => g.itemSubtotal);
  const subtotals = allocateAmountByWeights(row.subtotalAmount, weights);
  const discounts = allocateAmountByWeights(row.discountAmount, weights);
  const totals = allocateAmountByWeights(row.totalAmount, weights);
  const paids = allocateAmountByWeights(row.paidAmount, weights);

  return groups.map((g, idx) => {
    const totalAmt = totals[idx];
    const paidAmt = Math.min(totalAmt, Math.max(0, paids[idx]));
    return {
      businessLineKey: g.businessLineKey,
      businessLineName: g.businessLineName,
      subtotalAmount: subtotals[idx],
      discountAmount: discounts[idx],
      totalAmount: totalAmt,
      paidAmount: paidAmt,
      remainingAmount: Math.max(0, totalAmt - paidAmt),
      productNames: g.productNames,
    };
  });
}
