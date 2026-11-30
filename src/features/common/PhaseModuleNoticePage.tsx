import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Layers } from 'lucide-react';
import { db } from '../../storage/db';

interface PhaseModuleNoticePageProps {
  title: string;
  subtitle: string;
  targetPhase: string;
  scopePoints: string[];
}

export const PhaseModuleNoticePage: React.FC<PhaseModuleNoticePageProps> = ({
  title,
  subtitle,
  targetPhase,
  scopePoints,
}) => {
  const counts = useLiveQuery(
    async () => {
      const [devices, interfaces, ips, networks, templates, sessions] = await Promise.all([
        db.devices.count(),
        db.interfaces.count(),
        db.ipAddresses.count(),
        db.networks.count(),
        db.importTemplates.count(),
        db.diagnosticSessions.count(),
      ]);
      return { devices, interfaces, ips, networks, templates, sessions };
    },
    [],
    { devices: 0, interfaces: 0, ips: 0, networks: 0, templates: 0, sessions: 0 }
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          {title}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-600 dark:text-emerald-400">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Almacenes IndexedDB activos · Interfaz prevista en {targetPhase}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Las tablas y claves canónicas ya están creadas en IndexedDB v1 sin controles simulados.
            </p>
          </div>
        </div>

        <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-300">
          {scopePoints.map((pt) => (
            <li key={pt}>{pt}</li>
          ))}
        </ul>

        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-3 lg:grid-cols-6 dark:border-slate-800">
          <div>
            <span className="block text-slate-500 dark:text-slate-400">Dispositivos</span>
            <strong className="text-base text-slate-900 dark:text-white">{counts.devices}</strong>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400">Interfaces</span>
            <strong className="text-base text-slate-900 dark:text-white">{counts.interfaces}</strong>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400">Direcciones IP</span>
            <strong className="text-base text-slate-900 dark:text-white">{counts.ips}</strong>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400">Redes / VLAN</span>
            <strong className="text-base text-slate-900 dark:text-white">{counts.networks}</strong>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400">Plantillas</span>
            <strong className="text-base text-slate-900 dark:text-white">{counts.templates}</strong>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400">Diagnósticos</span>
            <strong className="text-base text-slate-900 dark:text-white">{counts.sessions}</strong>
          </div>
        </div>
      </section>
    </div>
  );
};
