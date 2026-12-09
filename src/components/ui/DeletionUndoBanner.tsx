import React, { useEffect, useState } from 'react';
import { Undo2, X } from 'lucide-react';
import {
  deletionUndoManager,
  type ReversibleDeletionEntry,
} from '../../storage/repositories/deletionUndoService';

/**
 * Aviso flotante de deshacer borrado: empieza a desvanecerse suavemente a los 4 s
 * y desaparece por completo a los 5 segundos (quedando disponible en Administración).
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
    <div
      role="status"
      className={`fixed right-4 bottom-4 z-50 flex max-w-md items-center gap-3 rounded-2xl border border-emerald-500/40 bg-slate-900 px-4 py-3 text-xs text-white shadow-2xl transition-opacity duration-1000 dark:border-emerald-400/40 dark:bg-[#15202b] ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <div className="min-w-0 flex-1">
        <span className="block font-semibold text-emerald-400">
          Elemento eliminado (disponible en Administración)
        </span>
        <span className="block truncate text-slate-200">{toastEntry.label}</span>
        {undoError && (
          <span className="mt-1 block text-[11px] font-semibold text-red-400">
            {undoError}
          </span>
        )}
      </div>

      <button
        type="button"
        disabled={restoring}
        onClick={() => void handleUndo()}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
      >
        <Undo2 className="h-3.5 w-3.5" />
        <span>Deshacer</span>
      </button>

      <button
        type="button"
        onClick={() => deletionUndoManager.dismissToastOnly()}
        aria-label="Ocultar aviso"
        className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
