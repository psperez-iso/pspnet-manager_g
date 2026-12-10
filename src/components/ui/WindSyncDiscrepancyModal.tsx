import React, { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, X } from 'lucide-react';
import { db } from '../../storage/db';
import {
  auditAndReconcileWindFarmsOnStartup,
  detectWindFarmSyncDiscrepancies,
  resolveWindFarmDiscrepancy,
  type WindFarmSyncDiscrepancy,
} from '../../storage/repositories/windFarmSyncHelper';
import { useAppContext } from '../../app/AppContext';

export const WindSyncDiscrepancyModal: React.FC = () => {
  const { ready, readOnly } = useAppContext();
  const startupDoneRef = useRef(false);
  const [startupReady, setStartupReady] = useState(false);
  const [dismissedSignature, setDismissedSignature] = useState<string>('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || startupDoneRef.current) return;
    startupDoneRef.current = true;
    void auditAndReconcileWindFarmsOnStartup(db).finally(() => {
      setStartupReady(true);
    });
  }, [ready]);

  const liveDiscrepancies = useLiveQuery(
    async (): Promise<WindFarmSyncDiscrepancy[]> => {
      if (!startupReady || readOnly) return [];
      return detectWindFarmSyncDiscrepancies(db);
    },
    [startupReady, readOnly],
    [] as WindFarmSyncDiscrepancy[]
  );

  if (liveDiscrepancies.length === 0) return null;

  const currentSignature = liveDiscrepancies
    .map((d) => `${d.installationId}:${d.reasons.join(';')}`)
    .join('||');

  if (dismissedSignature === currentSignature) return null;

  const handleResolve = async (
    instId: string,
    winner: 'installation' | 'turbines'
  ) => {
    setResolvingId(instId);
    try {
      await resolveWindFarmDiscrepancy(instId, winner, db);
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
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-amber-500/40 bg-white p-6 shadow-2xl dark:bg-[#111921]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-amber-500/15 p-2 text-amber-500">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Discrepancia detectada entre Instalaciones y Aerogeneradores
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Elige qué información debe prevalecer para dejar ambos apartados 100 % sincronizados.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedSignature(currentSignature)}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Posponer aviso"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          {liveDiscrepancies.map((item) => (
            <div
              key={item.installationId}
              className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.06] p-4"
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
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
                  <span className="block text-[10px] font-bold text-emerald-600 uppercase dark:text-emerald-400">
                    En Ficha de Instalación
                  </span>
                  <span className="mt-0.5 block text-[11px] text-slate-700 dark:text-slate-200">
                    {item.installationSummary}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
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

        <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            Al corregir todos los parques, esta ventana se cerrará automáticamente.
          </span>
          <button
            type="button"
            onClick={() => setDismissedSignature(currentSignature)}
            className="rounded-xl border border-slate-300 px-4 py-1.5 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
          >
            Revisar más tarde
          </button>
        </div>
      </div>
    </div>
  );
};
