import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { generateId } from '../../utils/id';
import { sanitizeCustomFields } from '../../utils/sanitize';

export interface CustomFieldRow {
  id: string;
  key: string;
  value: string;
}

export function recordToCustomFieldRows(
  record: Record<string, string> | undefined
): CustomFieldRow[] {
  if (!record) return [];
  return Object.entries(record).map(([key, value]) => ({
    id: generateId(),
    key,
    value,
  }));
}

export function customFieldRowsToRecord(
  rows: CustomFieldRow[]
): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const row of rows) {
    if (row.key.trim().length > 0) {
      raw[row.key] = row.value;
    }
  }
  return sanitizeCustomFields(raw);
}

interface CustomFieldsEditorProps {
  rows: CustomFieldRow[];
  onChange: (nextRows: CustomFieldRow[]) => void;
  disabled?: boolean;
  helperText?: string;
}

export const CustomFieldsEditor: React.FC<CustomFieldsEditorProps> = ({
  rows,
  onChange,
  disabled = false,
  helperText = 'Añade atributos adicionales específicos (ej. Firmware, Rack U, Código KKS, Potencia MW).',
}) => {
  const handleAddRow = () => {
    onChange([...rows, { id: generateId(), key: '', value: '' }]);
  };

  const handleUpdateRow = (
    id: string,
    field: 'key' | 'value',
    nextVal: string
  ) => {
    onChange(
      rows.map((r) => (r.id === id ? { ...r, [field]: nextVal } : r))
    );
  };

  const handleRemoveRow = (id: string) => {
    onChange(rows.filter((r) => r.id !== id));
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
            Campos ampliables personalizados
          </span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
            {helperText}
          </span>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={handleAddRow}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Añadir campo</span>
        </button>
      </div>

      {rows.length > 0 && (
        <div className="mt-3 space-y-2">
          {rows.map((row, idx) => (
            <div key={row.id} className="flex items-center gap-2">
              <input
                type="text"
                disabled={disabled}
                value={row.key}
                onChange={(e) => handleUpdateRow(row.id, 'key', e.target.value)}
                placeholder={`Nombre del campo #${idx + 1}`}
                aria-label={`Nombre del campo personalizado ${idx + 1}`}
                className="w-2/5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <input
                type="text"
                disabled={disabled}
                value={row.value}
                onChange={(e) => handleUpdateRow(row.id, 'value', e.target.value)}
                placeholder="Valor"
                aria-label={`Valor del campo personalizado ${idx + 1}`}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleRemoveRow(row.id)}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-red-500/10 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                aria-label={`Quitar campo personalizado ${idx + 1}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
