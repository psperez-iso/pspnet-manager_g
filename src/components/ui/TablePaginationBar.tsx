import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface TablePaginationBarProps {
  totalItems: number;
  page: number;
  pageSize: number;
  itemNoun: string;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}

export const TablePaginationBar: React.FC<TablePaginationBarProps> = ({
  totalItems,
  page,
  pageSize,
  itemNoun,
  onPageChange,
  onPageSizeChange,
}) => {
  if (totalItems === 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(totalItems, startIdx + pageSize);

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3.5 text-xs dark:border-[#223042]">
      <div className="text-slate-600 dark:text-slate-300">
        Mostrando{' '}
        <strong className="font-mono text-slate-900 dark:text-white">
          {startIdx + 1}–{endIdx}
        </strong>{' '}
        de{' '}
        <strong className="font-mono text-slate-900 dark:text-white">
          {totalItems}
        </strong>{' '}
        {itemNoun}
        {totalPages > 1 && (
          <span className="ml-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
            (Pág. {safePage}/{totalPages})
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Filas:</span>
          <select
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value));
              onPageChange(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-bold text-slate-800 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          >
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={250}>250</option>
          </select>
        </label>

        {totalPages > 1 && (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
            >
              <span>Siguiente</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
