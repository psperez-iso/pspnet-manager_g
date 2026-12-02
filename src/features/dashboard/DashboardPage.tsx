import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSearch,
  FolderSync,
  HardDrive,
  Network,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Upload,
  Wind,
} from 'lucide-react';
import {
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUS_LABELS,
  type DeviceRole,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import { getRoleDisplayLabel } from '../../components/ui/DeviceIconBadge';
import { dashboardRepository } from '../../storage/repositories/dashboardRepository';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import {
  checkLinkedFolderForNewestBackup,
  compareSnapshotJsonWithLocalDb,
  exportSnapshotDirectlyToLinkedFolder,
  getLinkedDirectoryHandle,
  isDirectoryPickerSupported,
  pickAndLinkLocalBackupFolder,
  type BackupFreshnessComparison,
} from '../../storage/localFolderSync';
import { formatDateTimeEs } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export const DashboardPage: React.FC = () => {
  const { settings, refreshSettings, readOnly } = useAppContext();
  const metrics = useLiveQuery(() => dashboardRepository.getMetrics(), [], null);

  const [linkedFolderName, setLinkedFolderName] = useState<string | null>(null);
  const [comparisonResult, setComparisonResult] =
    useState<BackupFreshnessComparison | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [checkingSync, setCheckingSync] = useState(false);

  useEffect(() => {
    void getLinkedDirectoryHandle().then((h) => {
      if (h) setLinkedFolderName(h.name);
    });
  }, []);

  const handleLinkFolder = async () => {
    setSyncError(null);
    setSyncMessage(null);
    try {
      const handle = await pickAndLinkLocalBackupFolder();
      setLinkedFolderName(handle.name);
      setCheckingSync(true);
      const res = await checkLinkedFolderForNewestBackup();
      if (res.status === 'no_json_found') {
        setComparisonResult(null);
        setSyncMessage(
          `Carpeta «${res.folderName}» vinculada. Todavía no contiene archivos JSON de PSPnet Manager.`
        );
      } else {
        setComparisonResult(res);
      }
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setSyncError(err.message);
      }
    } finally {
      setCheckingSync(false);
    }
  };

  const handleCheckLinkedFolderNow = async () => {
    setSyncError(null);
    setSyncMessage(null);
    setCheckingSync(true);
    try {
      const res = await checkLinkedFolderForNewestBackup();
      if (res.status === 'no_json_found') {
        setComparisonResult(null);
        setSyncMessage(
          `No se encontraron archivos JSON de PSPnet Manager dentro de la carpeta «${res.folderName}».`
        );
      } else {
        setComparisonResult(res);
      }
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'No se pudo comprobar la carpeta local.'
      );
    } finally {
      setCheckingSync(false);
    }
  };

  const handleManualCompareFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSyncError(null);
    setSyncMessage(null);
    try {
      const text = await file.text();
      const res = await compareSnapshotJsonWithLocalDb(file.name, text);
      setComparisonResult(res);
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'El archivo seleccionado no es una copia JSON válida.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyNewerJson = async () => {
    if (!comparisonResult) return;
    setSyncError(null);
    try {
      await storageMaintenanceRepository.importFullSnapshot(
        comparisonResult.rawJsonText
      );
      await refreshSettings();
      setSyncMessage(
        `Aplicación actualizada correctamente con «${comparisonResult.fileName}».`
      );
      setComparisonResult(null);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Error al importar el JSON.'
      );
    }
  };

  const handleExportToLinkedFolder = async () => {
    setSyncError(null);
    try {
      const savedName = await exportSnapshotDirectlyToLinkedFolder();
      await refreshSettings();
      setComparisonResult(null);
      setSyncMessage(
        `Copia actualizada «${savedName}» guardada directamente en tu carpeta vinculada.`
      );
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar en la carpeta vinculada.'
      );
    }
  };

  const installationTypeEntries = metrics
    ? (Object.entries(metrics.installationsByType) as Array<[InstallationType, number]>)
    : [];

  const statusEntries = metrics
    ? (Object.entries(metrics.installationsByStatus) as Array<[ValidationStatus, number]>)
    : [];

  const deviceRoleEntries = metrics
    ? (Object.entries(metrics.devicesByRole) as Array<[DeviceRole, number]>)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Resumen general local, comprobación de copia JSON más reciente en tu PC y estado de consistencia
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/inventario"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Server className="h-4 w-4 text-sky-500" />
            <span>Ir a Inventario</span>
          </Link>
          <Link
            to="/instalaciones"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            <span>Gestionar instalaciones</span>
          </Link>
        </div>
      </div>

      {/* PANEL DE COMPROBACIÓN DE ARCHIVO JSON MÁS ACTUAL EN EL PC (Propuestas A + B) */}
      <section className="rounded-2xl border border-emerald-500/30 bg-white p-5 shadow-sm dark:border-emerald-500/25 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-600 dark:text-emerald-400">
              <FolderSync className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Sincronización y comprobación de copia JSON en tu PC
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {linkedFolderName ? (
                  <>
                    Carpeta vinculada en este PC:{' '}
                    <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                      {linkedFolderName}
                    </strong>
                    . Comprueba en un clic si existe una exportación más actual.
                  </>
                ) : (
                  'Vincula una carpeta de tu PC (Chrome/Edge) o selecciona un archivo .json para verificar si tu aplicación web tiene los últimos cambios.'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDirectoryPickerSupported() && (
              <button
                type="button"
                disabled={checkingSync}
                onClick={() => void handleLinkFolder()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <FolderSync className="h-3.5 w-3.5 text-emerald-500" />
                <span>
                  {linkedFolderName ? 'Cambiar carpeta' : 'Vincular carpeta del PC'}
                </span>
              </button>
            )}

            {linkedFolderName && (
              <>
                <button
                  type="button"
                  disabled={checkingSync}
                  onClick={() => void handleCheckLinkedFolderNow()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${checkingSync ? 'animate-spin' : ''}`}
                  />
                  <span>Comprobar carpeta ahora</span>
                </button>

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => void handleExportToLinkedFolder()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Guardar copia en carpeta</span>
                </button>
              </>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300">
              <FileSearch className="h-3.5 w-3.5" />
              <span>Comparar archivo JSON…</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleManualCompareFile(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {syncMessage && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-200">
            {syncMessage}
          </div>
        )}

        {syncError && (
          <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300">
            {syncError}
          </div>
        )}

        {comparisonResult && (
          <div
            className={`mt-3 flex flex-col justify-between gap-3 rounded-xl border p-3.5 text-xs sm:flex-row sm:items-center ${
              comparisonResult.status === 'file_is_newer'
                ? 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                : comparisonResult.status === 'app_has_unexported_changes'
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-bold">
                {comparisonResult.status === 'file_is_newer' &&
                  `¡Se encontró un JSON más reciente! («${comparisonResult.fileName}»)`}
                {comparisonResult.status === 'app_is_up_to_date' &&
                  `Tu aplicación web está al día respecto a «${comparisonResult.fileName}».`}
                {comparisonResult.status === 'app_has_unexported_changes' &&
                  `Tu aplicación web tiene cambios más recientes que «${comparisonResult.fileName}».`}
              </div>
              <div className="text-[11px] opacity-90">
                Fecha del JSON: <strong>{formatDateTimeEs(comparisonResult.fileExportedAt)}</strong> ({comparisonResult.fileCounts.installations} plantas, {comparisonResult.fileCounts.devices} equipos, {comparisonResult.fileCounts.ips} IPs) · Último cambio local:{' '}
                <strong>{formatDateTimeEs(comparisonResult.localLatestChangeAt)}</strong>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {comparisonResult.status === 'file_is_newer' && (
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => void handleApplyNewerJson()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 font-bold text-slate-950 hover:bg-amber-400"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Actualizar app e importar JSON</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setComparisonResult(null)}
                className="underline opacity-80 hover:opacity-100"
              >
                Ocultar
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Tarjetas KPI principales */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Instalaciones
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalInstallations ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.totalGroups ?? 0} ubicaciones/armarios
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-600 dark:text-emerald-400">
              <Wind className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Dispositivos visibles
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalDevices ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {(metrics?.hiddenDevices ?? 0) > 0
                  ? `${metrics?.hiddenDevices} ocultos conservados`
                  : '0 ocultos'}
              </p>
            </div>
            <div className="rounded-xl bg-sky-500/15 p-3 text-sky-600 dark:text-sky-400">
              <Server className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Esquemas
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalDiagrams ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-purple-500/15 p-3 text-purple-600 dark:text-purple-400">
              <Network className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Validados
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.validatedInstallations ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-amber-500/15 p-3 text-amber-600 dark:text-amber-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
        </div>
      </div>

      {/* Desglose por estado y por tipo de dispositivo */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Instalaciones y esquemas por estado
          </h2>
          {statusEntries.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Sin datos aún. Crea una instalación para iniciar el inventario local.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {statusEntries.map(([status, count]) => (
                <div
                  key={status}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <span className="text-sm text-slate-700 dark:text-slate-300">
                    {VALIDATION_STATUS_LABELS[status]}
                  </span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Dispositivos visibles por tipo
          </h2>
          {deviceRoleEntries.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Sin dispositivos visibles registrados todavía.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {deviceRoleEntries.map(([role, count]) => (
                <div
                  key={role}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <span
                    style={
                      settings?.roleTextColors?.[role]
                        ? { color: settings.roleTextColors[role] }
                        : undefined
                    }
                    className="text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    {getRoleDisplayLabel(role, settings?.roleCustomLabels)}
                  </span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Instalaciones por tipo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Instalaciones por tecnología
        </h2>
        {installationTypeEntries.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            No hay parques ni instalaciones dadas de alta en este navegador.
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-3">
            {installationTypeEntries.map(([type, count]) => (
              <div
                key={type}
                className="flex min-w-[180px] items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 dark:bg-emerald-500/10"
              >
                <div className="rounded-lg bg-emerald-500/20 p-2 text-emerald-600 dark:text-emerald-400">
                  <Wind className="h-4 w-4" />
                </div>
                <div>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {INSTALLATION_TYPE_LABELS[type]}
                  </span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Alertas de consistencia y estado local */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center gap-2">
            {(metrics?.duplicateIpsDetected ?? 0) > 0 ||
            (metrics?.incoherentIpsDetected ?? 0) > 0 ||
            (metrics?.pendingConnections ?? 0) > 0 ? (
              <AlertCircle className="h-5 w-5 text-amber-500" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            )}
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Alertas de consistencia
            </h2>
          </div>
          <ul className="mt-4 space-y-2 text-sm text-slate-600 dark:text-slate-400">
            <li>
              Redes CIDR / Direcciones IP registradas:{' '}
              <strong className="text-slate-900 dark:text-white">
                {metrics?.totalNetworks ?? 0} redes · {metrics?.totalIpAddresses ?? 0} IPs ({metrics?.totalInterfaces ?? 0} interfaces)
              </strong>
            </li>
            <li>
              Direcciones IP duplicadas detectadas:{' '}
              <strong className="text-slate-900 dark:text-white">
                {metrics?.duplicateIpsDetected ?? 0}
              </strong>
            </li>
            <li>
              Incoherencias de subred / gateway / VLAN:{' '}
              <strong className="text-slate-900 dark:text-white">
                {metrics?.incoherentIpsDetected ?? 0}
              </strong>
            </li>
            <li>
              Enlaces sugeridos o pendientes de validar:{' '}
              <strong className="text-slate-900 dark:text-white">
                {metrics?.pendingConnections ?? 0}
              </strong>
            </li>
          </ul>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="h-5 w-5 text-emerald-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Persistencia local y privacidad
              </h2>
            </div>
            <Link
              to="/administracion"
              className="text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Ver detalles
            </Link>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Todos los datos residen exclusivamente en <strong>IndexedDB</strong> de este navegador.
            Ninguna información se envía a servidores ni servicios externos.
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Última copia de seguridad externa registrada:{' '}
            <strong>
              {metrics?.lastBackupAt
                ? formatDateTimeEs(metrics.lastBackupAt)
                : 'Ninguna todavía'}
            </strong>
          </p>
        </section>
      </div>
    </div>
  );
};
