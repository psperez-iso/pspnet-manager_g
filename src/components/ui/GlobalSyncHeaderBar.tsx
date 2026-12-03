import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Settings,
  Upload,
} from 'lucide-react';
import { db } from '../../storage/db';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import {
  compareSnapshotJsonWithLocalDb,
  evaluateGlobalSyncHealth,
  exportSnapshotDirectlyToLinkedFolder,
  type GlobalSyncHealthResult,
} from '../../storage/localFolderSync';
import { formatDateTimeEs } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export const GlobalSyncHeaderBar: React.FC = () => {
  const { settings, refreshSettings, readOnly } = useAppContext();

  const [health, setHealth] = useState<GlobalSyncHealthResult>({
    synced: true,
    reason: 'synced_with_last_export',
    message: 'Comprobando estado de sincronización…',
  });
  const [checking, setChecking] = useState(false);
  const [showDetailsPopover, setShowDetailsPopover] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Escuchar en vivo el conteo de changeLogs para actualizar al instante Verde/Rojo cuando el usuario edite algo
  const changeLogsCount = useLiveQuery(() => db.changeLogs.count(), [], 0);

  const runCheck = useCallback(async (interactive = false) => {
    setChecking(true);
    try {
      const res = await evaluateGlobalSyncHealth(interactive);
      setHealth(res);
      if (interactive) {
        setShowDetailsPopover(true);
      } else if (!res.synced && res.reason === 'newer_json_in_folder') {
        setShowDetailsPopover(true);
      }
    } catch (err) {
      setHealth({
        synced: false,
        reason: 'never_exported',
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo verificar la sincronización.',
      });
    } finally {
      setChecking(false);
    }
  }, []);

  // 1) Revisión automática al abrir el navegador/app y cuando cambien logs o lastBackupAt
  useEffect(() => {
    void runCheck(false);
  }, [runCheck, changeLogsCount, settings?.lastBackupAt]);

  // 2) Revisión periódica automática cada X minutos si está habilitada en Administración
  useEffect(() => {
    const enabled = settings?.autoSyncCheckEnabled ?? true;
    const intervalMin = Math.max(1, settings?.autoSyncIntervalMinutes ?? 5);
    if (!enabled) return;

    const timerId = window.setInterval(() => {
      void runCheck(false);
    }, intervalMin * 60 * 1000);

    return () => window.clearInterval(timerId);
  }, [runCheck, settings?.autoSyncCheckEnabled, settings?.autoSyncIntervalMinutes]);

  const handleImportDetectedNewestJson = async () => {
    if (!health.newerFileComparison) return;
    await storageMaintenanceRepository.importFullSnapshot(
      health.newerFileComparison.rawJsonText
    );
    await refreshSettings();
    setNotice(
      `Importado correctamente «${health.newerFileComparison.fileName}».`
    );
    setShowDetailsPopover(false);
    await runCheck(false);
  };

  const handleManualPickJsonToSync = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const cmp = await compareSnapshotJsonWithLocalDb(file.name, text);
      await storageMaintenanceRepository.importFullSnapshot(cmp.rawJsonText);
      await refreshSettings();
      setNotice(`Aplicación sincronizada con «${file.name}».`);
      setShowDetailsPopover(false);
      await runCheck(false);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Archivo JSON no válido.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveToFolderNow = async () => {
    try {
      const saved = await exportSnapshotDirectlyToLinkedFolder();
      await refreshSettings();
      setNotice(`Guardado «${saved}» en carpeta vinculada.`);
      setShowDetailsPopover(false);
      await runCheck(false);
    } catch (err) {
      setNotice(
        err instanceof Error ? err.message : 'Error al guardar en carpeta.'
      );
    }
  };

  return (
    <div className="relative flex flex-wrap items-center justify-end gap-2">
      {notice && (
        <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          {notice}
        </span>
      )}

      {/* BOTÓN DE SINCRONIZACIÓN: VERDE SI ESTÁ SINCRONIZADO, ROJO SI NO LO ESTÁ */}
      <button
        type="button"
        onClick={() => void runCheck(true)}
        title={health.message}
        className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold shadow-sm transition ${
          health.synced
            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            : 'bg-red-600 text-white hover:bg-red-500'
        }`}
      >
        {checking ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        ) : health.synced ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : (
          <AlertCircle className="h-3.5 w-3.5" />
        )}
        <span>Sincronización</span>
      </button>

      {/* Acción rápida directa al lado si hay un JSON más actual detectado */}
      {!health.synced && health.newerFileComparison && !readOnly && (
        <button
          type="button"
          onClick={() => void handleImportDetectedNewestJson()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-500/25 dark:text-red-200"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Importar JSON más actual</span>
        </button>
      )}

      {/* Desplegable de detalle al pulsar «Sincronización» */}
      {showDetailsPopover && (
        <div className="absolute top-10 right-0 z-50 w-80 rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-2xl dark:border-slate-700 dark:bg-[#131d27]">
          <div className="flex items-start justify-between gap-2">
            <span
              className={`font-bold ${
                health.synced
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {health.synced ? 'App sincronizada y al día' : 'App no sincronizada'}
            </span>
            <button
              type="button"
              onClick={() => setShowDetailsPopover(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              ✕
            </button>
          </div>

          <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
            {health.message}
          </p>

          {health.newerFileComparison && (
            <p className="mt-1 font-mono text-[11px] text-slate-500">
              Fecha JSON: {formatDateTimeEs(health.newerFileComparison.fileExportedAt)}
            </p>
          )}

          <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            {health.newerFileComparison && !readOnly && (
              <button
                type="button"
                onClick={() => void handleImportDetectedNewestJson()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  Importar «{health.newerFileComparison.fileName}»
                </span>
              </button>
            )}

            {health.folderName &&
              health.reason === 'unexported_local_changes' &&
              !readOnly && (
                <button
                  type="button"
                  onClick={() => void handleSaveToFolderNow()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Guardar cambios actuales en carpeta</span>
                </button>
              )}

            {!health.synced && !readOnly && (
              <label className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <Upload className="h-3.5 w-3.5" />
                <span>Seleccionar e importar JSON más actual…</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleManualPickJsonToSync(e)}
                  className="hidden"
                />
              </label>
            )}

            <Link
              to="/administracion"
              onClick={() => setShowDetailsPopover(false)}
              className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              <Settings className="h-3 w-3" />
              <span>Configurar sincronización automática en Administración</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};
