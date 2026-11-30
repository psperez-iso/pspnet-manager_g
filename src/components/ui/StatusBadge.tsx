import React from 'react';
import {
  VALIDATION_STATUS_LABELS,
  type ValidationStatus,
} from '../../domain/models/catalogs';

const STATUS_STYLES: Record<ValidationStatus, string> = {
  in_preparation:
    'bg-slate-500/15 text-slate-700 border-slate-400/30 dark:text-slate-300',
  pending_review:
    'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300',
  in_review:
    'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:text-sky-300',
  pending_validation:
    'bg-purple-500/15 text-purple-700 border-purple-500/30 dark:text-purple-300',
  validated:
    'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300',
  obsolete:
    'bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300',
};

export const StatusBadge: React.FC<{ status: ValidationStatus }> = ({ status }) => {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {VALIDATION_STATUS_LABELS[status]}
    </span>
  );
};
