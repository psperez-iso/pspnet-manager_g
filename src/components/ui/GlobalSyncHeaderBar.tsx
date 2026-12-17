import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  Bell,
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  GitMerge,
  Laptop,
  Moon,
  PenLine,
  Redo2,
  RefreshCw,
  Settings,
  Sun,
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
  type GlobalSyncHealthResult,
} from '../../storage/localFolderSync';
import {
  buildLocalDeviceControlRecord,
  markLocalDeviceSyncedInControl,
  readMultiDeviceActivityReport,
  type MultiDeviceActivityReport,
} from '../../storage/multiDeviceControl';
import { formatDateTimeEs } from '../../utils/sanitize';
import { MultiDeviceActivityPanel } from './MultiDeviceActivityPanel';
import { SyncDiscrepanciesInspectorModal } from './SyncDiscrepanciesInspectorModal';
import { SelectiveInstallationMergeModal } from './SelectiveInstallationMergeModal';
import { useAppContext } from '../../app/AppContext';
import { FloatingTopNotice } from './FloatingTopNotice';

export interface GlobalSyncHeaderBarProps {
  deviceAlias?: string;
}

export const GlobalSyncHeaderBar: React.FC<GlobalSyncHeaderBarProps> = ({
  deviceAlias,
}) => {
  const { settings, setTheme, refreshSettings, readOnly } = useAppContext();
  const isDark = (settings?.theme ?? 'dark') === 'dark';
  const location = useLocation();
  const isHomePage = location.pathname === '/';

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

  const [multiReport, setMultiReport] = useState<MultiDeviceActivityReport>(
    () => {
      const own = buildLocalDeviceControlRecord();
      const selfItem = {
        ...own,
        isCurrentDevice: true,
        isInactiveByDays: false,
        inactiveDays: 0,
      };
      return {
        supportedAndLinked: false,
        permissionGranted: false,
        currentDevice: own,
        allDevices: [selfItem],
        visibleDevices: [selfItem],
        hiddenInactiveDevices: [],
        peersWithPendingChanges: [],
      };
    }
  );

  const [selectedFolderFileName, setSelectedFolderFileName] =
    useState<string>('');
  const [checking, setChecking] = useState(false);
  const [showDetailsPopover, setShowDetailsPopover] = useState(false);
  const [showDetailedModal, setShowDetailedModal] = useState(false);

  const [syncBadgeText, setSyncBadgeText] = useState<string | null>(null);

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

  const [selectiveMergeTarget, setSelectiveMergeTarget] = useState<{
    fileName: string;
    rawText: string;
  } | null>(null);

  const [pendingJsonImport, setPendingJsonImport] = useState<{
    fileName: string;
    rawText: string;
    sourceLabel: string;
  } | null>(null);

  // Confirmación de seguridad al guardar en carpeta cuando otro dispositivo tiene cambios locales pendientes
  const [confirmSaveOverPeerPending, setConfirmSaveOverPeerPending] =
    useState<boolean>(false);

  useEffect(() => {
    const updateStacks = () => {
      setLatestUndo(appActionUndoService.getLatestUndo());
      setLatestRedo(appActionUndoService.getLatestRedo());
    };
    return appActionUndoService.subscribe(updateStacks);
  }, []);

  const triggerFiveSecondSyncedBanner = (fileName: string) => {
    setSyncBadgeText(`SINCRONIZADO · ${fileName}`);
  };

  const changeLogsCount = useLiveQuery(() => db.changeLogs.count(), [], 0);
  const inactiveDaysThreshold =
    settings?.multiDeviceInactiveDaysThreshold ?? 14;

  const refreshMultiDeviceOnly = useCallback(
    async (interactive = false) => {
      const rep = await readMultiDeviceActivityReport({
        inactiveDaysThreshold,
        ensureOwnRecord: true,
        interactivePermission: interactive,
      });
      setMultiReport(rep);
      return rep;
    },
    [inactiveDaysThreshold]
  );

  const runCheck = useCallback(
    async (interactive = false) => {
      setChecking(true);
      try {
        const res = await evaluateGlobalSyncHealth(interactive);
        setHealth(res);

        const rep = await readMultiDeviceActivityReport({
          inactiveDaysThreshold,
          ensureOwnRecord: true,
          interactivePermission: interactive,
        });
        setMultiReport(rep);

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
    },
    [inactiveDaysThreshold]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void runCheck(false);
    }, 350);
    return () => window.clearTimeout(t);
  }, [runCheck, changeLogsCount, settings?.lastBackupAt]);

  useEffect(() => {
    const onForceRecheck = (ev: Event) => {
      const customEv = ev as CustomEvent<{ syncedFileName?: string }>;
      wasSyncedInThisSessionRef.current = true;
      setWorkingFromSyncedBase(false);
      if (customEv.detail?.syncedFileName) {
        triggerFiveSecondSyncedBanner(customEv.detail.syncedFileName);
      }
      void runCheck(false);
    };
    const onMultiDeviceUpdated = () => {
      void refreshMultiDeviceOnly(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    };

    window.addEventListener('pspnet-force-sync-recheck', onForceRecheck);
    window.addEventListener('pspnet-multidevice-updated', onMultiDeviceUpdated);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pspnet-force-sync-recheck', onForceRecheck);
      window.removeEventListener(
        'pspnet-multidevice-updated',
        onMultiDeviceUpdated
      );
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refreshMultiDeviceOnly, runCheck]);

  useEffect(() => {
    const enabled = settings?.autoSyncCheckEnabled ?? true;
    const intervalMin = Math.max(1, settings?.autoSyncIntervalMinutes ?? 5);
    if (!enabled) return;

    const timerId = window.setInterval(() => {
      // Chequeo silencioso espaciado SÓLO cuando la pestaña está activa en pantalla
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
        void runCheck(false);
      }
    }, intervalMin * 60 * 1000);

    return () => window.clearInterval(timerId);
  }, [
    runCheck,
    settings?.autoSyncCheckEnabled,
    settings?.autoSyncIntervalMinutes,
  ]);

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

  const requestConfirmImportSelectedFolderJson = async () => {
    await refreshMultiDeviceOnly(false);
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
      await refreshMultiDeviceOnly(false);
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
    await markLocalDeviceSyncedInControl(target.fileName);
    await refreshSettings();
    wasSyncedInThisSessionRef.current = true;
    setWorkingFromSyncedBase(false);
    triggerFiveSecondSyncedBanner(target.fileName);
    await runCheck(false);
  };

  const executeDirectSaveToFolder = async () => {
    setConfirmSaveOverPeerPending(false);
    const saved = await exportSnapshotDirectlyToLinkedFolder();
    await refreshSettings();
    wasSyncedInThisSessionRef.current = true;
    setWorkingFromSyncedBase(false);
    triggerFiveSecondSyncedBanner(saved);
    setShowDetailsPopover(false);
    await runCheck(false);
  };

  const handleRequestSaveToFolderNow = async () => {
    const latestRep = await refreshMultiDeviceOnly(false);
    if (latestRep.peersWithPendingChanges.length > 0) {
      setShowDetailsPopover(false);
      setConfirmSaveOverPeerPending(true);
      return;
    }
    await executeDirectSaveToFolder();
  };

  const isOrangeWorking = !health.synced && workingFromSyncedBase;
  const peersPending = multiReport.peersWithPendingChanges;

  return (
    <div className="relative flex flex-nowrap items-center justify-end gap-2">
      <FloatingTopNotice
        message={syncBadgeText}
        variant="success"
        durationMs={5000}
        onClose={() => setSyncBadgeText(null)}
      />
      {latestUndo && !readOnly && (
        <button
          type="button"
          onClick={() =>
            setConfirmHistoryModal({ mode: 'undo', checkpoint: latestUndo })
          }
          title={`Ver detalle y deshacer: ${latestUndo.label}`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
        >
          <Undo2 className="h-3.5 w-3.5 text-amber-500" />
          <span className="whitespace-nowrap">Deshacer cambio</span>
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
          <span className="whitespace-nowrap">Revertir cambio</span>
        </button>
      )}

      {isHomePage && (
        <span className="hidden shrink-0 text-[11px] whitespace-nowrap text-slate-500 lg:inline dark:text-slate-400">
          Última copia JSON:{' '}
          <strong className="text-slate-700 dark:text-slate-200">
            {settings?.lastBackupAt
              ? formatDateTimeEs(settings.lastBackupAt)
              : 'Ninguna'}
          </strong>
        </span>
      )}

      {/* INDICADOR COMPACTO NO BLOQUEANTE SI OTRO DISPOSITIVO TIENE CAMBIOS SIN EXPORTAR */}
      {peersPending.length > 0 && (
        <button
          type="button"
          onClick={() => setShowDetailsPopover((v) => !v)}
          title="Otro equipo tiene cambios locales pendientes de guardar en JSON. Pulsa para ver el detalle sin bloquear tu trabajo."
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-900 transition hover:bg-amber-500/25 dark:text-amber-200"
        >
          <Laptop className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span>
            {peersPending.length === 1
              ? `Actividad en «${peersPending[0].alias}» (${peersPending[0].pendingChangesCount} sin guardar)`
              : `${peersPending.length} equipos con cambios sin guardar`}
          </span>
        </button>
      )}

      {isOrangeWorking && (
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
          <PenLine className="h-3 w-3 shrink-0" />
          <span>Editando sobre sistema sincronizado</span>
        </span>
      )}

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

      {/* Campana de avisos de discrepancias ("Ver más" de Sincronización) con punto rojo activo si existen avisos */}
      {(() => {
        const discrepancyItemsCount =
          health.newestFileComparison?.discrepancyReport.items.length ?? 0;
        const hasRedDot = discrepancyItemsCount > 0;
        return (
          <button
            type="button"
            aria-label={
              hasRedDot
                ? `Avisos de sincronización (${discrepancyItemsCount} diferencias detectadas)`
                : 'Avisos de sincronización (sin discrepancias pendientes)'
            }
            title={
              hasRedDot
                ? `${discrepancyItemsCount} aviso(s) de discrepancias con el JSON de la carpeta — Pulsa para abrir la auditoría detallada («Ver más»)`
                : health.newestFileComparison
                  ? '0 discrepancias pendientes — Pulsa para abrir el inspector de sincronización'
                  : 'Sin avisos detallados de comparación JSON — Pulsa para revisar Sincronización'
            }
            onClick={() => {
              setShowDetailsPopover(false);
              if (health.newestFileComparison) {
                setShowDetailedModal(true);
              } else {
                void runCheck(true);
              }
            }}
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-xl text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#182230]"
          >
            <Bell className="h-[18px] w-[18px] stroke-[2.1]" />
            {hasRedDot && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#121a24]"
              />
            )}
          </button>
        );
      })()}

      {/* Interruptor deslizante (pill toggle) de Modo Claro / Modo Oscuro adaptado a ambos temas */}
      <button
        type="button"
        role="switch"
        aria-checked={isDark}
        aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
        title={isDark ? 'Modo oscuro activo — Pulsa para cambiar a modo claro' : 'Modo claro activo — Pulsa para cambiar a modo oscuro'}
        onClick={() => void setTheme(isDark ? 'light' : 'dark')}
        className="relative inline-flex h-7 w-[54px] shrink-0 cursor-pointer items-center rounded-full border border-slate-300/90 bg-slate-200/90 p-0.5 shadow-inner transition-colors duration-200 hover:border-slate-400 dark:border-[#2a3a4e] dark:bg-[#182230] dark:hover:border-slate-500"
      >
        {/* Icono de Luna visible en el hueco izquierdo cuando está en Modo Oscuro */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-2 flex items-center justify-center transition-opacity duration-200 ${
            isDark ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <Moon className="h-3.5 w-3.5 text-sky-300" />
        </span>

        {/* Icono de Sol visible en el hueco derecho cuando está en Modo Claro */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute right-2 flex items-center justify-center transition-opacity duration-200 ${
            isDark ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <Sun className="h-3.5 w-3.5 text-slate-600" />
        </span>

        {/* Círculo deslizante */}
        <span
          aria-hidden="true"
          className={`h-5 w-5 rounded-full bg-white shadow-sm ring-1 ring-slate-900/5 transition-transform duration-200 dark:bg-[#2a3a4e] dark:ring-white/15 ${
            isDark ? 'translate-x-[26px]' : 'translate-x-0.5'
          }`}
        />
      </button>

      {/* Etiqueta Usuario: nombre_del_dispositivo situada justo a la derecha del botón de cambio de modo */}
      {deviceAlias && (
        <div
          title="Identificador de este equipo (puedes renombrarlo dentro del botón Sincronización)"
          className="inline-flex max-w-[190px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-700 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200"
        >
          <Laptop className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span className="truncate">
            <span className="font-normal text-slate-500 dark:text-slate-400">
              Usuario:{' '}
            </span>
            <strong className="font-bold text-slate-900 dark:text-white">
              {deviceAlias}
            </strong>
          </span>
        </div>
      )}

      {showDetailsPopover && (
        <div className="absolute top-10 right-0 z-50 max-h-[86vh] w-[540px] max-w-[94vw] overflow-y-auto overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-4 text-xs whitespace-normal break-words shadow-2xl dark:border-[#2a3a4e] dark:bg-[#182230]">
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

          <p className="mt-1.5 leading-relaxed font-medium break-words text-slate-700 dark:text-slate-200">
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

              {(health.newestFileComparison?.discrepancyReport.items.length ??
                0) > 0 && (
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

          {/* BLOQUE MULTI-DISPOSITIVO INTEGRADO (RENOMBRAR ESTE EQUIPO + ACTIVIDAD EN OTROS DISPOSITIVOS) */}
          <div className="mt-3 border-t border-slate-200 pt-3 dark:border-[#223042]">
            <MultiDeviceActivityPanel
              report={multiReport}
              compact
              readOnly={readOnly}
              inactiveDaysThreshold={inactiveDaysThreshold}
              onRefreshRequested={async () => {
                await refreshMultiDeviceOnly(false);
              }}
            />
          </div>

          <div className="mt-3 flex flex-col gap-2.5 border-t border-slate-200 pt-3 dark:border-[#223042]">
            {health.availableFolderFiles.length > 0 && !readOnly && (
              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-[#223042] dark:bg-[#182230]">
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  {health.availableFolderFiles.map((f, idx) => (
                    <option key={f.fileName} value={f.fileName}>
                      {idx === 0 ? '★ [Más reciente] ' : ''}
                      {f.fileName} ({formatDateTimeEs(f.exportedAt)})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => void requestConfirmImportSelectedFolderJson()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Reemplazar todo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const chosen =
                        health.availableFolderFiles.find(
                          (f) => f.fileName === selectedFolderFileName
                        ) ?? health.availableFolderFiles[0];
                      if (!chosen) return;
                      setShowDetailsPopover(false);
                      setSelectiveMergeTarget({
                        fileName: chosen.fileName,
                        rawText: chosen.rawText,
                      });
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/15 px-3 py-1.5 font-bold text-sky-900 hover:bg-sky-500/25 dark:text-sky-200"
                  >
                    <GitMerge className="h-3.5 w-3.5 text-sky-500" />
                    <span>Fusionar parques…</span>
                  </button>
                </div>
              </div>
            )}

            {health.folderName && !health.synced && !readOnly && (
              <button
                type="button"
                onClick={() => void handleRequestSaveToFolderNow()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Guardar estado actual en «{health.folderName}»</span>
              </button>
            )}

            {!readOnly && (
              <label className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200 dark:hover:bg-slate-800">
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
              <span>Configurar carpeta y equipos en Administración</span>
            </Link>
          </div>
        </div>
      )}

      {/* AVISO ESPECÍFICO AL GUARDAR EN CARPETA SI OTRO EQUIPO TIENE CAMBIOS PENDIENTES */}
      {confirmSaveOverPeerPending && (
        <div
          className="fixed inset-0 z-[82] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-amber-500/45 bg-white p-6 shadow-2xl dark:bg-[#121a24]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Otro dispositivo tiene cambios sin exportar
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmSaveOverPeerPending(false)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
              <p>
                Antes de guardar una nueva copia JSON en{' '}
                <strong>«{health.folderName}»</strong>, ten en cuenta que hay modificaciones locales pendientes de exportar en:
              </p>
              <ul className="space-y-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[11px] text-amber-950 dark:text-amber-100">
                {peersPending.map((p) => (
                  <li key={p.deviceId}>
                    <strong>«{p.alias}»</strong> ({p.browserOs}) —{' '}
                    <strong>{p.pendingChangesCount} cambio(s)</strong> (última actividad:{' '}
                    {formatDateTimeEs(p.lastActiveAt)})
                    {p.pendingSummaries.length > 0
                      ? `: ${p.pendingSummaries.slice(0, 2).join(' · ')}`
                      : ''}
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                ¿Deseas guardar igualmente tu copia JSON actual en la carpeta compartida?
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setConfirmSaveOverPeerPending(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void executeDirectSaveToFolder()}
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                Guardar igualmente mi copia JSON
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VENTANA EMERGENTE DE CONFIRMACIÓN ANTES DE IMPORTAR CUALQUIER JSON (CON AVISO SI OTRO EQUIPO TIENE CAMBIOS PENDIENTES) */}
      {pendingJsonImport && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 whitespace-normal break-words shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
              <div className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-emerald-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Confirmar Importación de Copia JSON
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingJsonImport(null)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <p>
                ¿Seguro que deseas importar y restaurar los datos desde{' '}
                <strong className="font-mono break-all text-slate-900 dark:text-white">
                  {pendingJsonImport.fileName}
                </strong>{' '}
                ({pendingJsonImport.sourceLabel})?
              </p>

              {peersPending.length > 0 && (
                <div className="rounded-xl border border-red-500/45 bg-red-500/10 p-3 text-[11px] text-red-900 dark:text-red-200">
                  <strong className="block font-bold">
                    Aviso Multi-dispositivo: otro equipo tiene cambios sin exportar al JSON:
                  </strong>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {peersPending.map((p) => (
                      <li key={p.deviceId}>
                        <strong>{p.alias}</strong>: {p.pendingChangesCount} cambio(s) sin guardar ({formatDateTimeEs(p.lastActiveAt)}). Ese trabajo aún no figura en este JSON.
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] font-medium text-amber-900 dark:text-amber-200">
                Los datos actuales de la app serán sustituidos por los de este archivo JSON (quedará un punto automático en «Deshacer cambio» por si deseas volver atrás).
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => {
                  const target = pendingJsonImport;
                  setPendingJsonImport(null);
                  setSelectiveMergeTarget({
                    fileName: target.fileName,
                    rawText: target.rawText,
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-500/25 dark:text-sky-200"
              >
                <GitMerge className="h-3.5 w-3.5 text-sky-500" />
                <span>Fusionar solo parques elegidos…</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingJsonImport(null)}
                  className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void executeConfirmedJsonImport()}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Reemplazar todo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmHistoryModal && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 whitespace-normal break-words shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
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
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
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

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
                <div className="font-bold break-words text-slate-900 dark:text-white">
                  {confirmHistoryModal.checkpoint.label}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Fecha registrada (España):{' '}
                  <strong>
                    {formatDateTimeEs(confirmHistoryModal.checkpoint.createdAt)}
                  </strong>
                </div>
                <div className="mt-1 font-mono text-[11px] leading-relaxed whitespace-normal break-words text-emerald-700 dark:text-emerald-300">
                  Estado destino: {confirmHistoryModal.checkpoint.countsSummary}
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setConfirmHistoryModal(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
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

      <SelectiveInstallationMergeModal
        open={selectiveMergeTarget !== null}
        fileName={selectiveMergeTarget?.fileName ?? ''}
        rawJsonText={selectiveMergeTarget?.rawText ?? null}
        readOnly={readOnly}
        onMerged={async () => {
          await refreshSettings();
          await runCheck(false);
        }}
        onClose={() => setSelectiveMergeTarget(null)}
      />

      <SyncDiscrepanciesInspectorModal
        open={showDetailedModal && Boolean(health.newestFileComparison)}
        comparison={health.newestFileComparison ?? null}
        folderName={health.folderName}
        readOnly={readOnly}
        onSaveAppToFolder={handleRequestSaveToFolderNow}
        onRequestRestoreFullJson={() =>
          void requestConfirmImportSelectedFolderJson()
        }
        onAfterSingleItemApplied={async () => {
          await refreshSettings();
          await runCheck(false);
        }}
        onClose={() => setShowDetailedModal(false)}
      />
    </div>
  );
};
