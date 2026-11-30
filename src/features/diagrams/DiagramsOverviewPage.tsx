import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Network } from 'lucide-react';
import { db } from '../../storage/db';
import { formatDateTimeEs } from '../../utils/sanitize';

export const DiagramsOverviewPage: React.FC = () => {
  const diagrams = useLiveQuery(() => db.diagrams.toArray(), [], []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Esquemas de red
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Registro de esquemas principales en IndexedDB. El editor visual interactivo con React Flow se incorpora en la Fase 4.
        </p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Esquemas inicializados ({diagrams.length})
        </h2>

        {diagrams.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            No existen esquemas aún. Al dar de alta una instalación se genera automáticamente su esquema principal asociado.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {diagrams.map((diag) => (
              <div
                key={diag.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div className="flex items-center gap-3">
                  <Network className="h-4 w-4 text-emerald-500" />
                  <div>
                    <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                      {diag.name}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      ID: {diag.id.slice(0, 8)}… · Zoom inicial {diag.viewport.zoom}x
                    </span>
                  </div>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {formatDateTimeEs(diag.updatedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
