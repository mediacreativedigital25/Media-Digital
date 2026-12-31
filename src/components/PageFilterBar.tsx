import type { ReactNode } from 'react';
import { Calendar, Search } from 'lucide-react';

interface PageFilterBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  dateFrom?: string;
  dateTo?: string;
  onDateFromChange?: (value: string) => void;
  onDateToChange?: (value: string) => void;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  filters?: ReactNode;
  topRight?: ReactNode;
}

export function PageFilterBar({
  searchQuery,
  onSearchChange,
  searchPlaceholder,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  pageSize,
  onPageSizeChange,
  filters,
  topRight,
}: PageFilterBarProps) {
  const showDateRow = Boolean(onDateFromChange && onDateToChange) || Boolean(topRight);

  return (
    <div className="space-y-3 rounded-xl border border-[#E6E8EC] bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      {showDateRow && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {onDateFromChange && onDateToChange ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <span>Rentang Tanggal</span>
              </span>
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                <span className="text-[11px] text-slate-400">Dari</span>
                <input
                  type="date"
                  value={dateFrom || ''}
                  onChange={(e) => onDateFromChange(e.target.value)}
                  className="font-mono-tabular bg-transparent text-xs text-[#1D2129] focus:outline-none dark:text-slate-100"
                />
              </div>
              <span className="text-slate-400">-</span>
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC] bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
                <span className="text-[11px] text-slate-400">Sampai</span>
                <input
                  type="date"
                  value={dateTo || ''}
                  onChange={(e) => onDateToChange(e.target.value)}
                  className="font-mono-tabular bg-transparent text-xs text-[#1D2129] focus:outline-none dark:text-slate-100"
                />
              </div>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    onDateFromChange('');
                    onDateToChange('');
                  }}
                  className="rounded-md px-2 py-1 text-[11px] font-medium text-[#1677FF] hover:bg-[#E6F4FF] dark:hover:bg-slate-800"
                >
                  Reset
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          {topRight}
        </div>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-lg border border-[#E6E8EC] bg-white py-2 pl-9 pr-3 text-xs text-[#1D2129] placeholder:text-slate-400 focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {filters}
          {typeof pageSize === 'number' && onPageSizeChange && (
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label="Jumlah baris per halaman"
              className="rounded-lg border border-[#E6E8EC] bg-white px-3 py-2 text-xs font-medium text-[#1D2129] focus:border-[#1677FF] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value={10}>Tampilkan 10</option>
              <option value={25}>Tampilkan 25</option>
              <option value={50}>Tampilkan 50</option>
            </select>
          )}
        </div>
      </div>
    </div>
  );
}
