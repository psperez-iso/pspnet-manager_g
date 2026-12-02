import React, { useEffect, useState } from 'react';
import { Undo2, X } from 'lucide-react';
import {
  deletionUndoManager,
  type ReversibleDeletionEntry,
} from '../../storage/repositories/deletionUndoService';

export const DeletionUndoBanner: React.FC = () => {
  const [latest, setLatest] = useState<ReversibleDeletionEntry | null>(
    deletionUndoManager.getLatest()
  );
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    return deletionUndoManager.subscribe(() => {
      setLatest(deletionUndoManager.getLatest());
    });
  }, []);

  if (!latest) return null;

  const handleUndo = async () => {
    setRestoring(true);
    try {
      await deletionUndoManager.undoLatest();
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      role="status"
      className="fixed bottom-4 right-4 z-50 flex max-w-md items-center gap-3 rounded-2xl border border-emerald-500/40 bg-slate-900 px-4 py-3 text-xs text-white shadow-2xl dark:border-emerald-400/40 dark:bg-[#15202b]"
    >
      <div className="min-w-0 flex-1">
        <span className="block font-semibold text-emerald-400">
          Elemento eliminado
        </span>
        <span className="block truncate text-slate-200">{latest.label}</span>
      </div>

      <button
        type="button"
        disabled={restoring}
        onClick={() => void handleUndo()}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
      >
        <Undo2 className="h-3.5 w-3.5" />
        <span>Deshacer borrado</span>
      </button>

      <button
        type="button"
        onClick={() => deletionUndoManager.clear()}
        aria-label="Ocultar aviso de deshacer"
        className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
