import React, { useEffect, useMemo, useState } from 'react';
import { Lock, X } from 'lucide-react';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import {
  formatCanonicalTurbineCode,
  parseTurbineSelectionList,
} from '../../storage/repositories/windFarmSyncHelper';

interface TurbineChecklistPickerModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  totalTurbineCount: number;
  existingTurbineCodes?: string[];
  selectedListString: string;
  /** Lista de aeros bloqueados por estar ya marcados en el modo opuesto (ej. Manual al elegir Auto, o Auto al elegir Manual) */
  lockedListString?: string;
  lockedReasonLabel?: string;
  onAccept: (nextSelectedListString: string) => void;
  onClose: () => void;
}

export const TurbineChecklistPickerModal: React.FC<
  TurbineChecklistPickerModalProps
> = ({
  open,
  title,
  subtitle,
  totalTurbineCount,
  existingTurbineCodes = [],
  selectedListString,
  lockedListString = '',
  lockedReasonLabel = 'Ocupado',
  onAccept,
  onClose,
}) => {
  const allTurbineCodes = useMemo(() => {
    const count = Math.max(
      existingTurbineCodes.length,
      totalTurbineCount > 0 ? totalTurbineCount : 25
    );
    const result: string[] = [...existingTurbineCodes];
    const upperSeen = new Set(result.map((c) => c.trim().toUpperCase()));
    let seq = 1;
    while (result.length < count && seq <= 1500) {
      const candidate = formatCanonicalTurbineCode(seq, count);
      if (!upperSeen.has(candidate.toUpperCase())) {
        upperSeen.add(candidate.toUpperCase());
        result.push(candidate);
      }
      seq += 1;
    }
    return result.sort((a, b) =>
      a.localeCompare(b, 'es', { numeric: true })
    );
  }, [existingTurbineCodes, totalTurbineCount]);

  const lockedUpperSet = useMemo(
    () =>
      new Set(
        parseTurbineSelectionList(lockedListString).map((s) => s.toUpperCase())
      ),
    [lockedListString]
  );

  const [checkedUpper, setCheckedUpper] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    const init = new Set(
      parseTurbineSelectionList(selectedListString)
        .map((s) => s.toUpperCase())
        .filter((u) => !lockedUpperSet.has(u))
    );
    setCheckedUpper(init);
  }, [open, selectedListString, lockedUpperSet]);

  if (!open) return null;

  const toggleCode = (code: string) => {
    const up = code.toUpperCase();
    if (lockedUpperSet.has(up)) return;
    setCheckedUpper((prev) => {
      const next = new Set(prev);
      if (next.has(up)) next.delete(up);
      else next.add(up);
      return next;
    });
  };

  const handleSelectAllFree = () => {
    const next = new Set<string>();
    for (const c of allTurbineCodes) {
      const up = c.toUpperCase();
      if (!lockedUpperSet.has(up)) next.add(up);
    }
    setCheckedUpper(next);
  };

  const handleAccept = () => {
    const chosen = allTurbineCodes.filter((c) =>
      checkedUpper.has(c.toUpperCase())
    );
    onAccept(chosen.join(', '));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-500">
              {renderIconBySpec('wind_turbine', 'h-5 w-5')}
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {title}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Seleccionados en este modo: <strong>{checkedUpper.size}</strong> de{' '}
            {allTurbineCodes.length} aerogeneradores
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSelectAllFree}
              className="font-semibold text-emerald-600 underline dark:text-emerald-400"
            >
              Marcar disponibles
            </button>
            <button
              type="button"
              onClick={() => setCheckedUpper(new Set())}
              className="text-slate-500 dark:text-slate-400 underline"
            >
              Desmarcar todos
            </button>
          </div>
        </div>

        <div className="mt-3 grid max-h-[46vh] grid-cols-3 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-5 dark:border-[#223042] dark:bg-[#182230]">
          {allTurbineCodes.map((code) => {
            const up = code.toUpperCase();
            const isLocked = lockedUpperSet.has(up);
            const isChecked = isLocked || checkedUpper.has(up);

            return (
              <label
                key={code}
                title={
                  isLocked
                    ? `Bloqueado porque ya está asignado en ${lockedReasonLabel}`
                    : `Seleccionar ${code}`
                }
                className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-xs transition ${
                  isLocked
                    ? 'cursor-not-allowed border-slate-300 bg-slate-200/70 text-slate-400 opacity-65 dark:border-[#2a3a4e] dark:bg-[#212e40] dark:text-slate-500'
                    : isChecked
                      ? 'cursor-pointer border-emerald-500 bg-emerald-500/15 font-bold text-emerald-800 dark:text-emerald-200'
                      : 'cursor-pointer border-slate-200 bg-white text-slate-700 hover:border-emerald-400 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={isLocked}
                    checked={isChecked}
                    onChange={() => toggleCode(code)}
                    className="h-3.5 w-3.5 rounded text-emerald-500 disabled:opacity-50"
                  />
                  <span className="font-mono">{code}</span>
                </div>
                {isLocked && <Lock className="h-3 w-3 shrink-0 text-amber-500" />}
              </label>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleAccept}
            className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            Aceptar selección ({checkedUpper.size})
          </button>
        </div>
      </div>
    </div>
  );
};
