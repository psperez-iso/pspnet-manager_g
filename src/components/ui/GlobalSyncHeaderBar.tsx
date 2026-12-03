import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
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
    discrepancyLines: [],
    availableFolderFiles: [],
  });
  const [selectedFolderFileName, setSelectedFolderFileName] =
    useState<string>('');
  const [checking, setChecking] = useState(false);
  const [showDetailsPopover, setShowDetailsPopover] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const changeLogsCount = useLiveQuery(() => db.changeLogs.count(), [], 0);

  const runCheck = useCallback(async (interactive = false) => {
    setChecking(true);
    try {
      const res = await evaluateGlobalSyncHealth(interactive);
      setHealth(res);
      if (res.availableFolderFiles.length > 0) {
        // Preseleccionar por defecto el JSON más reciente (índice 0)
        setSelectedFolderFileName(res.availableFolderFiles[0].fileName);
      }
      if (interactive) {
        setShowDetailsPopover(true);
      }
    } catch (err) {
      setHealth({
        synced: false,
        reason: 'never_exported',
        discrepancyLines: [],
        availableFolderFiles: [],
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo verificar la sincronización.',
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void runCheck(false);
  }, [runCheck, changeLogsCount, settings?.lastBackupAt]);

  useEffect(() => {
    const enabled = settings?.autoSyncCheckEnabled ?? true;
    const intervalMin = Math.max(1, settings?.autoSyncIntervalMinutes ?? 5);
    if (!enabled) return;

    const timerId = window.setInterval(() => {
      void runCheck(false);
    }, intervalMin * 60 * 1000);

    return () => window.clearInterval(timerId);
  }, [runCheck, settings?.autoSyncCheckEnabled, settings?.autoSyncIntervalMinutes]);

  const handleImportSelectedFolderJson = async () => {
    const chosen =
      health.availableFolderFiles.find(
        (f) => f.fileName === selectedFolderFileName
      ) ?? health.availableFolderFiles[0];
    if (!chosen) return;

    await storageMaintenanceRepository.importFullSnapshot(chosen.rawText);
    await refreshSettings();
    setNotice(`Sincronizado en verde con «${chosen.fileName}».`);
    setShowDetailsPopover(false);
    await runCheck(false);
  };

  const handleManualPickJsonFromOtherDir = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const cmp = await compareSnapshotJsonWithLocalDb(file.name, text);
      await storageMaintenanceRepository.importFullSnapshot(cmp.rawJsonText);
      await refreshSettings();
      setNotice(`Sincronizado en verde con «${file.name}».`);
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
      setNotice(`Guardado «${saved}» y sincronizado.`);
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

      {showDetailsPopover && (
        <div className="absolute top-10 right-0 z-50 w-96 max-w-[92vw] rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-2xl dark:border-slate-700 dark:bg-[#131d27]">
          <div className="flex items-start justify-between gap-2">
            <span
              className={`font-bold ${
                health.synced
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {health.synced
                ? 'Sincronizado (0 discrepancias)'
                : 'No sincronizado — Motivo y discrepancias'}
            </span>
            <button
              type="button"
              onClick={() => setShowDetailsPopover(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              ✕
            </button>
          </div>

          <p className="mt-1.5 leading-relaxed font-medium text-slate-700 dark:text-slate-200">
            {health.message}
          </p>

          {/* Desglose exacto del motivo y diferencias entre dispositivos, IPs, esquemas, aerogeneradores... */}
          {health.discrepancyLines.length > 0 && (
            <ul className="mt-2 space-y-1 rounded-xl border border-red-500/30 bg-red-500/10 p-2.5 text-[11px] text-red-800 dark:text-red-200">
              {health.discrepancyLines.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex flex-col gap-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
            {/* Desplegable con los JSON disponibles en la carpeta prefijada (el más reciente marcado por defecto!) */}
            {health.availableFolderFiles.length > 0 && !readOnly && (
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-900/70">
                <label
                  htmlFor="sync-folder-json-select"
                  className="block text-[11px] font-bold text-slate-700 dark:text-slate-300"
                >
                  JSON disponibles en carpeta «{health.folderName}»:
                </label>
                <select
                  id="sync-folder-json-select"
                  value={selectedFolderFileName}
                  onChange={(e) => setSelectedFolderFileName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {health.availableFolderFiles.map((f, idx) => (
                    <option key={f.fileName} value={f.fileName}>
                      {idx === 0 ? '★ [Más reciente] ' : ''}
                      {f.fileName} ({formatDateTimeEs(f.exportedAt)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleImportSelectedFolderJson()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Importar JSON seleccionado</span>
                </button>
              </div>
            )}

            {health.folderName && !health.synced && !readOnly && (
              <button
                type="button"
                onClick={() => void handleSaveToFolderNow()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Guardar estado actual en «{health.folderName}»</span>
              </button>
            )}

            {/* Opción para buscar manualmente en cualquier otro directorio del PC */}
            {!readOnly && (
              <label className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                <FolderOpen className="h-3.5 w-3.5 text-sky-500" />
                <span>Buscar JSON en otro directorio manualmente…</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => void handleManualPickJsonFromOtherDir(e)}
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
              <span>Configurar carpeta de backups en Administración</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};
