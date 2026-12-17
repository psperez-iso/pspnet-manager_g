import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FolderSync,
  X,
} from 'lucide-react';
import { db } from '../../storage/db';
import {
  exportSnapshotDirectlyToLinkedFolder,
  getLinkedDirectoryHandle,
} from '../../storage/localFolderSync';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import {
  detectWindFarmSyncDiscrepancies,
  resolveWindFarmDiscrepancy,
  type WindFarmSyncDiscrepancy,
} from '../../storage/repositories/windFarmSyncHelper';
import { getSpainFileTimestamp } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export const WindSyncDiscrepancyModal: React.FC = () => {
  const { ready, readOnly, refreshSettings } = useAppContext();
  const [dismissedSignature, setDismissedSignature] = useState<string>('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [autoSaveJsonAfterApply, setAutoSaveJsonAfterApply] = useState(true);
  const [linkedFolderName, setLinkedFolderName] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    void getLinkedDirectoryHandle().then((h) => {
      setLinkedFolderName(h ? h.name : null);
    });
  }, [ready]);

  const liveDiscrepancies = useLiveQuery(
    async (): Promise<WindFarmSyncDiscrepancy[]> => {
      if (!ready || readOnly) return [];
      return detectWindFarmSyncDiscrepancies(db);
    },
    [ready, readOnly],
    [] as WindFarmSyncDiscrepancy[]
  );

  if (liveDiscrepancies.length === 0) return null;

  const currentSignature = liveDiscrepancies
    .map((d) => `${d.installationId}:${d.reasons.join(';')}`)
    .join('||');

  if (dismissedSignature === currentSignature) return null;

  const persistJsonIfRequested = async () => {
    if (!autoSaveJsonAfterApply) return;
    // Comprobar si aún quedan discrepancias pendientes antes de guardar el JSON (o guardar tras cada aplicación para mantener sincronizado)
    const remaining = await detectWindFarmSyncDiscrepancies(db);
    if (remaining.length > 0) return;

    const handle = await getLinkedDirectoryHandle();
    if (handle) {
      await exportSnapshotDirectlyToLinkedFolder();
    } else {
      const snapshot = await storageMaintenanceRepository.exportFullSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const stamp = getSpainFileTimestamp(true);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PSPnet_Backup_${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    }
    await refreshSettings();
    window.dispatchEvent(new CustomEvent('pspnet-force-sync-recheck'));
  };

  const handleResolve = async (
    instId: string,
    winner: 'installation' | 'turbines'
  ) => {
    setResolvingId(instId);
    setSyncError(null);
    try {
      await resolveWindFarmDiscrepancy(instId, winner, db);
      await persistJsonIfRequested();
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Se aplicó la corrección pero no se pudo guardar el JSON automáticamente.'
      );
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-amber-500/40 bg-white p-6 shadow-2xl dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-amber-500/15 p-2 text-amber-500">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Discrepancia detectada entre Instalaciones y Aerogeneradores
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Elige qué información debe prevalecer para dejar ambos apartados 100 % sincronizados sin alterar tu copia JSON a tus espaldas.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedSignature(currentSignature)}
            className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Posponer aviso"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Check para guardar automáticamente el JSON una vez aplicados los cambios seleccionados */}
        <label className="mt-4 flex cursor-pointer items-center gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] dark:bg-[#182230] px-3.5 py-2.5 text-xs">
          <input
            type="checkbox"
            checked={autoSaveJsonAfterApply}
            onChange={(e) => setAutoSaveJsonAfterApply(e.target.checked)}
            className="h-4 w-4 rounded text-emerald-500"
          />
          <FolderSync className="h-4 w-4 shrink-0 text-emerald-500" />
          <span className="font-semibold text-slate-800 dark:text-slate-100">
            Guardar copia JSON automáticamente al terminar de aplicar los cambios para quedar sincronizado
            {linkedFolderName ? ` (en carpeta «${linkedFolderName}»)` : ' (descarga JSON)'}
          </span>
        </label>

        {syncError && (
          <div className="mt-3 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
            {syncError}
          </div>
        )}

        <div className="mt-4 space-y-3 text-xs">
          {liveDiscrepancies.map((item) => (
            <div
              key={item.installationId}
              className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.06] dark:bg-[#182230] p-4"
            >
              <div className="font-bold text-slate-900 dark:text-white">
                Parque Eólico: «{item.installationName}»
              </div>

              <ul className="list-disc space-y-1 pl-4 text-[11px] text-amber-900 dark:text-amber-200">
                {item.reasons.map((r, idx) => (
                  <li key={idx}>{r}</li>
                ))}
              </ul>

              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-[#223042] dark:bg-[#182230]">
                  <span className="block text-[10px] font-bold text-emerald-600 uppercase dark:text-emerald-400">
                    En Ficha de Instalación
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-700 dark:text-slate-200">
                    {item.installationSummary}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-[#223042] dark:bg-[#182230]">
                  <span className="block text-[10px] font-bold text-sky-600 uppercase dark:text-sky-400">
                    En Apartado Aerogeneradores
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-700 dark:text-slate-200">
                    {item.turbinesTableSummary}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={resolvingId === item.installationId}
                  onClick={() =>
                    void handleResolve(item.installationId, 'installation')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <span>Aplicar datos de Ficha Instalación</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={resolvingId === item.installationId}
                  onClick={() =>
                    void handleResolve(item.installationId, 'turbines')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 font-bold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Aplicar datos de Aerogeneradores</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            Al corregir todos los parques, esta ventana se cerrará{autoSaveJsonAfterApply ? ' y guardará el JSON sincronizado' : ''}.
          </span>
          <button
            type="button"
            onClick={() => setDismissedSignature(currentSignature)}
            className="rounded-xl border border-slate-300 px-4 py-1.5 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
          >
            Revisar más tarde
          </button>
        </div>
      </div>
    </div>
  );
};
