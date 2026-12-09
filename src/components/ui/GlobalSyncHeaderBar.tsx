import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  PenLine,
  Redo2,
  RefreshCw,
  Search,
  Settings,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../../storage/db';
import {
  appActionUndoService,
  type AppRevertCheckpoint,
} from '../../storage/appActionUndoService';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import {
  compareSnapshotJsonWithLocalDb,
  evaluateGlobalSyncHealth,
  exportSnapshotDirectlyToLinkedFolder,
  type DiscrepancyItemDetail,
  type GlobalSyncHealthResult,
} from '../../storage/localFolderSync';
import { formatDateTimeEs, normalizeForSearch } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export const GlobalSyncHeaderBar: React.FC = () => {
  const { settings, refreshSettings, readOnly } = useAppContext();
  const location = useLocation();
  const isHomePage = location.pathname === '/';

  // Flag estrictamente en memoria de la sesión actual (al cerrar y volver a abrir la app vale false):
  // Vale true únicamente si en esta sesión hemos partido de (o alcanzado) un estado 100% sincronizado (0 diferencias).
  const wasSyncedInThisSessionRef = useRef<boolean>(false);
  const [workingFromSyncedBase, setWorkingFromSyncedBase] =
    useState<boolean>(false);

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

  const [showDetailedModal, setShowDetailedModal] = useState(false);
  const [detailFilterQuery, setDetailFilterQuery] = useState('');
  const [detailStateFilter, setDetailStateFilter] = useState<
    'all' | 'only_in_app' | 'only_in_json' | 'modified'
  >('all');

  const [syncBadgeText, setSyncBadgeText] = useState<string | null>(null);
  const [syncBadgeFading, setSyncBadgeFading] = useState(false);

  // Pilas de Deshacer y Revertir (Rehacer) con ventana emergente de confirmación
  const [latestUndo, setLatestUndo] = useState<AppRevertCheckpoint | null>(
    appActionUndoService.getLatestUndo()
  );
  const [latestRedo, setLatestRedo] = useState<AppRevertCheckpoint | null>(
    appActionUndoService.getLatestRedo()
  );
  const [confirmHistoryModal, setConfirmHistoryModal] = useState<{
    mode: 'undo' | 'redo';
    checkpoint: AppRevertCheckpoint;
  } | null>(null);
  const [pendingJsonImport, setPendingJsonImport] = useState<{
    fileName: string;
    rawText: string;
    sourceLabel: string;
  } | null>(null);

  useEffect(() => {
    const updateStacks = () => {
      setLatestUndo(appActionUndoService.getLatestUndo());
      setLatestRedo(appActionUndoService.getLatestRedo());
    };
    return appActionUndoService.subscribe(updateStacks);
  }, []);

  const triggerFiveSecondSyncedBanner = (fileName: string) => {
    setSyncBadgeText(`SINCRONIZADO · ${fileName}`);
    setSyncBadgeFading(false);
  };

  useEffect(() => {
    if (!syncBadgeText) return;
    const fadeTimer = window.setTimeout(() => setSyncBadgeFading(true), 3900);
    const clearTimer = window.setTimeout(() => {
      setSyncBadgeText(null);
      setSyncBadgeFading(false);
    }, 5000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [syncBadgeText]);

  const changeLogsCount = useLiveQuery(() => db.changeLogs.count(), [], 0);

  const runCheck = useCallback(async (interactive = false) => {
    setChecking(true);
    try {
      const res = await evaluateGlobalSyncHealth(interactive);
      setHealth(res);

      if (res.synced) {
        wasSyncedInThisSessionRef.current = true;
        setWorkingFromSyncedBase(false);
      } else if (
        wasSyncedInThisSessionRef.current &&
        res.reason !== 'folder_permission_needed'
      ) {
        setWorkingFromSyncedBase(true);
      } else {
        setWorkingFromSyncedBase(false);
      }

      if (res.availableFolderFiles.length > 0) {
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

  const handleApplyHistoryAction = async () => {
    if (!confirmHistoryModal || readOnly) return;
    const { mode } = confirmHistoryModal;
    setConfirmHistoryModal(null);
    if (mode === 'undo') {
      await appActionUndoService.undoLatest();
    } else {
      await appActionUndoService.redoLatest();
    }
    await refreshSettings();
    await runCheck(false);
  };

  const requestConfirmImportSelectedFolderJson = () => {
    const chosen =
      health.availableFolderFiles.find(
        (f) => f.fileName === selectedFolderFileName
      ) ?? health.availableFolderFiles[0];
    if (!chosen) return;
    setShowDetailsPopover(false);
    setShowDetailedModal(false);
    setPendingJsonImport({
      fileName: chosen.fileName,
      rawText: chosen.rawText,
      sourceLabel: `carpeta vinculada «${health.folderName ?? 'Backups'}»`,
    });
  };

  const handleManualPickJsonFromOtherDir = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const cmp = await compareSnapshotJsonWithLocalDb(file.name, text);
      setShowDetailsPopover(false);
      setPendingJsonImport({
        fileName: file.name,
        rawText: cmp.rawJsonText,
        sourceLabel: 'archivo seleccionado manualmente',
      });
    } finally {
      e.target.value = '';
    }
  };

  const executeConfirmedJsonImport = async () => {
    if (!pendingJsonImport) return;
    const target = pendingJsonImport;
    setPendingJsonImport(null);
    await appActionUndoService.captureBeforeAction(
      `Importación de copia «${target.fileName}»`
    );
    await storageMaintenanceRepository.importFullSnapshot(target.rawText);
    await refreshSettings();
    wasSyncedInThisSessionRef.current = true;
    setWorkingFromSyncedBase(false);
    triggerFiveSecondSyncedBanner(target.fileName);
    await runCheck(false);
  };

  const handleSaveToFolderNow = async () => {
    const saved = await exportSnapshotDirectlyToLinkedFolder();
    await refreshSettings();
    wasSyncedInThisSessionRef.current = true;
    setWorkingFromSyncedBase(false);
    triggerFiveSecondSyncedBanner(saved);
    setShowDetailsPopover(false);
    await runCheck(false);
  };

  const detailedItems: DiscrepancyItemDetail[] =
    health.newestFileComparison?.discrepancyReport.items ?? [];

  const filteredDetailItems = detailedItems.filter((it) => {
    if (detailStateFilter !== 'all' && it.state !== detailStateFilter) {
      return false;
    }
    if (!detailFilterQuery.trim()) return true;
    const q = normalizeForSearch(detailFilterQuery);
    return normalizeForSearch(
      `${it.category} ${it.elementName} ${it.installationName} ${it.professionalDetail}`
    ).includes(q);
  });

  const isOrangeWorking = !health.synced && workingFromSyncedBase;

  return (
    <div className="relative flex flex-wrap items-center justify-end gap-2.5">
      {/* Botones globales en toda la app: Deshacer cambio y Revertir cambio (con modal previo de confirmación) */}
      {latestUndo && !readOnly && (
        <button
          type="button"
          onClick={() =>
            setConfirmHistoryModal({ mode: 'undo', checkpoint: latestUndo })
          }
          title={`Ver detalle y deshacer: ${latestUndo.label}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <Undo2 className="h-3.5 w-3.5 text-amber-500" />
          <span>Deshacer cambio</span>
        </button>
      )}

      {latestRedo && !readOnly && (
        <button
          type="button"
          onClick={() =>
            setConfirmHistoryModal({ mode: 'redo', checkpoint: latestRedo })
          }
          title={`Ver detalle y revertir cambio deshecho: ${latestRedo.label}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-700 transition hover:bg-sky-500/20 dark:text-sky-300"
        >
          <Redo2 className="h-3.5 w-3.5" />
          <span>Revertir cambio</span>
        </button>
      )}

      {/* En Inicio: texto de última copia JSON ubicado ENTRE Deshacer/Revertir y el botón de Sincronización */}
      {isHomePage && (
        <span className="hidden text-[11px] text-slate-500 lg:inline dark:text-slate-400">
          Última copia JSON registrada (hora España):{' '}
          <strong className="text-slate-700 dark:text-slate-200">
            {settings?.lastBackupAt
              ? formatDateTimeEs(settings.lastBackupAt)
              : 'Ninguna todavía'}
          </strong>
        </span>
      )}

      {/* Aviso en tonos naranjas a la izquierda cuando se está editando partiendo de un sistema previamente sincronizado */}
      {isOrangeWorking && (
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
          <PenLine className="h-3 w-3 shrink-0" />
          <span>Editando sobre sistema sincronizado</span>
        </span>
      )}

      {/* Etiqueta "SINCRONIZADO · fichero.json" que se desvanece a los 5 segundos */}
      {syncBadgeText && (
        <span
          className={`rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition-opacity duration-1000 dark:text-emerald-300 ${
            syncBadgeFading ? 'opacity-0' : 'opacity-100'
          }`}
        >
          {syncBadgeText}
        </span>
      )}

      {/* Botón Semáforo 3 estados: Verde = Sincronizado | Naranja = Editando sobre base sincronizada | Rojo = Desincronizado */}
      <button
        type="button"
        onClick={() => void runCheck(true)}
        title={
          isOrangeWorking
            ? `Trabajando sobre sistema previamente sincronizado. ${health.message}`
            : health.message
        }
        className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold shadow-sm transition ${
          health.synced
            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            : isOrangeWorking
              ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              : 'bg-red-600 text-white hover:bg-red-500'
        }`}
      >
        {checking ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        ) : health.synced ? (
          <CheckCircle2 className="h-3.5 w-3.5" />
        ) : isOrangeWorking ? (
          <PenLine className="h-3.5 w-3.5" />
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
                  : isOrangeWorking
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
              }`}
            >
              {health.synced
                ? 'Sincronizado (0 discrepancias)'
                : isOrangeWorking
                  ? 'Modificando sobre base sincronizada'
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
            {isOrangeWorking
              ? `Partiste de un sistema 100 % sincronizado con el backup en esta sesión y estás realizando modificaciones locales. ${health.message}`
              : health.message}
          </p>

          {health.discrepancyLines.length > 0 && (
            <div
              className={`mt-2 rounded-xl border p-2.5 text-[11px] ${
                isOrangeWorking
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                  : 'border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200'
              }`}
            >
              <ul className="space-y-1">
                {health.discrepancyLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>

              {detailedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowDetailsPopover(false);
                    setShowDetailedModal(true);
                  }}
                  className="mt-2 inline-flex items-center gap-1 font-bold underline"
                >
                  <span>Ver más (auditoría elemento a elemento)</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          <div className="mt-3 flex flex-col gap-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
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
                  onClick={requestConfirmImportSelectedFolderJson}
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

      {/* VENTANA EMERGENTE DE CONFIRMACIÓN ANTES DE IMPORTAR CUALQUIER JSON */}
      {pendingJsonImport && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-emerald-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Confirmar Importación de Copia JSON
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingJsonImport(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                ¿Seguro que deseas importar y restaurar los datos desde{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  {pendingJsonImport.fileName}
                </strong>{' '}
                ({pendingJsonImport.sourceLabel})?
              </p>
              <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] font-medium text-amber-900 dark:text-amber-200">
                Los datos actuales de la app serán sustituidos por los de este archivo JSON (quedará un punto automático en «Deshacer cambio» por si deseas volver atrás).
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPendingJsonImport(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedJsonImport()}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Sí, importar JSON
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VENTANA EMERGENTE DE DETALLE PARA DESHACER O REVERTIR CAMBIO */}
      {confirmHistoryModal && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                {confirmHistoryModal.mode === 'undo' ? (
                  <Undo2 className="h-5 w-5 text-amber-500" />
                ) : (
                  <Redo2 className="h-5 w-5 text-sky-500" />
                )}
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {confirmHistoryModal.mode === 'undo'
                    ? 'Confirmar Deshacer Cambio'
                    : 'Confirmar Revertir Cambio Deshecho'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmHistoryModal(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                {confirmHistoryModal.mode === 'undo'
                  ? 'Vas a deshacer la siguiente operación volviendo al punto anterior:'
                  : 'Vas a volver a aplicar el siguiente cambio que habías deshecho:'}
              </p>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
                <div className="font-bold text-slate-900 dark:text-white">
                  {confirmHistoryModal.checkpoint.label}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Fecha registrada (España):{' '}
                  <strong>
                    {formatDateTimeEs(confirmHistoryModal.checkpoint.createdAt)}
                  </strong>
                </div>
                <div className="mt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                  Estado destino: {confirmHistoryModal.checkpoint.countsSummary}
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setConfirmHistoryModal(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleApplyHistoryAction()}
                className={`rounded-xl px-5 py-2 text-xs font-bold ${
                  confirmHistoryModal.mode === 'undo'
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-sky-600 text-white hover:bg-sky-500'
                }`}
              >
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PROFESIONAL DE AUDITORÍA DE DISCREPANCIAS («Ver más») */}
      {showDetailedModal && health.newestFileComparison && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Informe Comparativo de Discrepancias de Sincronización
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Comparativa entre la <strong>Base Local (App Web)</strong> y el archivo de copia más reciente{' '}
                  <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                    {health.newestFileComparison.fileName}
                  </strong>{' '}
                  ({formatDateTimeEs(health.newestFileComparison.fileExportedAt)}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDetailedModal(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute top-2 left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={detailFilterQuery}
                  onChange={(e) => setDetailFilterQuery(e.target.value)}
                  placeholder="Filtrar por dispositivo, parque o categoría…"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <select
                value={detailStateFilter}
                onChange={(e) =>
                  setDetailStateFilter(
                    e.target.value as
                      | 'all'
                      | 'only_in_app'
                      | 'only_in_json'
                      | 'modified'
                  )
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">
                  Todos los estados ({detailedItems.length})
                </option>
                <option value="only_in_app">Sólo en App Web (sin guardar en JSON)</option>
                <option value="only_in_json">Sólo en JSON de backup (no cargado en App)</option>
                <option value="modified">Modificados entre ambos</option>
              </select>
            </div>

            <div className="mt-4 max-h-[52vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600 uppercase dark:bg-slate-900 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Categoría</th>
                    <th className="px-3 py-2.5">Elemento</th>
                    <th className="px-3 py-2.5">Instalación / Parque</th>
                    <th className="px-3 py-2.5">Estado Comparativo</th>
                    <th className="px-3 py-2.5">Detalle Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {filteredDetailItems.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                    >
                      <td className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-300">
                        {row.category}
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">
                        {row.elementName}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {row.installationName}
                      </td>
                      <td className="px-3 py-2">
                        {row.state === 'only_in_app' && (
                          <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            Sólo en App Web
                          </span>
                        )}
                        {row.state === 'only_in_json' && (
                          <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                            Sólo en JSON Backup
                          </span>
                        )}
                        {row.state === 'modified' && (
                          <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                            Difiere (Modificado)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                        {row.professionalDetail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
              <span className="text-xs text-slate-500">
                Mostrando {filteredDetailItems.length} de {detailedItems.length} discrepancias.
              </span>
              <div className="flex items-center gap-2">
                {health.folderName && !readOnly && (
                  <button
                    type="button"
                    onClick={async () => {
                      setShowDetailedModal(false);
                      await handleSaveToFolderNow();
                    }}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300"
                  >
                    Guardar datos de la App en Carpeta
                  </button>
                )}
                {!readOnly && (
                  <button
                    type="button"
  onClick={requestConfirmImportSelectedFolderJson}
                    className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Restaurar desde «{health.newestFileComparison.fileName}»
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowDetailedModal(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
