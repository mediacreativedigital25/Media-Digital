export const CHART_COLORS = [
  '#1677FF',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#F97316',
  '#64748B',
];

export function formatCompactRupiah(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt`;
  }
  if (abs >= 1_000) {
    return `${sign}${(abs / 1_000).toFixed(0)}rb`;
  }
  return `${sign}${abs}`;
}

export function truncateChartLabel(label: string, maxLen = 18): string {
  const clean = (label || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export const TOOLTIP_CONTENT_STYLE = {
  borderRadius: '10px',
  border: '1px solid #E2E8F0',
  backgroundColor: '#FFFFFF',
  fontSize: '12px',
  boxShadow: '0 8px 24px -8px rgba(15, 23, 42, 0.14)',
};
