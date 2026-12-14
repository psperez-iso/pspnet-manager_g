import React, { useEffect, useState } from 'react';
import { CheckCircle2, Undo2, X } from 'lucide-react';
import {
  deletionUndoManager,
  type ReversibleDeletionEntry,
} from '../../storage/repositories/deletionUndoService';

/**
 * Aviso emergente flotante centrado en la parte superior de deshacer borrado:
 * mantiene la misma posición y estética superior centrada que FloatingTopNotice,
 * comienza a desvanecerse suavemente a los 3,9 s y desaparece a los 5 segundos
 * (quedando disponible en la cola de Administración).
 */
export const DeletionUndoBanner: React.FC = () => {
  const [toastEntry, setToastEntry] = useState<ReversibleDeletionEntry | null>(
    deletionUndoManager.getActiveToastEntry()
  );
  const [fadingOut, setFadingOut] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  useEffect(() => {
    return deletionUndoManager.subscribe(() => {
      setToastEntry(deletionUndoManager.getActiveToastEntry());
      setFadingOut(false);
    });
  }, []);

  useEffect(() => {
    if (!toastEntry) return;
    setFadingOut(false);

    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, 3900);

    const hideTimer = window.setTimeout(() => {
      deletionUndoManager.dismissToastOnly();
    }, 5000);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [toastEntry?.id]);

  if (!toastEntry) return null;

  const handleUndo = async () => {
    setRestoring(true);
    setUndoError(null);
    try {
      await deletionUndoManager.undoById(toastEntry.id);
    } catch (err) {
      setUndoError(
        err instanceof Error
          ? err.message
          : 'No se pudo restaurar el elemento eliminado.'
      );
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="pointer-events-none fixed top-4 right-4 left-4 z-[116] flex justify-center">
      <div
        role="status"
        className={`pointer-events-auto flex max-w-2xl items-center justify-between gap-3 rounded-xl border border-emerald-500/45 bg-white/95 px-4 py-2.5 text-xs font-semibold text-emerald-900 shadow-2xl backdrop-blur-md transition-all duration-1000 dark:border-emerald-500/40 dark:bg-[#121a24] dark:text-emerald-200 ${
          fadingOut ? '-translate-y-1 opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="rounded-lg bg-emerald-500/15 p-1">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          </span>
          <div className="min-w-0">
            <span className="block font-bold text-emerald-700 dark:text-emerald-300">
              Elemento eliminado (disponible en Administración)
            </span>
            <span className="block truncate text-slate-700 dark:text-slate-200">
              {toastEntry.label}
            </span>
            {undoError && (
              <span className="mt-0.5 block text-[11px] font-semibold text-red-600 dark:text-red-400">
                {undoError}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={restoring}
            onClick={() => void handleUndo()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Deshacer</span>
          </button>

          <button
            type="button"
            onClick={() => deletionUndoManager.dismissToastOnly()}
            aria-label="Ocultar aviso"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-[#182230] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
