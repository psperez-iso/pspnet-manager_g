import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Database, HardDrive, History, Palette, ShieldAlert } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import {
  formatBytes,
  getBrowserStorageStatus,
  requestPersistentBrowserStorage,
  type BrowserStorageStatus,
} from '../../storage/persistence';
import { settingsRepository } from '../../storage/repositories/settingsRepository';
import { changeLogRepository } from '../../storage/repositories/changeLogRepository';
import { DEFAULT_DB_NAME } from '../../storage/version';
import { formatDateTimeEs } from '../../utils/sanitize';

export const AdminPage: React.FC = () => {
  const { settings, setTheme, updateHoverDelay, refreshSettings, readOnly } = useAppContext();
  const [storageStatus, setStorageStatus] = useState<BrowserStorageStatus | null>(null);
  const [hoverInput, setHoverInput] = useState<number>(settings?.hoverDelayMs ?? 350);
  const [feedback, setFeedback] = useState<string | null>(null);

  const migrations = useLiveQuery(() => settingsRepository.getMigrationHistory(), [], []);
  const recentLogs = useLiveQuery(() => changeLogRepository.listRecent(15), [], []);

  useEffect(() => {
    if (settings) {
      setHoverInput(settings.hoverDelayMs);
    }
  }, [settings]);

  useEffect(() => {
    void getBrowserStorageStatus().then(setStorageStatus);
  }, []);

  const handleRequestPersistence = async () => {
    const granted = await requestPersistentBrowserStorage();
    await settingsRepository.markPersistentStorage(granted);
    await refreshSettings();
    const updatedStatus = await getBrowserStorageStatus();
    setStorageStatus(updatedStatus);
    setFeedback(
      granted
        ? 'El navegador ha concedido almacenamiento persistente para este origen.'
        : 'El navegador no ha concedido persistencia automática (puede depender de permisos o uso del sitio). Recuerda realizar copias de seguridad externas.'
    );
  };

  const handleSaveHover = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateHoverDelay(hoverInput);
      setFeedback('Preferencia de retardo contextual guardada en IndexedDB.');
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo actualizar la preferencia.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Administración
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Estado del motor local IndexedDB, migraciones de esquema, preferencias globales y registro local de operaciones.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {feedback}
        </div>
      )}

      {/* Aviso de naturaleza del almacenamiento local */}
      <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 dark:bg-amber-500/5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="text-sm leading-relaxed text-slate-800 dark:text-slate-200">
            <strong className="font-semibold">Aviso importante sobre almacenamiento en navegador:</strong>{' '}
            IndexedDB está asociado exclusivamente a este perfil del navegador y a este origen web.
            Limpiar los datos del sitio, usar navegación privada o cambiar de navegador/PC hará que los
            datos no estén presentes salvo que exportes e importes una copia de seguridad JSON externa
            (módulo completo de Copias de seguridad en Fase 6).
          </div>
        </div>
      </section>

      {/* Estado técnico de IndexedDB y Preferencias */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Estado de IndexedDB
            </h2>
          </div>

          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Base de datos:</dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-white">
                {DEFAULT_DB_NAME}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Versión de esquema:</dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-white">
                v{settings?.schemaVersion ?? 1}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Uso / Cuota estimada:</dt>
              <dd className="font-mono text-xs text-slate-900 dark:text-white">
                {formatBytes(storageStatus?.usageBytes)} / {formatBytes(storageStatus?.quotaBytes)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Persistencia de navegador:</dt>
              <dd className="font-medium text-slate-900 dark:text-white">
                {storageStatus?.persisted ? 'Concedida' : 'Estándar (no garantizada)'}
              </dd>
            </div>
          </dl>

          {storageStatus?.supported && !storageStatus.persisted && (
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleRequestPersistence()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
            >
              <HardDrive className="h-4 w-4" />
              <span>Solicitar almacenamiento persistente al navegador</span>
            </button>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Preferencias globales y reglas iniciales de color
            </h2>
          </div>

          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-700 dark:text-slate-300">Tema visual</span>
              <div className="inline-flex rounded-xl border border-slate-300 p-1 dark:border-slate-700">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => void setTheme('light')}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    settings?.theme === 'light'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Claro
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => void setTheme('dark')}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    settings?.theme === 'dark'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Oscuro
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveHover} className="flex items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="hover-delay"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Retardo para ficha contextual en esquemas (ms)
                </label>
                <input
                  id="hover-delay"
                  type="number"
                  min={0}
                  max={3000}
                  step={50}
                  disabled={readOnly}
                  value={hoverInput}
                  onChange={(e) => setHoverInput(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={readOnly}
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                Guardar
              </button>
            </form>

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Reglas iniciales de color por rango CIDR (edición completa en Fase 3):
              </p>
              <div className="mt-2 space-y-1.5">
                {settings?.subnetColorRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs dark:bg-slate-900/70"
                  >
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {rule.cidr}
                    </span>
                    <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400">
                      <span
                        className="h-3 w-3 rounded-full border border-black/10"
                        style={{ backgroundColor: rule.colorHex }}
                      />
                      {rule.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Migraciones aplicadas */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Historial de migraciones de datos
        </h2>
        <div className="mt-3 space-y-2">
          {migrations.map((m) => (
            <div
              key={m.version}
              className="flex flex-col justify-between gap-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/50"
            >
              <div>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  Esquema v{m.version}
                </span>{' '}
                — <span className="text-slate-700 dark:text-slate-300">{m.description}</span>
              </div>
              <span className="text-slate-500 dark:text-slate-400">
                {formatDateTimeEs(m.appliedAt)} (app v{m.appVersion})
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Registro local de operaciones */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Registro local de operaciones recientes
            </h2>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Trazabilidad local individual (no constituye auditoría independiente multiusuario)
          </span>
        </div>

        {recentLogs.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            Sin operaciones registradas.
          </p>
        ) : (
          <div className="mt-4 space-y-2">
            {recentLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col justify-between gap-1 rounded-lg border border-slate-200/70 px-3.5 py-2 text-xs sm:flex-row sm:items-center dark:border-slate-800/80"
              >
                <span className="text-slate-800 dark:text-slate-200">{log.summary}</span>
                <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {formatDateTimeEs(log.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
