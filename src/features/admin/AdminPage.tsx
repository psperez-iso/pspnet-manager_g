import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Database,
  Download,
  HardDrive,
  History,
  ImagePlus,
  Palette,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import {
  BUILTIN_ICON_KEYS,
  BUILTIN_ICON_LABELS,
  DEVICE_ROLES,
  DEVICE_ROLE_LABELS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type { SubnetColorRule } from '../../domain/models/entities';
import {
  formatBytes,
  getBrowserStorageStatus,
  requestPersistentBrowserStorage,
  type BrowserStorageStatus,
} from '../../storage/persistence';
import { settingsRepository } from '../../storage/repositories/settingsRepository';
import { changeLogRepository } from '../../storage/repositories/changeLogRepository';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import {
  DeviceIconBadge,
  readAndResizeIconImageFile,
} from '../../components/ui/DeviceIconBadge';
import { DEFAULT_DB_NAME } from '../../storage/version';
import { generateId } from '../../utils/id';
import { formatDateTimeEs } from '../../utils/sanitize';

export const AdminPage: React.FC = () => {
  const {
    settings,
    setTheme,
    updateHoverDelay,
    updateVisualPreferences,
    refreshSettings,
    readOnly,
  } = useAppContext();

  const [storageStatus, setStorageStatus] =
    useState<BrowserStorageStatus | null>(null);
  const [hoverInput, setHoverInput] = useState<number>(
    settings?.hoverDelayMs ?? 350
  );
  const [editableRules, setEditableRules] = useState<SubnetColorRule[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const migrations = useLiveQuery(
    () => settingsRepository.getMigrationHistory(),
    [],
    []
  );
  const recentLogs = useLiveQuery(
    () => changeLogRepository.listRecent(15),
    [],
    []
  );
  const stats = useLiveQuery(
    () => storageMaintenanceRepository.getBreakdownStats(),
    [],
    null
  );

  useEffect(() => {
    if (settings) {
      setHoverInput(settings.hoverDelayMs);
      setEditableRules(settings.subnetColorRules.map((r) => ({ ...r })));
    }
  }, [settings]);

  useEffect(() => {
    void getBrowserStorageStatus().then(setStorageStatus);
  }, []);

  const refreshStorageQuota = async () => {
    const s = await getBrowserStorageStatus();
    setStorageStatus(s);
  };

  const handleRequestPersistence = async () => {
    const granted = await requestPersistentBrowserStorage();
    await settingsRepository.markPersistentStorage(granted);
    await refreshSettings();
    await refreshStorageQuota();
    setFeedback(
      granted
        ? 'El navegador ha concedido almacenamiento persistente para este origen.'
        : 'El navegador no ha concedido persistencia automática. Recuerda exportar copias JSON.'
    );
  };

  const handleExportAllJson = async () => {
    try {
      const snapshot = await storageMaintenanceRepository.exportFullSnapshot();
      const jsonStr = JSON.stringify(snapshot, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date()
        .toISOString()
        .slice(0, 16)
        .replace('T', '_')
        .replace(':', '-');
      const a = document.createElement('a');
      a.href = url;
      a.download = `PSPnet_Backup_${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      await refreshSettings();
      setFeedback('Copia JSON completa exportada y descargada correctamente.');
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'Error al exportar copia JSON.'
      );
    }
  };

  const handleImportAllJson = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await storageMaintenanceRepository.importFullSnapshot(text);
      await refreshSettings();
      await refreshStorageQuota();
      setFeedback('Copia JSON restaurada íntegramente en IndexedDB.');
    } catch (err) {
      setRuleError(
        err instanceof Error
          ? err.message
          : 'El archivo seleccionado no pudo importarse.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmFactoryReset = async () => {
    setConfirmResetOpen(false);
    try {
      await storageMaintenanceRepository.resetAllApplicationData();
      await refreshSettings();
      await refreshStorageQuota();
      setFeedback(
        'Reset completado: se ha eliminado toda la información de instalaciones, dispositivos, IPs y esquemas.'
      );
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'Error al resetear la base de datos.'
      );
    }
  };

  const handlePruneSnapshots = async () => {
    const removed = await storageMaintenanceRepository.pruneInactiveSnapshots();
    await refreshStorageQuota();
    setFeedback(
      removed > 0
        ? `Liberado espacio: eliminadas ${removed} instantáneas históricas antiguas.`
        : 'No había instantáneas históricas obsoletas pendientes de limpiar.'
    );
  };

  const handlePruneLogs = async () => {
    const removed = await storageMaintenanceRepository.pruneChangeLogs(50);
    await refreshStorageQuota();
    setFeedback(
      removed > 0
        ? `Compactado el registro local: eliminadas ${removed} entradas antiguas.`
        : 'El registro de operaciones ya es ligero (≤ 50 entradas).'
    );
  };

  const handleRoleIconChange = async (role: DeviceRole, iconSpec: string) => {
    const nextMap = {
      ...(settings?.roleDefaultIcons ?? {}),
      [role]: iconSpec,
    };
    await updateVisualPreferences({ roleDefaultIcons: nextMap });
    setFeedback(`Icono por defecto actualizado para «${DEVICE_ROLE_LABELS[role]}».`);
  };

  const handleUploadRoleIcon = async (
    role: DeviceRole,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readAndResizeIconImageFile(file);
      await handleRoleIconChange(role, dataUrl);
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'No se pudo cargar la imagen.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveHover = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateHoverDelay(hoverInput);
    setFeedback('Retardo contextual guardado.');
  };

  const handleRuleChange = (id: string, patch: Partial<SubnetColorRule>) => {
    setEditableRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
    );
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError(null);
    try {
      await settingsRepository.updateSubnetColorRules(editableRules);
      await refreshSettings();
      setFeedback('Reglas globales de color CIDR guardadas.');
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'Revisa los rangos CIDR.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Administración y Mantenimiento
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Copias de seguridad / Reset total, liberación de espacio en IndexedDB, catálogo global de iconos por defecto y preferencias.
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

      {ruleError && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {ruleError}
        </div>
      )}

      {/* SECCIÓN 1: COPIAS DE SEGURIDAD Y RESET TOTAL CON CÓDIGO NUMÉRICO ALEATORIO */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Copia completa de datos y Reset de la aplicación
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Exporta o importa toda la información (instalaciones, equipos, IPs, esquemas y configuración), o vacía por completo la aplicación para empezar desde cero.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleExportAllJson()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <Download className="h-4 w-4" />
              <span>Exportar todo (JSON)</span>
            </button>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-bold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300">
              <Upload className="h-4 w-4" />
              <span>Importar copia (JSON)</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={readOnly}
                onChange={(e) => void handleImportAllJson(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-500/20 dark:text-red-300"
            >
              <Trash2 className="h-4 w-4" />
              <span>Resetear todo a cero</span>
            </button>
          </div>
        </div>
      </section>

      {/* SECCIÓN 2: ESTADO DE INDEXEDDB, LIBERACIÓN DE ESPACIO Y PREFERENCIAS DE IDs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Uso y liberación de espacio en IndexedDB
            </h2>
          </div>

          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Base de datos:</dt>
              <dd className="font-mono font-semibold">{DEFAULT_DB_NAME} (v{settings?.schemaVersion ?? 1})</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Espacio usado / Cuota navegador:</dt>
              <dd className="font-mono font-semibold">
                {formatBytes(storageStatus?.usageBytes)} / {formatBytes(storageStatus?.quotaBytes)}
              </dd>
            </div>
            {stats && (
              <div className="flex justify-between">
                <dt className="text-slate-500 dark:text-slate-400">Registros almacenados:</dt>
                <dd className="font-mono">
                  {stats.installations} plantas · {stats.devices} eq. · {stats.ipAddresses} IPs · {stats.validationVersions} snapshots · {stats.changeLogs} logs
                </dd>
              </div>
            )}
          </dl>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handlePruneSnapshots()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>Limpiar snapshots inactivos</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handlePruneLogs()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <History className="h-3.5 w-3.5 text-sky-500" />
              <span>Compactar historial (&gt;50)</span>
            </button>

            {storageStatus?.supported && !storageStatus.persisted && (
              <button
                type="button"
                disabled={readOnly}
                onClick={() => void handleRequestPersistence()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>Activar persistencia navegador</span>
              </button>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Preferencias de interfaz e IDs técnicos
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
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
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
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                    settings?.theme === 'dark'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Oscuro
                </button>
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
              <div>
                <span className="block font-semibold text-slate-800 dark:text-slate-200">
                  Mostrar IDs técnicos internos (UUID)
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Ocultos por defecto para mantener limpia la interfaz. Actívalo solo si necesitas depurar referencias.
                </span>
              </div>
              <input
                type="checkbox"
                disabled={readOnly}
                checked={Boolean(settings?.showTechnicalIds)}
                onChange={(e) =>
                  void updateVisualPreferences({
                    showTechnicalIds: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-500"
              />
            </label>

            <form onSubmit={handleSaveHover} className="flex items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="hover-delay"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                >
                  Retardo para ficha flotante en esquemas (ms)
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
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Guardar
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* SECCIÓN 3: CATÁLOGO DE ICONOS POR DEFECTO PARA CADA ROL + SUBIDA DE IMAGEN */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Iconos por defecto según tipo de dispositivo
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Se aplican automáticamente en Esquemas e Inventario salvo que un equipo concreto tenga icono personalizado. Puedes subir tus propias imágenes.
            </p>
          </div>
          <button
            type="button"
            disabled={readOnly}
            onClick={async () => {
              await settingsRepository.resetRoleDefaultIcons();
              await refreshSettings();
              setFeedback('Iconos por defecto restaurados.');
            }}
            className="inline-flex items-center gap-1.5 self-start rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar iconos originales</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {DEVICE_ROLES.map((r) => {
            const currentSpec = settings?.roleDefaultIcons?.[r] ?? '';
            const isCustomImg = currentSpec.startsWith('data:image/');
            return (
              <div
                key={r}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <DeviceIconBadge
                    role={r}
                    roleDefaultIcons={settings?.roleDefaultIcons}
                  />
                  <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                    {DEVICE_ROLE_LABELS[r]}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <select
                    aria-label={`Icono por defecto para ${DEVICE_ROLE_LABELS[r]}`}
                    disabled={readOnly}
                    value={isCustomImg ? '__custom__' : currentSpec}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        void handleRoleIconChange(r, e.target.value);
                      }
                    }}
                    className="max-w-[130px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {BUILTIN_ICON_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {BUILTIN_ICON_LABELS[k]}
                      </option>
                    ))}
                    {isCustomImg && (
                      <option value="__custom__">Imagen subida</option>
                    )}
                  </select>

                  <label
                    title="Subir imagen propia para este rol"
                    className="cursor-pointer rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <input
                      type="file"
                      accept="image/*"
                      disabled={readOnly}
                      onChange={(e) => void handleUploadRoleIcon(r, e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECCIÓN 4: REGLAS GLOBALES DE COLOR CIDR */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Reglas globales de color por rango CIDR
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={readOnly}
              onClick={async () => {
                await settingsRepository.resetSubnetColorRules();
                await refreshSettings();
                setFeedback('Reglas de color restauradas.');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar iniciales</span>
            </button>
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                setEditableRules((prev) => [
                  ...prev,
                  {
                    id: generateId(),
                    cidr: '172.16.0.0/12',
                    label: 'Nueva regla de subred',
                    colorHex: '#a855f7',
                    enabled: true,
                  },
                ])
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir regla</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveRules} className="mt-4 space-y-2.5">
          {editableRules.map((rule) => (
            <div
              key={rule.id}
              className="grid grid-cols-1 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <div className="flex items-center gap-2 sm:col-span-1">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={rule.enabled}
                  onChange={(e) =>
                    handleRuleChange(rule.id, { enabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500"
                />
                <input
                  type="color"
                  disabled={readOnly}
                  value={rule.colorHex}
                  onChange={(e) =>
                    handleRuleChange(rule.id, { colorHex: e.target.value })
                  }
                  className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
                />
              </div>

              <div className="sm:col-span-4">
                <input
                  type="text"
                  disabled={readOnly}
                  value={rule.cidr}
                  onChange={(e) =>
                    handleRuleChange(rule.id, { cidr: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="sm:col-span-6">
                <input
                  type="text"
                  disabled={readOnly}
                  value={rule.label}
                  onChange={(e) =>
                    handleRuleChange(rule.id, { label: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end sm:col-span-1">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    setEditableRules((prev) => prev.filter((r) => r.id !== rule.id))
                  }
                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={readOnly}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Guardar reglas de color
            </button>
          </div>
        </form>
      </section>

      {/* Historial de migraciones y logs */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-amber-500" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Migraciones aplicadas ({migrations.length}) y últimas operaciones
          </h2>
        </div>
        <div className="mt-3 space-y-1.5">
          {recentLogs.map((log) => (
            <div
              key={log.id}
              className="flex flex-col justify-between gap-1 rounded-lg border border-slate-200/70 px-3 py-1.5 text-xs sm:flex-row sm:items-center dark:border-slate-800/80"
            >
              <span className="text-slate-800 dark:text-slate-200">{log.summary}</span>
              <span className="shrink-0 font-mono text-[11px] text-slate-500">
                {formatDateTimeEs(log.timestamp)}
              </span>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={confirmResetOpen}
        requireChallengeCode
        title="Resetear toda la aplicación a cero"
        description="Se eliminarán TODAS las instalaciones, armarios, dispositivos, interfaces, direcciones IP, esquemas y preferencias personalizadas de este navegador para comenzar limpio desde cero. Asegúrate de haber descargado antes una copia JSON si deseas conservar algo."
        confirmLabel="Sí, borrar toda la información"
        onConfirm={() => void handleConfirmFactoryReset()}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
};
