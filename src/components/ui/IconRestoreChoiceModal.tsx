import React from 'react';
import { RotateCcw, X } from 'lucide-react';

interface IconRestoreChoiceModalProps {
  open: boolean;
  sectionTitle: string;
  deletedCount: number;
  onRestoreKeepDeleted: () => void;
  onRestoreIncludingDeleted: () => void;
  onCancel: () => void;
}

/**
 * Pregunta obligatoria al restaurar cualquier sección de iconos:
 * Permite restaurar nombres/estilos/configuración conservando ocultos los iconos eliminados (para poder recuperarlos en otro momento),
 * o restaurar incluyendo también todos los iconos eliminados (tanto del sistema como creados por el usuario).
 */
export const IconRestoreChoiceModal: React.FC<IconRestoreChoiceModalProps> = ({
  open,
  sectionTitle,
  deletedCount,
  onRestoreKeepDeleted,
  onRestoreIncludingDeleted,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-amber-500/15 p-2 text-amber-500">
              <RotateCcw className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Opciones de Restauración — {sectionTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ¿Quieres incluir también los iconos eliminados en la restauración?
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs text-slate-600 dark:text-slate-300">
          <p>
            Elige si deseas restablecer únicamente la configuración/aspecto de los iconos activos actuales o si deseas recuperar además los{' '}
            <strong>
              {deletedCount} icono(s) eliminado(s)
            </strong>{' '}
            (tanto del sistema como creados por ti):
          </p>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={onRestoreKeepDeleted}
              className="flex flex-col rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-left transition hover:border-emerald-500 hover:bg-emerald-500/10 dark:border-[#2a3a4e] dark:bg-[#182230]"
            >
              <span className="font-bold text-slate-900 dark:text-white">
                1. Restaurar configuración SIN recuperar iconos eliminados
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Restablece nombres, colores o estilos modificados, pero mantiene eliminados los iconos borrados (podrás recuperarlos más adelante cuando quieras).
              </span>
            </button>

            <button
              type="button"
              onClick={onRestoreIncludingDeleted}
              className="flex flex-col rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-4 py-3 text-left transition hover:bg-emerald-500/25"
            >
              <span className="font-bold text-emerald-950 dark:text-emerald-200">
                2. Restaurar incluyendo los iconos eliminados ({deletedCount})
              </span>
              <span className="mt-0.5 text-[11px] text-emerald-900/80 dark:text-emerald-300/80">
                Restablece la configuración por defecto y vuelve a incorporar tanto los iconos del sistema eliminados como los iconos manuales borrados.
              </span>
            </button>
          </div>
        </div>

        <div className="mt-5 flex justify-end border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-300 px-4 py-1.5 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
};
