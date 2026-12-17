import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Database,
  Download,
  FileDown,
  FileSearch,
  FolderSync,
  GitMerge,
  HardDrive,
  History,
  ImagePlus,
  Layers,
  Network,
  Palette,
  Plus,
  RotateCcw,
  Shapes,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  WifiOff,
} from 'lucide-react';
import { useAppContext } from '../../app/AppContext';
import { APP_VERSION, CURRENT_SCHEMA_VERSION } from '../../storage/version';
import { usePwaOfflineState } from '../../pwa/pwaManager';
import {
  DEFAULT_INSTALLATION_TYPE_COLORS,
  DEFAULT_REALISTIC_ROLE_ICONS,
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  REALISTIC_ICON_KEYS,
  REALISTIC_ICON_LABELS,
  type DeviceRole,
  type InstallationType,
  type RealisticIconKey,
} from '../../domain/models/catalogs';
import { DEFAULT_SUBNET_COLOR_RULES } from '../../domain/models/defaults';
import type {
  CabinetBorderStyle,
  EdgeLineDashStyle,
  CustomDeviceTypeDefinition,
  SubnetColorRule,
} from '../../domain/models/entities';
import {
  formatBytes,
  getBrowserStorageStatus,
  requestPersistentBrowserStorage,
  type BrowserStorageStatus,
} from '../../storage/persistence';
import { settingsRepository } from '../../storage/repositories/settingsRepository';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { changeLogRepository } from '../../storage/repositories/changeLogRepository';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import {
  deletionUndoManager,
  MAX_UNDO_HISTORY_ITEMS,
  type ReversibleDeletionEntry,
} from '../../storage/repositories/deletionUndoService';
import {
  compareSnapshotJsonWithLocalDb,
  exportSnapshotDirectlyToLinkedFolder,
  getLinkedDirectoryHandle,
  isDirectoryPickerSupported,
  pickAndLinkLocalBackupFolder,
  type BackupFreshnessComparison,
} from '../../storage/localFolderSync';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { IconRestoreChoiceModal } from '../../components/ui/IconRestoreChoiceModal';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { MultiDeviceActivityPanel } from '../../components/ui/MultiDeviceActivityPanel';
import {
  buildLocalDeviceControlRecord,
  readMultiDeviceActivityReport,
  type MultiDeviceActivityReport,
} from '../../storage/multiDeviceControl';
import { SyncDiscrepanciesInspectorModal } from '../../components/ui/SyncDiscrepanciesInspectorModal';
import { SelectiveInstallationMergeModal } from '../../components/ui/SelectiveInstallationMergeModal';
import {
  buildSortedRoleOptions,
  DeviceIconBadge,
  getRoleDisplayLabel,
  InstallationTypeBadge,
  readAndResizeIconImageFile,
  resolveEffectiveDeviceIconSpec,
} from '../../components/ui/DeviceIconBadge';
import { RoleIconPickerModal } from '../../components/ui/RoleIconPickerModal';
import {
  AdminTechLogosSection,
  AdminTechnologistsCatalogSection,
} from './AdminTechnologistsAndLogosPanels';
import {
  buildSortedRealisticCatalogEntries,
  mapStandardIconToDefaultRealisticKey,
  RealisticDeviceIllustration,
  resolveRealisticIconSpec,
} from '../../components/ui/RealisticNetworkIcons';
import {
  AppColorPalettePicker,
  useAppUsedColors,
} from '../../components/ui/AppColorPalettePicker';
import { DEFAULT_DB_NAME } from '../../storage/version';
import { generateId } from '../../utils/id';
import {
  formatDateTimeEs,
  getSpainFileTimestamp,
} from '../../utils/sanitize';

export const AdminPage: React.FC = () => {
  const { canInstall, isStandalone, swReady, isOnline, promptInstall } =
    usePwaOfflineState();

  const {
    settings,
    setTheme,
    updateHoverDelay,
    updateVisualPreferences,
    refreshSettings,
    readOnly,
  } = useAppContext();

  const usedColors = useAppUsedColors();

  const [storageStatus, setStorageStatus] =
    useState<BrowserStorageStatus | null>(null);
  const [hoverInput, setHoverInput] = useState<number>(
    settings?.hoverDelayMs ?? 350
  );
  const [syncIntervalInput, setSyncIntervalInput] = useState<number>(
    settings?.autoSyncIntervalMinutes ?? 5
  );
  const [inactiveDaysInput, setInactiveDaysInput] = useState<number>(
    settings?.multiDeviceInactiveDaysThreshold ?? 14
  );
  const [linkedFolderName, setLinkedFolderName] = useState<string | null>(null);
  const [adminMultiReport, setAdminMultiReport] =
    useState<MultiDeviceActivityReport>(() => {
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
    });
  const [confirmAdminSaveOverPeer, setConfirmAdminSaveOverPeer] =
    useState<boolean>(false);
  const [comparisonResult, setComparisonResult] =
    useState<BackupFreshnessComparison | null>(null);
  const [adminInspectorOpen, setAdminInspectorOpen] = useState(false);
  const [undoEntries, setUndoEntries] = useState<ReversibleDeletionEntry[]>(
    deletionUndoManager.getAll()
  );

  const [editableRules, setEditableRules] = useState<SubnetColorRule[]>([]);
  const [editingRoleModal, setEditingRoleModal] = useState<
    DeviceRole | string | null
  >(null);
  const [editingRealisticRole, setEditingRealisticRole] = useState<
    DeviceRole | string | null
  >(null);
  const [editingRealisticCatalogItem, setEditingRealisticCatalogItem] = useState<{
    iconKey: string;
    labelInput: string;
    imageOverride?: string;
    isNew?: boolean;
  } | null>(null);
  const [creatingNewCustomType, setCreatingNewCustomType] = useState(false);
  const [pendingDeleteRoleTarget, setPendingDeleteRoleTarget] = useState<{
    key: string;
    label: string;
    isCustom: boolean;
  } | null>(null);
  const [pendingDeleteRealisticTarget, setPendingDeleteRealisticTarget] =
    useState<{
      key: string;
      label: string;
      isCustom: boolean;
    } | null>(null);
  const [restoreStdIconsChoiceOpen, setRestoreStdIconsChoiceOpen] =
    useState(false);
  const [restoreRealIconsChoiceOpen, setRestoreRealIconsChoiceOpen] =
    useState(false);

  const [adminSelectiveMergeTarget, setAdminSelectiveMergeTarget] = useState<{
    fileName: string;
    rawText: string;
  } | null>(null);

  const [pendingAdminJsonImport, setPendingAdminJsonImport] = useState<{
    fileName: string;
    rawText: string;
  } | null>(null);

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
      setSyncIntervalInput(settings.autoSyncIntervalMinutes ?? 5);
      setInactiveDaysInput(settings.multiDeviceInactiveDaysThreshold ?? 14);
      setEditableRules(settings.subnetColorRules.map((r) => ({ ...r })));
    }
  }, [settings]);

  useEffect(() => {
    void getBrowserStorageStatus().then(setStorageStatus);
    void getLinkedDirectoryHandle().then((h) => {
      if (h) setLinkedFolderName(h.name);
    });
    const loadMulti = () => {
      void readMultiDeviceActivityReport({
        inactiveDaysThreshold: settings?.multiDeviceInactiveDaysThreshold ?? 14,
        ensureOwnRecord: true,
      }).then(setAdminMultiReport);
    };
    loadMulti();
    window.addEventListener('pspnet-multidevice-updated', loadMulti);
    window.addEventListener('pspnet-force-sync-recheck', loadMulti);
    const unsubUndo = deletionUndoManager.subscribe(() => {
      setUndoEntries(deletionUndoManager.getAll());
    });
    return () => {
      unsubUndo();
      window.removeEventListener('pspnet-multidevice-updated', loadMulti);
      window.removeEventListener('pspnet-force-sync-recheck', loadMulti);
    };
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
      const stamp = getSpainFileTimestamp(true);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PSPnet_Backup_${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      await refreshSettings();
      setFeedback(
        `Copia «PSPnet_Backup_${stamp}.json» exportada con hora oficial de España.`
      );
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
      // Validar estructura antes de pedir confirmación
      await compareSnapshotJsonWithLocalDb(file.name, text);
      setPendingAdminJsonImport({ fileName: file.name, rawText: text });
    } catch (err) {
      setRuleError(
        err instanceof Error
          ? err.message
          : 'El archivo JSON seleccionado no tiene un formato válido.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const executeConfirmedAdminJsonImport = async () => {
    if (!pendingAdminJsonImport) return;
    const target = pendingAdminJsonImport;
    setPendingAdminJsonImport(null);
    try {
      await storageMaintenanceRepository.importFullSnapshot(target.rawText);
      await refreshSettings();
      await refreshStorageQuota();
      setComparisonResult(null);
      setFeedback(`Copia JSON «${target.fileName}» restaurada y sincronizada en verde.`);
    } catch (err) {
      setRuleError(
        err instanceof Error
          ? err.message
          : 'El archivo seleccionado no pudo importarse.'
      );
    }
  };

  const refreshAdminMultiReport = async (interactive = false) => {
    const rep = await readMultiDeviceActivityReport({
      inactiveDaysThreshold: settings?.multiDeviceInactiveDaysThreshold ?? 14,
      ensureOwnRecord: true,
      interactivePermission: interactive,
    });
    setAdminMultiReport(rep);
    return rep;
  };

  const handleLinkFolderInAdmin = async () => {
    setRuleError(null);
    try {
      const handle = await pickAndLinkLocalBackupFolder();
      setLinkedFolderName(handle.name);
      await refreshAdminMultiReport(true);
      window.dispatchEvent(new CustomEvent('pspnet-force-sync-recheck'));
      setFeedback(
        `Carpeta «${handle.name}» vinculada y subcarpeta _pspnet_sync_control lista.`
      );
    } catch (err) {
      if (err instanceof Error && err.name !== 'AbortError') {
        setRuleError(err.message);
      }
    }
  };

  const executeDirectSaveToFolderInAdmin = async () => {
    setConfirmAdminSaveOverPeer(false);
    setRuleError(null);
    try {
      const saved = await exportSnapshotDirectlyToLinkedFolder();
      await refreshSettings();
      await refreshAdminMultiReport(false);
      window.dispatchEvent(
        new CustomEvent('pspnet-force-sync-recheck', {
          detail: { syncedFileName: saved },
        })
      );
      setFeedback(
        `Copia «${saved}» guardada directamente en la carpeta vinculada.`
      );
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'No se pudo escribir en carpeta.'
      );
    }
  };

  const handleSaveDirectlyToFolder = async () => {
    const rep = await refreshAdminMultiReport(false);
    if (rep.peersWithPendingChanges.length > 0) {
      setConfirmAdminSaveOverPeer(true);
      return;
    }
    await executeDirectSaveToFolderInAdmin();
  };

  const handleSaveInactiveDays = async (e: React.FormEvent) => {
    e.preventDefault();
    const clamped = Math.max(1, Math.min(365, Math.round(inactiveDaysInput)));
    setInactiveDaysInput(clamped);
    await updateVisualPreferences({
      multiDeviceInactiveDaysThreshold: clamped,
    });
    await refreshAdminMultiReport(false);
    setFeedback(
      `Auto-ocultación de equipos inactivos sin cambios fijada en ${clamped} día(s).`
    );
  };

  const handleCompareManualFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const cmp = await compareSnapshotJsonWithLocalDb(file.name, text);
      setComparisonResult(cmp);
      if (!cmp.discrepancyReport.identicalData) setAdminInspectorOpen(true);
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'JSON no válido para comparar.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveSyncInterval = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeMin = Math.max(1, Math.min(240, Math.round(syncIntervalInput)));
    await updateVisualPreferences({ autoSyncIntervalMinutes: safeMin });
    setFeedback(
      `Intervalo de revisión automática de sincronización fijado en ${safeMin} min.`
    );
  };

  const handleConfirmFactoryReset = async () => {
    setConfirmResetOpen(false);
    try {
      await storageMaintenanceRepository.resetAllApplicationData();
      await refreshSettings();
      await refreshStorageQuota();
      setFeedback('Reset completado: aplicación limpia desde cero.');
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

  const handleUploadRoleIconDirect = async (
    roleKey: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readAndResizeIconImageFile(file);
      const customTypes = settings?.customDeviceTypes ?? [];
      const isCustom = customTypes.some((t) => t.key === roleKey);
      if (isCustom) {
        const nextCustom = customTypes.map((t) =>
          t.key === roleKey ? { ...t, iconSpec: dataUrl } : t
        );
        await updateVisualPreferences({ customDeviceTypes: nextCustom });
      } else {
        const nextIcons = {
          ...(settings?.roleDefaultIcons ?? {}),
          [roleKey]: dataUrl,
        };
        await updateVisualPreferences({ roleDefaultIcons: nextIcons });
      }
      setFeedback(
        `Imagen personalizada asignada a «${getRoleDisplayLabel(roleKey, settings?.roleCustomLabels, settings?.customDeviceTypes)}».`
      );
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'No se pudo cargar la imagen.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveRoleModal = async (
    roleKey: string,
    result: { iconSpec: string; customLabel?: string; textColor?: string }
  ) => {
    const customTypes = settings?.customDeviceTypes ?? [];
    const existingCustom = customTypes.find((t) => t.key === roleKey);

    if (existingCustom) {
      const nextCustom: CustomDeviceTypeDefinition[] = customTypes.map((t) =>
        t.key === roleKey
          ? {
              ...t,
              label: result.customLabel || t.label,
              iconSpec: result.iconSpec,
              textColor: result.textColor,
            }
          : t
      );
      await updateVisualPreferences({ customDeviceTypes: nextCustom });
      setFeedback('Tipo personalizado actualizado.');
      return;
    }

    const nextIcons = {
      ...(settings?.roleDefaultIcons ?? {}),
      [roleKey]: result.iconSpec,
    };
    const nextLabels = { ...(settings?.roleCustomLabels ?? {}) };
    if (result.customLabel) {
      nextLabels[roleKey] = result.customLabel;
    }
    const nextColors = { ...(settings?.roleTextColors ?? {}) };
    if (result.textColor) {
      nextColors[roleKey] = result.textColor;
    } else {
      delete nextColors[roleKey];
    }

    await updateVisualPreferences({
      roleDefaultIcons: nextIcons,
      roleCustomLabels: nextLabels,
      roleTextColors: nextColors,
    });
    setFeedback('Icono, nombre y color actualizados.');
  };

  const handleCreateNewCustomType = async (result: {
    iconSpec: string;
    customLabel?: string;
    textColor?: string;
  }) => {
    const label = (result.customLabel || 'Nuevo Dispositivo').trim();
    const key = `custom_${generateId().slice(0, 8)}`;
    const stdSpec = result.iconSpec || 'server';
    const mappedRealisticKey = mapStandardIconToDefaultRealisticKey(stdSpec);

    const nextCustom: CustomDeviceTypeDefinition[] = [
      ...(settings?.customDeviceTypes ?? []),
      {
        key,
        label,
        iconSpec: stdSpec,
        textColor: result.textColor,
      },
    ];
    const nextRealisticMap = {
      ...(settings?.realisticRoleIcons ?? {}),
      [key]: mappedRealisticKey,
    };
    await updateVisualPreferences({
      customDeviceTypes: nextCustom,
      realisticRoleIcons: nextRealisticMap,
    });
    setCreatingNewCustomType(false);
    setFeedback(
      `Nuevo tipo «${label}» creado y sincronizado con desplegables de dispositivos e Iconos Realistas.`
    );
  };

  const executeConfirmedDeleteRoleIcon = async () => {
    if (!pendingDeleteRoleTarget) return;
    const { key, label, isCustom } = pendingDeleteRoleTarget;
    setPendingDeleteRoleTarget(null);

    if (isCustom) {
      const foundCustom = (settings?.customDeviceTypes ?? []).find(
        (t) => t.key === key
      );
      const nextCustom = (settings?.customDeviceTypes ?? []).filter(
        (t) => t.key !== key
      );
      const nextRealisticMap = { ...(settings?.realisticRoleIcons ?? {}) };
      delete nextRealisticMap[key];
      const nextRoleIcons = { ...(settings?.roleDefaultIcons ?? {}) };
      delete nextRoleIcons[key];
      const nextLabels = { ...(settings?.roleCustomLabels ?? {}) };
      delete nextLabels[key];
      const nextColors = { ...(settings?.roleTextColors ?? {}) };
      delete nextColors[key];

      const reassigned = await deviceRepository.reassignCustomRoleToOther(key);
      await updateVisualPreferences({
        customDeviceTypes: nextCustom,
        deletedCustomDeviceTypes: foundCustom
          ? [...(settings?.deletedCustomDeviceTypes ?? []), foundCustom]
          : settings?.deletedCustomDeviceTypes ?? [],
        realisticRoleIcons: nextRealisticMap,
        roleDefaultIcons: nextRoleIcons,
        roleCustomLabels: nextLabels,
        roleTextColors: nextColors,
      });
      setFeedback(
        reassigned > 0
          ? `Tipo «${label}» eliminado y ${reassigned} dispositivo(s) reasignados a «Otro dispositivo».`
          : `Tipo «${label}» eliminado (podrás decidir si recuperarlo al pulsar Restaurar).`
      );
    } else {
      const curRemoved = settings?.removedDefaultDeviceRoles ?? [];
      if (!curRemoved.includes(key)) {
        await updateVisualPreferences({
          removedDefaultDeviceRoles: [...curRemoved, key],
        });
      }
      setFeedback(
        `Icono/tipo «${label}» eliminado del catálogo activo (recuperable al restaurar).`
      );
    }
  };

  const executeRestoreStdIcons = async (includeDeleted: boolean) => {
    setRestoreStdIconsChoiceOpen(false);
    await settingsRepository.resetRoleDefaultIcons();
    if (includeDeleted) {
      const mergedCustom = [
        ...(settings?.customDeviceTypes ?? []),
        ...(settings?.deletedCustomDeviceTypes ?? []),
      ];
      const seen = new Set<string>();
      const uniqueCustom = mergedCustom.filter((c) => {
        if (seen.has(c.key)) return false;
        seen.add(c.key);
        return true;
      });
      await updateVisualPreferences({
        roleCustomLabels: {},
        roleTextColors: {},
        removedDefaultDeviceRoles: [],
        customDeviceTypes: uniqueCustom,
        deletedCustomDeviceTypes: [],
      });
      await refreshSettings();
      setFeedback(
        'Iconos por defecto restaurados incluyendo todos los iconos eliminados.'
      );
    } else {
      await updateVisualPreferences({
        roleCustomLabels: {},
        roleTextColors: {},
      });
      await refreshSettings();
      setFeedback(
        'Configuración de iconos por defecto restaurada sin recuperar los iconos eliminados.'
      );
    }
  };

  const executeConfirmedDeleteRealisticIcon = async () => {
    if (!pendingDeleteRealisticTarget) return;
    const { key: rKey, label, isCustom } = pendingDeleteRealisticTarget;
    setPendingDeleteRealisticTarget(null);

    const nextRealisticMap = { ...(settings?.realisticRoleIcons ?? {}) };
    for (const [roleK, assignedSpec] of Object.entries(nextRealisticMap)) {
      if (assignedSpec === rKey) {
        delete nextRealisticMap[roleK];
      }
    }

    if (isCustom) {
      const foundCustom = (settings?.customRealisticIcons ?? []).find(
        (x) => x.key === rKey
      );
      const nextList = (settings?.customRealisticIcons ?? []).filter(
        (x) => x.key !== rKey
      );
      await updateVisualPreferences({
        customRealisticIcons: nextList,
        deletedCustomRealisticIcons: foundCustom
          ? [...(settings?.deletedCustomRealisticIcons ?? []), foundCustom]
          : settings?.deletedCustomRealisticIcons ?? [],
        realisticRoleIcons: nextRealisticMap,
      });
    } else {
      const curRemoved = settings?.removedDefaultRealisticIconKeys ?? [];
      await updateVisualPreferences({
        removedDefaultRealisticIconKeys: curRemoved.includes(rKey)
          ? curRemoved
          : [...curRemoved, rKey],
        realisticRoleIcons: nextRealisticMap,
      });
    }
    setFeedback(
      `Icono realista «${label}» eliminado (podrás decidir si recuperarlo al pulsar Restaurar).`
    );
  };

  const executeRestoreRealIcons = async (includeDeleted: boolean) => {
    setRestoreRealIconsChoiceOpen(false);
    if (includeDeleted) {
      const mergedCustom = [
        ...(settings?.customRealisticIcons ?? []),
        ...(settings?.deletedCustomRealisticIcons ?? []),
      ];
      const seen = new Set<string>();
      const uniqueCustom = mergedCustom.filter((c) => {
        if (seen.has(c.key)) return false;
        seen.add(c.key);
        return true;
      });
      await updateVisualPreferences({
        realisticRoleIcons: { ...DEFAULT_REALISTIC_ROLE_ICONS },
        realisticCatalogCustomLabels: {},
        realisticCatalogCustomImages: {},
        removedDefaultRealisticIconKeys: [],
        customRealisticIcons: uniqueCustom,
        deletedCustomRealisticIcons: [],
      });
      setFeedback(
        'Catálogo de iconos realistas restaurado incluyendo todos los iconos eliminados.'
      );
    } else {
      await updateVisualPreferences({
        realisticRoleIcons: { ...DEFAULT_REALISTIC_ROLE_ICONS },
        realisticCatalogCustomLabels: {},
        realisticCatalogCustomImages: {},
      });
      setFeedback(
        'Configuración de iconos realistas restaurada sin recuperar los iconos eliminados.'
      );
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

  const customDeviceTypes = settings?.customDeviceTypes ?? [];
  const clusterBoxColor = settings?.clusterBoxColorHex ?? '#f59e0b';
  const freeLinkDefaultColor = settings?.freeLinkDefaultColorHex ?? '#0ea5e9';
  const interPlantDefaultColor =
    settings?.interPlantLinkDefaultColorHex ?? '#ec4899';
  const interPlantDefaultDash =
    settings?.interPlantLinkDefaultDashStyle ?? 'solid';
  const interPlantDefaultLabel =
    settings?.interPlantLinkDefaultLabel ?? 'enlace';
  const cabinetDefaultColor = settings?.cabinetDefaultColorHex ?? '#a855f7';
  const cabinetDefaultBorderStyle =
    settings?.cabinetDefaultBorderStyle ?? 'dashed';
  const pdfDefaultTheme = settings?.pdfDefaultTheme ?? 'light';

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Administración y Sincronización
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Sincronización automática con carpeta JSON, copias/reset, cola de deshacer, catálogo ampliable de iconos y reglas globales.
          </p>
        </div>

        {/* Estado técnico local (IndexedDB + Estado Offline PWA + Instalar App) trasladado a la cabecera de Administración */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-sm dark:border-[#223042] dark:bg-[#121a24]">
          <div className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
            <Database className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>
              IndexedDB · v{CURRENT_SCHEMA_VERSION} (App v{APP_VERSION})
            </span>
          </div>

          <span className="text-slate-300 dark:text-slate-700">|</span>

          {!isOnline ? (
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
              <WifiOff className="h-3.5 w-3.5" />
              <span>Sin red · Modo Offline activo</span>
            </span>
          ) : isStandalone || swReady ? (
            <span
              title="Todos los archivos de la aplicación están guardados en la caché local del navegador (Service Worker) para poder abrirla sin internet."
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <span>✓ App Offline lista</span>
            </span>
          ) : (
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-400">
              PWA Local
            </span>
          )}

          {canInstall && !isStandalone && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              title="Instalar PSPnet Manager en escritorio o tablet para abrirla en campo sin internet"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1 text-[11px] font-bold text-slate-950 shadow-sm transition hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Instalar App</span>
            </button>
          )}
        </div>
      </div>

      <FloatingTopNotice
        message={ruleError ?? feedback}
        variant={ruleError ? 'error' : 'success'}
        durationMs={ruleError ? 30000 : 8500}
        onClose={() => {
          if (ruleError) setRuleError(null);
          else setFeedback(null);
        }}
      />

      {/* SECCIÓN 1 REORDENADA: SINCRONIZACIÓN CON JSON LOCAL, COPIAS Y CONTROL MULTI-DISPOSITIVO */}
      <section
        id="admin-sec-sync"
        className="scroll-mt-28 space-y-5 rounded-2xl border border-emerald-500/30 bg-white p-6 shadow-sm dark:border-emerald-500/25 dark:bg-[#121a24]"
      >
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FolderSync className="h-5 w-5 text-emerald-500" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Sincronización con JSON local, Copias y Control Multi-dispositivo
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {linkedFolderName ? (
                <>
                  Carpeta vinculada:{' '}
                  <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                    {linkedFolderName}
                  </strong>{' '}
                  (control multi-navegador activo sin colisiones en{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-[#212e40]">
                    _pspnet_sync_control/
                  </code>
                  ).
                </>
              ) : (
                'Vincula una carpeta de tu PC o unidad compartida (Drive/OneDrive/Red) para revisar discrepancias y coordinar cambios entre navegadores.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDirectoryPickerSupported() && (
              <button
                type="button"
                onClick={() => void handleLinkFolderInAdmin()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
              >
                <FolderSync className="h-3.5 w-3.5 text-emerald-500" />
                <span>
                  {linkedFolderName ? 'Cambiar carpeta PC' : 'Vincular carpeta PC'}
                </span>
              </button>
            )}

            {linkedFolderName && !readOnly && (
              <button
                type="button"
                onClick={() => void handleSaveDirectlyToFolder()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Guardar en carpeta</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleExportAllJson()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar JSON</span>
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300">
              <Upload className="h-3.5 w-3.5" />
              <span>Importar JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={readOnly}
                onChange={(e) => void handleImportAllJson(e)}
                className="hidden"
              />
            </label>

            <label
              title="Importar o fusionar únicamente las instalaciones elegidas de un JSON sin pisar el resto de tus parques locales"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-indigo-500/45 bg-indigo-500/10 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-500/20 dark:text-indigo-200"
            >
              <GitMerge className="h-3.5 w-3.5 text-indigo-500" />
              <span>Fusionar parques JSON…</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={readOnly}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const text = await file.text();
                    setAdminSelectiveMergeTarget({
                      fileName: file.name,
                      rawText: text,
                    });
                  } finally {
                    e.target.value = '';
                  }
                }}
                className="hidden"
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300">
              <FileSearch className="h-3.5 w-3.5" />
              <span>Comparar JSON…</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleCompareManualFile(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-500/20 dark:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Resetear a cero</span>
            </button>
          </div>
        </div>

        {/* Bloque de parámetros de sincronización periódica y caducidad de equipos inactivos */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={settings?.autoSyncCheckEnabled ?? true}
                onChange={(e) =>
                  void updateVisualPreferences({
                    autoSyncCheckEnabled: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-500"
              />
              <span>Revisión automática al abrir y periódica</span>
            </label>

            <form
              onSubmit={handleSaveSyncInterval}
              className="flex items-center gap-2"
            >
              <label
                htmlFor="sync-interval-min"
                className="text-slate-600 dark:text-slate-400"
              >
                Cada (min):
              </label>
              <input
                id="sync-interval-min"
                type="number"
                min={1}
                max={240}
                disabled={readOnly || !(settings?.autoSyncCheckEnabled ?? true)}
                value={syncIntervalInput}
                onChange={(e) => setSyncIntervalInput(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
              <button
                type="submit"
                disabled={readOnly || !(settings?.autoSyncCheckEnabled ?? true)}
                className="rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                Aplicar
              </button>
            </form>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
            <div>
              <span className="block font-semibold text-slate-800 dark:text-slate-200">
                Auto-ocultar otros equipos inactivos (sólo si tienen 0 cambios pendientes)
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Los equipos con cambios sin exportar nunca se ocultan automáticamente.
              </span>
            </div>

            <form
              onSubmit={handleSaveInactiveDays}
              className="flex items-center gap-2"
            >
              <label
                htmlFor="inactive-days-threshold"
                className="text-slate-600 dark:text-slate-400"
              >
                Tras (días):
              </label>
              <input
                id="inactive-days-threshold"
                type="number"
                min={1}
                max={365}
                disabled={readOnly}
                value={inactiveDaysInput}
                onChange={(e) => setInactiveDaysInput(Number(e.target.value))}
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
              <button
                type="submit"
                disabled={readOnly}
                className="rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                Guardar
              </button>
            </form>
          </div>
        </div>

        {/* Panel completo de Identidad (Alias editable) y Tabla de Dispositivos Registrados */}
        <MultiDeviceActivityPanel
          report={adminMultiReport}
          compact={false}
          readOnly={readOnly}
          inactiveDaysThreshold={
            settings?.multiDeviceInactiveDaysThreshold ?? 14
          }
          onRefreshRequested={() => void refreshAdminMultiReport(false)}
          onFeedback={(msg) => setFeedback(msg)}
        />

        {comparisonResult && (
          <div className="space-y-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                Comparación con <strong>{comparisonResult.fileName}</strong> (
                {formatDateTimeEs(comparisonResult.fileExportedAt)}):{' '}
                <strong>
                  {comparisonResult.discrepancyReport.identicalData
                    ? '0 discrepancias (100 % idéntico).'
                    : `${comparisonResult.discrepancyReport.totalDiscrepancies} diferencia(s) detectada(s).`}
                </strong>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {!comparisonResult.discrepancyReport.identicalData && (
                  <button
                    type="button"
                    onClick={() => setAdminInspectorOpen(true)}
                    className="rounded-lg border border-sky-500/50 bg-white px-3 py-1 font-bold text-sky-800 hover:bg-sky-50 dark:bg-[#182230] dark:text-sky-200"
                  >
                    Ver detalle campo a campo…
                  </button>
                )}
                {!comparisonResult.discrepancyReport.identicalData &&
                  !readOnly && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAdminJsonImport({
                          fileName: comparisonResult.fileName,
                          rawText: comparisonResult.rawJsonText,
                        })
                      }
                      className="rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950"
                    >
                      Importar este JSON
                    </button>
                  )}
              </div>
            </div>
            {comparisonResult.discrepancyReport.summaryLines.length > 0 && (
              <ul className="list-inside list-disc text-[11px] text-slate-700 dark:text-slate-300">
                {comparisonResult.discrepancyReport.summaryLines.map(
                  (l, idx) => (
                    <li key={idx}>{l}</li>
                  )
                )}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* SECCIÓN 2: ELEMENTOS ELIMINADOS PENDIENTES DE DESHACER (CON ICONO) */}
      <section id="admin-sec-undo" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <Undo2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Elementos eliminados pendientes de deshacer ({undoEntries.length} / máx. {MAX_UNDO_HISTORY_ITEMS})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recupera cualquiera de los últimos {MAX_UNDO_HISTORY_ITEMS} borrados aunque el aviso flotante de 5 segundos ya haya desaparecido.
              </p>
            </div>
          </div>
          {undoEntries.length > 0 && !readOnly && (
            <button
              type="button"
              onClick={() => deletionUndoManager.clear()}
              className="self-start rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-[#2a3a4e] dark:text-slate-300"
            >
              Vaciar historial
            </button>
          )}
        </div>

        {undoEntries.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            No hay elementos eliminados recientes en la cola de recuperación.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {undoEntries.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs dark:border-[#223042] dark:bg-[#182230]"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {entry.label}
                  </span>
                  <span className="ml-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {formatDateTimeEs(entry.deletedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={async () => {
                      setRuleError(null);
                      try {
                        await deletionUndoManager.undoById(entry.id);
                        setFeedback(`Restaurado correctamente: «${entry.label}».`);
                      } catch (err) {
                        setRuleError(
                          err instanceof Error
                            ? err.message
                            : 'No se pudo restaurar el elemento.'
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>Deshacer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deletionUndoManager.removeEntryById(entry.id)}
                    title="Descartar de la cola"
                    className="rounded p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECCIÓN 4: INDEXEDDB + PREFERENCIAS DE TEMA Y EXPORTACIÓN PDF (CLARO / OSCURO) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Uso y liberación de espacio en IndexedDB
            </h2>
          </div>

          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Base de datos:</dt>
              <dd className="font-mono font-semibold">{DEFAULT_DB_NAME} (v{settings?.schemaVersion ?? 2})</dd>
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
                  {stats.installations} plantas · {stats.devices} eq. · {stats.windTurbines} aeros · {stats.ipAddresses} IPs
                </dd>
              </div>
            )}
          </dl>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handlePruneSnapshots()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-200"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>Limpiar snapshots inactivos</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handlePruneLogs()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-200"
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

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Preferencias de interfaz y exportación PDF de esquemas
            </h2>
          </div>

          <div className="mt-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Tema visual de la aplicación
              </span>
              <div className="inline-flex rounded-xl border border-slate-300 p-1 dark:border-[#2a3a4e]">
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

            {/* Opción configurable para exportar los PDF de esquemas en Modo Claro profesional por defecto o Modo Oscuro */}
            <div className="flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-500/[0.06] dark:bg-[#182230] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <FileDown className="h-4 w-4 text-sky-500" />
                <div>
                  <span className="block font-bold text-slate-900 dark:text-white">
                    Modo por defecto al exportar Esquemas en PDF
                  </span>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                    También podrás elegirlo al momento desde el botón PDF en Esquemas
                  </span>
                </div>
              </div>
              <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5 dark:border-[#2a3a4e] dark:bg-[#182230]">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    void updateVisualPreferences({ pdfDefaultTheme: 'light' })
                  }
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    pdfDefaultTheme === 'light'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Claro
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    void updateVisualPreferences({ pdfDefaultTheme: 'dark' })
                  }
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                    pdfDefaultTheme === 'dark'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Oscuro
                </button>
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs dark:border-[#223042] dark:bg-[#182230]">
              <span className="font-bold text-slate-900 dark:text-white">
                Mostrar IDs técnicos internos (UUID)
              </span>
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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

      {/* SECCIÓN 4: REGLAS GLOBALES DE COLOR POR RANGO CIDR */}
      <section id="admin-sec-cidr" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Network className="h-5 w-5 text-emerald-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Reglas globales de color por rango CIDR
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                «Restaurar colores iniciales» restablece únicamente los colores base sin eliminar tus reglas CIDR creadas manualmente.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={readOnly}
            onClick={async () => {
              const updatedSettings =
                await settingsRepository.resetSubnetColorRules();
              setEditableRules(
                updatedSettings.subnetColorRules.map((r) => ({ ...r }))
              );
              await refreshSettings();
              setFeedback(
                'Colores iniciales CIDR restaurados conservando todas tus reglas personalizadas.'
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar colores iniciales</span>
          </button>
        </div>

        {/* Botón Añadir regla CIDR colocado JUSTO ENCIMA del listado de reglas CIDR con sus IPs */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
            Reglas activas de subred IPv4 / CIDR ({editableRules.length})
          </span>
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Añadir regla CIDR</span>
          </button>
        </div>

        <form onSubmit={handleSaveRules} className="mt-2.5 space-y-2.5">
          {editableRules.map((rule) => (
            <div
              key={rule.id}
              className="grid grid-cols-1 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-12 dark:border-[#223042] dark:bg-[#182230]"
            >
              <div className="flex items-center gap-2 sm:col-span-2">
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
                  className="h-7 w-9 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5 dark:border-[#2a3a4e]"
                />
                <div className="flex flex-wrap gap-1">
                  {usedColors.slice(0, 5).map((uc) => (
                    <button
                      key={uc.hex}
                      type="button"
                      title={`Usar ${uc.label}`}
                      onClick={() =>
                        handleRuleChange(rule.id, { colorHex: uc.hex })
                      }
                      style={{ backgroundColor: uc.hex }}
                      className="h-3 w-3 rounded-full border border-black/20"
                    />
                  ))}
                </div>
              </div>

              <div className="sm:col-span-4">
                <input
                  type="text"
                  disabled={readOnly}
                  value={rule.cidr}
                  onChange={(e) =>
                    handleRuleChange(rule.id, { cidr: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>

              <div className="sm:col-span-5">
                <input
                  type="text"
                  disabled={readOnly}
                  value={rule.label}
                  onChange={(e) =>
                    handleRuleChange(rule.id, { label: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-1 sm:col-span-1">
                <button
                  type="button"
                  disabled={readOnly}
                  title="Restaurar color predeterminado de esta regla CIDR"
                  onClick={() => {
                    const baseMatch =
                      DEFAULT_SUBNET_COLOR_RULES.find(
                        (d) => d.id === rule.id || d.cidr === rule.cidr
                      );
                    const defHex = baseMatch ? baseMatch.colorHex : '#a855f7';
                    handleRuleChange(rule.id, { colorHex: defHex });
                  }}
                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    setEditableRules((prev) =>
                      prev.filter((r) => r.id !== rule.id)
                    )
                  }
                  title="Eliminar regla CIDR"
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

      {/* SECCIÓN INDEPENDIENTE: COLORES DE ICONO SEGÚN TIPOLOGÍA DE INSTALACIÓN, ARMARIOS Y ELEMENTOS COMBINADOS */}
      <section id="admin-sec-colors" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-emerald-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Colores según Tipología, Recuadros de Armarios y Elementos Combinados
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configura los colores globales de tipologías, recuadros predeterminados de armarios (Esquema Con Armarios), agrupaciones combinadas y líneas libres.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={readOnly}
            onClick={async () => {
              await updateVisualPreferences({
                installationTypeColors: { ...DEFAULT_INSTALLATION_TYPE_COLORS },
                clusterBoxColorHex: '#f59e0b',
                freeLinkDefaultColorHex: '#0ea5e9',
                interPlantLinkDefaultColorHex: '#ec4899',
                interPlantLinkDefaultDashStyle: 'solid',
                interPlantLinkDefaultLabel: 'enlace',
                cabinetDefaultColorHex: '#a855f7',
                cabinetDefaultBorderStyle: 'dashed',
              });
              setFeedback(
                'Colores de tipologías, recuadros de armarios, elementos combinados y líneas libres restaurados.'
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar colores</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {/* 1. Recuadros de Armarios con botón circular individual de restaurar */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="block font-bold text-slate-900 dark:text-white">
                  Color y borde predeterminado de Recuadros de Armarios
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Para los esquemas «Con armarios».
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <select
                  disabled={readOnly}
                  value={cabinetDefaultBorderStyle}
                  onChange={(e) =>
                    void updateVisualPreferences({
                      cabinetDefaultBorderStyle:
                        e.target.value as CabinetBorderStyle,
                    })
                  }
                  aria-label="Estilo de borde predeterminado de armarios"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="dashed">Discontinuo</option>
                  <option value="solid">Continuo</option>
                  <option value="dotted">Punteado</option>
                </select>
                <button
                  type="button"
                  disabled={readOnly}
                  title="Restaurar color y borde predeterminado de armarios"
                  onClick={async () => {
                    await updateVisualPreferences({
                      cabinetDefaultColorHex: '#a855f7',
                      cabinetDefaultBorderStyle: 'dashed',
                    });
                    setFeedback('Color y borde de armarios restaurados.');
                  }}
                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <AppColorPalettePicker
              value={cabinetDefaultColor}
              onChange={(hex) =>
                void updateVisualPreferences({ cabinetDefaultColorHex: hex })
              }
              disabled={readOnly}
              compact
            />
          </div>

          {/* 2. Elementos combinados con botón circular individual de restaurar */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Layers
                  className="h-5 w-5 shrink-0"
                  style={{ color: clusterBoxColor }}
                />
                <div>
                  <span className="block font-bold text-slate-900 dark:text-white">
                    Color global de recuadros de elementos combinados
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Borde, icono y etiquetas de agrupaciones contraídas.
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={readOnly}
                title="Restaurar color de elementos combinados"
                onClick={async () => {
                  await updateVisualPreferences({ clusterBoxColorHex: '#f59e0b' });
                  setFeedback('Color de elementos combinados restaurado.');
                }}
                className="shrink-0 rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            <AppColorPalettePicker
              value={clusterBoxColor}
              onChange={(hex) =>
                void updateVisualPreferences({ clusterBoxColorHex: hex })
              }
              disabled={readOnly}
              compact
            />
          </div>

          {/* 3. Líneas de iconos libres con botón circular individual de restaurar */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Network
                  className="h-5 w-5 shrink-0"
                  style={{ color: freeLinkDefaultColor }}
                />
                <div>
                  <span className="block font-bold text-slate-900 dark:text-white">
                    Color predeterminado de líneas de iconos libres
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Enlaces de iconos sin dispositivo (ej. Nube WAN).
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={readOnly}
                title="Restaurar color de líneas de iconos libres"
                onClick={async () => {
                  await updateVisualPreferences({
                    freeLinkDefaultColorHex: '#0ea5e9',
                  });
                  setFeedback('Color de líneas de iconos libres restaurado.');
                }}
                className="shrink-0 rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            <AppColorPalettePicker
              value={freeLinkDefaultColor}
              onChange={(hex) =>
                void updateVisualPreferences({ freeLinkDefaultColorHex: hex })
              }
              disabled={readOnly}
              compact
            />
          </div>

          {/* 4. Líneas de Interconexión entre plantas (por defecto rosa #ec4899 y etiqueta «enlace») */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="block font-bold text-slate-900 dark:text-white">
                  Línea de Interconexión entre plantas
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Color, trazo y etiqueta por defecto (ej. «enlace»).
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <select
                  disabled={readOnly}
                  value={interPlantDefaultDash}
                  onChange={(e) =>
                    void updateVisualPreferences({
                      interPlantLinkDefaultDashStyle:
                        e.target.value as EdgeLineDashStyle,
                    })
                  }
                  aria-label="Trazo predeterminado de línea de interconexión"
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="solid">Continuo</option>
                  <option value="dashed">Discontinuo</option>
                  <option value="dotted">Punteado</option>
                </select>
                <button
                  type="button"
                  disabled={readOnly}
                  title="Restaurar estilo predeterminado de línea de interconexión (rosa y «enlace»)"
                  onClick={async () => {
                    await updateVisualPreferences({
                      interPlantLinkDefaultColorHex: '#ec4899',
                      interPlantLinkDefaultDashStyle: 'solid',
                      interPlantLinkDefaultLabel: 'enlace',
                    });
                    setFeedback(
                      'Estilo de línea de interconexión restaurado (rosa · «enlace»).'
                    );
                  }}
                  className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Etiqueta:
              </span>
              <input
                type="text"
                disabled={readOnly}
                value={interPlantDefaultLabel}
                onChange={(e) =>
                  void updateVisualPreferences({
                    interPlantLinkDefaultLabel: e.target.value,
                  })
                }
                placeholder="enlace"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
              />
            </div>

            <AppColorPalettePicker
              value={interPlantDefaultColor}
              onChange={(hex) =>
                void updateVisualPreferences({
                  interPlantLinkDefaultColorHex: hex,
                })
              }
              disabled={readOnly}
              compact
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[...INSTALLATION_TYPES]
            .sort((a, b) =>
              INSTALLATION_TYPE_LABELS[a].localeCompare(
                INSTALLATION_TYPE_LABELS[b],
                'es',
                { sensitivity: 'base' }
              )
            )
            .map((instType: InstallationType) => {
              const currentHex =
                settings?.installationTypeColors?.[instType] ??
                DEFAULT_INSTALLATION_TYPE_COLORS[instType];
              return (
                <div
                  key={instType}
                  className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-[#223042] dark:bg-[#182230]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <InstallationTypeBadge
                        type={instType}
                        typeColors={settings?.installationTypeColors}
                      />
                      <span className="truncate font-bold text-slate-900 dark:text-white">
                        {INSTALLATION_TYPE_LABELS[instType]}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={readOnly}
                      title={`Restaurar color de ${INSTALLATION_TYPE_LABELS[instType]}`}
                      onClick={async () => {
                        await updateVisualPreferences({
                          installationTypeColors: {
                            ...(settings?.installationTypeColors ?? {}),
                            [instType]: DEFAULT_INSTALLATION_TYPE_COLORS[instType],
                          },
                        });
                        setFeedback(
                          `Color de «${INSTALLATION_TYPE_LABELS[instType]}» restaurado.`
                        );
                      }}
                      className="shrink-0 rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <AppColorPalettePicker
                    compact
                    disabled={readOnly}
                    value={currentHex}
                    onChange={(hex) =>
                      void updateVisualPreferences({
                        installationTypeColors: {
                          ...(settings?.installationTypeColors ?? {}),
                          [instType]: hex,
                        },
                      })
                    }
                  />
                </div>
              );
            })}
        </div>
      </section>

      {/* SECCIÓN 3: GESTIÓN DE ICONOS Y CREACIÓN MANUAL DE NUEVOS TIPOS (CON ICONO, SIN PALABRA "FOTO") */}
      <section id="admin-sec-icons-std" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Shapes className="h-5 w-5 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Iconos por defecto y tipos de dispositivo personalizados
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setCreatingNewCustomType(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir icono / tipo manual</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => setRestoreStdIconsChoiceOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                Restaurar todos
                {(settings?.removedDefaultDeviceRoles?.length ?? 0) +
                  (settings?.deletedCustomDeviceTypes?.length ?? 0) >
                0
                  ? ` (${(settings?.removedDefaultDeviceRoles?.length ?? 0) + (settings?.deletedCustomDeviceTypes?.length ?? 0)} elim.)`
                  : ''}
              </span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {buildSortedRoleOptions(
            settings?.roleCustomLabels,
            customDeviceTypes,
            settings?.roleTextColors,
            settings?.removedDefaultDeviceRoles
          ).map((opt) => (
            <div
              key={opt.key}
              className={`flex items-center justify-between gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                opt.isCustom
                  ? 'border-emerald-500/40 bg-emerald-500/[0.06] dark:bg-[#182230]'
                  : 'border-slate-200 bg-slate-50/70 hover:border-emerald-500/40 dark:border-[#223042] dark:bg-[#182230]'
              }`}
            >
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setEditingRoleModal(opt.key)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span className="rounded-lg ring-1 ring-slate-300/60 transition hover:scale-105 hover:ring-emerald-500 dark:ring-slate-700">
                  <DeviceIconBadge
                    role={opt.key}
                    roleDefaultIcons={settings?.roleDefaultIcons}
                    customDeviceTypes={customDeviceTypes}
                    accentColor={opt.textColor || '#10b981'}
                    size="sm"
                  />
                </span>
                <span
                  style={opt.textColor ? { color: opt.textColor } : undefined}
                  className={`truncate ${
                    opt.isCustom
                      ? 'font-bold text-slate-900 dark:text-white'
                      : 'font-semibold text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {opt.label}
                </span>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                <label
                  title="Subir imagen personalizada desde el PC"
                  aria-label={`Subir imagen para ${opt.label}`}
                  className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-emerald-500" />
                  <input
                    type="file"
                    accept="image/*"
                    disabled={readOnly}
                    onChange={(e) =>
                      void handleUploadRoleIconDirect(opt.key, e)
                    }
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    setPendingDeleteRoleTarget({
                      key: opt.key,
                      label: opt.label,
                      isCustom: opt.isCustom,
                    })
                  }
                  title={`Eliminar «${opt.label}»`}
                  className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CATÁLOGO COMPLETO Y EDITABLE DE ICONOS REALISTAS (MODO ESQUEMA SIMPLE) */}
      <section id="admin-sec-icons-real" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Shapes className="h-5 w-5 text-sky-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Iconos Realistas de Dispositivos (Modo Esquema Simple)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Catálogo completo de todos los iconos realistas del sistema ({REALISTIC_ICON_KEYS.length + (settings?.customRealisticIcons?.length ?? 0)} iconos). Pincha en cualquiera para editar su nombre o imagen, o asigna qué icono usa cada tipo de dispositivo.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                setEditingRealisticCatalogItem({
                  iconKey: `custom_real_${generateId().slice(0, 8)}`,
                  labelInput: '',
                  imageOverride: undefined,
                  isNew: true,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir icono realista manual</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => setRestoreRealIconsChoiceOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                Restaurar realistas
                {(settings?.removedDefaultRealisticIconKeys?.length ?? 0) +
                  (settings?.deletedCustomRealisticIcons?.length ?? 0) >
                0
                  ? ` (${(settings?.removedDefaultRealisticIconKeys?.length ?? 0) + (settings?.deletedCustomRealisticIcons?.length ?? 0)} elim.)`
                  : ''}
              </span>
            </button>
          </div>
        </div>

        {/* 1. LISTADO COMPLETO DE TODOS LOS ICONOS REALISTAS ORDENADOS ALFABÉTICAMENTE POR NOMBRE */}
        <div className="mt-4">
          <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
            1. Biblioteca completa de Iconos Realistas ordenada por nombre (pulsa cualquiera para editar nombre o icono):
          </span>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {buildSortedRealisticCatalogEntries(
              settings?.realisticCatalogCustomLabels,
              settings?.realisticCatalogCustomImages,
              settings?.customRealisticIcons,
              settings?.removedDefaultRealisticIconKeys
            ).map((item) => (
              <div
                key={`cat-real-${item.key}`}
                className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                  item.isCustom
                    ? 'border-sky-500/40 bg-sky-500/[0.06] dark:bg-[#182230]'
                    : 'border-slate-200 bg-slate-50/70 hover:border-sky-500/50 dark:border-[#223042] dark:bg-[#182230]'
                }`}
              >
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() =>
                    setEditingRealisticCatalogItem({
                      iconKey: item.key,
                      labelInput: item.label,
                      imageOverride: item.isCustom
                        ? item.previewSpec
                        : settings?.realisticCatalogCustomImages?.[item.key],
                      isNew: false,
                    })
                  }
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <RealisticDeviceIllustration
                    spec={item.previewSpec}
                    className="h-9 w-12 shrink-0"
                  />
                  <span
                    className={`truncate ${
                      item.isCustom
                        ? 'font-bold text-slate-900 dark:text-white'
                        : 'font-semibold text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  {!item.isCustom && (
                    <label
                      title="Subir imagen personalizada para este icono realista"
                      className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-sky-500" />
                      <input
                        type="file"
                        accept="image/*"
                        disabled={readOnly}
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUrl = await readAndResizeIconImageFile(
                              file,
                              160
                            );
                            await updateVisualPreferences({
                              realisticCatalogCustomImages: {
                                ...(settings?.realisticCatalogCustomImages ??
                                  {}),
                                [item.key]: dataUrl,
                              },
                            });
                            setFeedback(
                              `Imagen realista actualizada para «${item.label}».`
                            );
                          } finally {
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  )}

                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      setPendingDeleteRealisticTarget({
                        key: item.key,
                        label: item.label,
                        isCustom: item.isCustom,
                      })
                    }
                    title={`Eliminar icono realista «${item.label}»`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 2. ASIGNACIÓN DE QUÉ ICONO REALISTA UTILIZA CADA TIPO DE DISPOSITIVO (ORDENADO ALFABÉTICAMENTE POR NOMBRE) */}
        <div className="mt-6 border-t border-slate-200 pt-5 dark:border-[#223042]">
          <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
            2. Asignación activa por Tipo de Dispositivo en Esquema Simple (ordenada por nombre):
          </span>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {buildSortedRoleOptions(
              settings?.roleCustomLabels,
              settings?.customDeviceTypes,
              settings?.roleTextColors,
              settings?.removedDefaultDeviceRoles
            ).map((opt) => {
              const currentSpec = resolveRealisticIconSpec(
                opt.key,
                settings?.realisticRoleIcons,
                settings?.realisticCatalogCustomImages,
                settings?.customRealisticIcons
              );
              return (
                <button
                  key={`real-assign-${opt.key}`}
                  type="button"
                  disabled={readOnly}
                  onClick={() => setEditingRealisticRole(opt.key)}
                  className="flex flex-col items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-center transition hover:border-sky-500 dark:border-[#223042] dark:bg-[#182230]"
                >
                  <RealisticDeviceIllustration
                    spec={currentSpec}
                    className="h-10 w-14"
                  />
                  <span className="line-clamp-1 text-[11px] font-bold text-slate-800 dark:text-slate-200">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECCIÓN DE ICONOS DE LOGOS DE TECNÓLOGOS UBICADA JUSTO DEBAJO DE ICONOS REALISTAS */}
      <AdminTechLogosSection
        settings={settings}
        readOnly={readOnly}
        updateVisualPreferences={updateVisualPreferences}
        onFeedback={(msg) => setFeedback(msg)}
        onError={(msg) => setRuleError(msg)}
      />

      {/* Modal para editar el Nombre y/o Imagen de cualquier icono del catálogo realista (o crear uno nuevo) */}
      {editingRealisticCatalogItem !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingRealisticCatalogItem.isNew
                  ? 'Añadir Nuevo Icono Realista'
                  : 'Editar Icono Realista'}
              </h3>
              <div className="flex items-center gap-1.5">
                {!editingRealisticCatalogItem.isNew &&
                  !(settings?.customRealisticIcons ?? []).some(
                    (c) => c.key === editingRealisticCatalogItem.iconKey
                  ) && (
                    <button
                      type="button"
                      title="Restaurar nombre e imagen originales de este icono realista"
                      onClick={async () => {
                        const k = editingRealisticCatalogItem.iconKey;
                        const origLbl =
                          REALISTIC_ICON_LABELS[k as RealisticIconKey] ?? k;
                        const nextLabels = {
                          ...(settings?.realisticCatalogCustomLabels ?? {}),
                        };
                        delete nextLabels[k];
                        const nextImgs = {
                          ...(settings?.realisticCatalogCustomImages ?? {}),
                        };
                        delete nextImgs[k];
                        await updateVisualPreferences({
                          realisticCatalogCustomLabels: nextLabels,
                          realisticCatalogCustomImages: nextImgs,
                        });
                        setEditingRealisticCatalogItem(null);
                        setFeedback(
                          `Icono realista «${origLbl}» restaurado a su diseño original.`
                        );
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Restaurar este icono</span>
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setEditingRealisticCatalogItem(null)}
                  className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#223042] dark:bg-[#182230]">
                <RealisticDeviceIllustration
                  spec={
                    editingRealisticCatalogItem.imageOverride ??
                    (editingRealisticCatalogItem.isNew
                      ? 'real_other_gray'
                      : editingRealisticCatalogItem.iconKey)
                  }
                  className="h-16 w-24"
                />
                <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-500">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Cambiar / Subir imagen (PNG / SVG / WebP)…</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const dataUrl = await readAndResizeIconImageFile(
                        file,
                        160
                      );
                      setEditingRealisticCatalogItem((prev) =>
                        prev ? { ...prev, imageOverride: dataUrl } : null
                      );
                    }}
                  />
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Nombre del icono realista
                </label>
                <input
                  type="text"
                  value={editingRealisticCatalogItem.labelInput}
                  onChange={(e) =>
                    setEditingRealisticCatalogItem((prev) =>
                      prev ? { ...prev, labelInput: e.target.value } : null
                    )
                  }
                  placeholder="Ej. Servidor Rack Industrial…"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setEditingRealisticCatalogItem(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const item = editingRealisticCatalogItem;
                  if (!item) return;
                  const cleanLabel =
                    item.labelInput.trim() || 'Icono Realista Personalizado';
                  if (item.isNew) {
                    const img = item.imageOverride;
                    if (!img) {
                      setRuleError(
                        'Sube una imagen PNG/SVG/WebP para crear un nuevo icono realista manual.'
                      );
                      return;
                    }
                    await updateVisualPreferences({
                      customRealisticIcons: [
                        ...(settings?.customRealisticIcons ?? []),
                        {
                          key: item.iconKey,
                          label: cleanLabel,
                          imageDataUrl: img,
                        },
                      ],
                    });
                  } else {
                    const isCustomEntry = (
                      settings?.customRealisticIcons ?? []
                    ).some((c) => c.key === item.iconKey);
                    if (isCustomEntry) {
                      await updateVisualPreferences({
                        customRealisticIcons: (
                          settings?.customRealisticIcons ?? []
                        ).map((c) =>
                          c.key === item.iconKey
                            ? {
                                ...c,
                                label: cleanLabel,
                                imageDataUrl:
                                  item.imageOverride ?? c.imageDataUrl,
                              }
                            : c
                        ),
                      });
                    } else {
                      const nextLabels = {
                        ...(settings?.realisticCatalogCustomLabels ?? {}),
                        [item.iconKey]: cleanLabel,
                      };
                      const nextImgs = {
                        ...(settings?.realisticCatalogCustomImages ?? {}),
                      };
                      if (item.imageOverride) {
                        nextImgs[item.iconKey] = item.imageOverride;
                      }
                      await updateVisualPreferences({
                        realisticCatalogCustomLabels: nextLabels,
                        realisticCatalogCustomImages: nextImgs,
                      });
                    }
                  }
                  setEditingRealisticCatalogItem(null);
                  setFeedback(`Icono realista «${cleanLabel}» guardado.`);
                }}
                className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500"
              >
                Guardar cambios
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal selector para asignar un Icono Realista del catálogo a un Tipo de Dispositivo */}
      {editingRealisticRole !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Asignar icono realista a «
                {getRoleDisplayLabel(
                  editingRealisticRole,
                  settings?.roleCustomLabels,
                  settings?.customDeviceTypes
                )}
                »
              </h3>
              <button
                type="button"
                onClick={() => setEditingRealisticRole(null)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {buildSortedRealisticCatalogEntries(
                settings?.realisticCatalogCustomLabels,
                settings?.realisticCatalogCustomImages,
                settings?.customRealisticIcons,
                settings?.removedDefaultRealisticIconKeys
              ).map((item) => {
                const active =
                  (settings?.realisticRoleIcons?.[editingRealisticRole] ??
                    (editingRealisticRole in DEFAULT_REALISTIC_ROLE_ICONS
                      ? DEFAULT_REALISTIC_ROLE_ICONS[
                          editingRealisticRole as DeviceRole
                        ]
                      : 'real_other_gray')) === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      void updateVisualPreferences({
                        realisticRoleIcons: {
                          ...(settings?.realisticRoleIcons ?? {}),
                          [editingRealisticRole]: item.key,
                        },
                      });
                      setEditingRealisticRole(null);
                    }}
                    className={`flex flex-col items-center gap-2 rounded-xl border p-3 text-center text-xs transition ${
                      active
                        ? 'border-sky-500 bg-sky-500/10 ring-2 ring-sky-500/30'
                        : 'border-slate-200 hover:border-sky-400 dark:border-[#223042]'
                    }`}
                  >
                    <RealisticDeviceIllustration
                      spec={item.previewSpec}
                      className="h-12 w-16"
                    />
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs dark:border-[#223042]">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 font-bold text-white hover:bg-sky-500">
                <ImagePlus className="h-4 w-4" />
                <span>Subir imagen directa para este tipo…</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || !editingRealisticRole) return;
                    const dataUrl = await readAndResizeIconImageFile(file, 160);
                    await updateVisualPreferences({
                      realisticRoleIcons: {
                        ...(settings?.realisticRoleIcons ?? {}),
                        [editingRealisticRole]: dataUrl,
                      },
                    });
                    setEditingRealisticRole(null);
                  }}
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!editingRealisticRole) return;
                    const nextMap = { ...(settings?.realisticRoleIcons ?? {}) };
                    delete nextMap[editingRealisticRole];
                    await updateVisualPreferences({
                      realisticRoleIcons: nextMap,
                    });
                    setEditingRealisticRole(null);
                    setFeedback('Asignación realista restaurada al valor por defecto.');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restaurar este tipo</span>
                </button>

                <button
                  type="button"
                  onClick={() => setEditingRealisticRole(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteRoleTarget !== null}
        danger
        title="Eliminar icono / tipo de dispositivo"
        description={
          pendingDeleteRoleTarget
            ? `¿Estás seguro de eliminar «${pendingDeleteRoleTarget.label}»? Quedará archivado como eliminado para que al pulsar «Restaurar todos» puedas elegir si deseas recuperarlo o mantenerlo eliminado.`
            : ''
        }
        confirmLabel="Sí, eliminar icono"
        onConfirm={() => void executeConfirmedDeleteRoleIcon()}
        onCancel={() => setPendingDeleteRoleTarget(null)}
      />

      <ConfirmDialog
        open={pendingDeleteRealisticTarget !== null}
        danger
        title="Eliminar icono realista"
        description={
          pendingDeleteRealisticTarget
            ? `¿Estás seguro de eliminar el icono realista «${pendingDeleteRealisticTarget.label}»? Quedará archivado como eliminado para que al pulsar «Restaurar realistas» puedas elegir si recuperarlo o mantenerlo eliminado.`
            : ''
        }
        confirmLabel="Sí, eliminar icono realista"
        onConfirm={() => void executeConfirmedDeleteRealisticIcon()}
        onCancel={() => setPendingDeleteRealisticTarget(null)}
      />

      <IconRestoreChoiceModal
        open={restoreStdIconsChoiceOpen}
        sectionTitle="Iconos por Defecto y Tipos Personalizados"
        deletedCount={
          (settings?.removedDefaultDeviceRoles?.length ?? 0) +
          (settings?.deletedCustomDeviceTypes?.length ?? 0)
        }
        onRestoreKeepDeleted={() => void executeRestoreStdIcons(false)}
        onRestoreIncludingDeleted={() => void executeRestoreStdIcons(true)}
        onCancel={() => setRestoreStdIconsChoiceOpen(false)}
      />

      <IconRestoreChoiceModal
        open={restoreRealIconsChoiceOpen}
        sectionTitle="Iconos Realistas de Dispositivos"
        deletedCount={
          (settings?.removedDefaultRealisticIconKeys?.length ?? 0) +
          (settings?.deletedCustomRealisticIcons?.length ?? 0)
        }
        onRestoreKeepDeleted={() => void executeRestoreRealIcons(false)}
        onRestoreIncludingDeleted={() => void executeRestoreRealIcons(true)}
        onCancel={() => setRestoreRealIconsChoiceOpen(false)}
      />

      <SelectiveInstallationMergeModal
        open={adminSelectiveMergeTarget !== null}
        fileName={adminSelectiveMergeTarget?.fileName ?? ''}
        rawJsonText={adminSelectiveMergeTarget?.rawText ?? null}
        readOnly={readOnly}
        onMerged={async (msg) => {
          await refreshSettings();
          await refreshStorageQuota();
          window.dispatchEvent(new CustomEvent('pspnet-force-sync-recheck'));
          setFeedback(msg);
        }}
        onClose={() => setAdminSelectiveMergeTarget(null)}
      />

      <SyncDiscrepanciesInspectorModal
        open={adminInspectorOpen && Boolean(comparisonResult)}
        comparison={comparisonResult}
        folderName={linkedFolderName ?? undefined}
        readOnly={readOnly}
        onSaveAppToFolder={
          linkedFolderName ? handleSaveDirectlyToFolder : undefined
        }
        onRequestRestoreFullJson={() => {
          if (!comparisonResult) return;
          setAdminInspectorOpen(false);
          setPendingAdminJsonImport({
            fileName: comparisonResult.fileName,
            rawText: comparisonResult.rawJsonText,
          });
        }}
        onAfterSingleItemApplied={async () => {
          await refreshSettings();
          await refreshStorageQuota();
          if (comparisonResult) {
            const refreshed = await compareSnapshotJsonWithLocalDb(
              comparisonResult.fileName,
              comparisonResult.rawJsonText
            );
            setComparisonResult(refreshed);
          }
          window.dispatchEvent(new CustomEvent('pspnet-force-sync-recheck'));
        }}
        onClose={() => setAdminInspectorOpen(false)}
      />

      <ConfirmDialog
        open={confirmAdminSaveOverPeer}
        title="Otro dispositivo tiene cambios sin exportar"
        description={`En la carpeta «${linkedFolderName ?? ''}» consta que ${adminMultiReport.peersWithPendingChanges.map((p) => `«${p.alias}» (${p.pendingChangesCount} cambio(s))`).join(', ')} tiene modificaciones locales aún no guardadas en JSON. ¿Deseas guardar igualmente tu copia JSON actual en la carpeta?`}
        confirmLabel="Guardar igualmente en carpeta"
        onConfirm={() => void executeDirectSaveToFolderInAdmin()}
        onCancel={() => setConfirmAdminSaveOverPeer(false)}
      />

      {/* Confirmación antes de importar cualquier archivo JSON en Administración */}
      <ConfirmDialog
        open={pendingAdminJsonImport !== null}
        danger={false}
        title="Confirmar Importación de Copia JSON"
        description={
          pendingAdminJsonImport
            ? `¿Deseas importar y restaurar la base de datos local desde «${pendingAdminJsonImport.fileName}»?${adminMultiReport.peersWithPendingChanges.length > 0 ? ` ¡ATENCIÓN! Hay ${adminMultiReport.peersWithPendingChanges.length} dispositivo(s) con cambios locales sin exportar (${adminMultiReport.peersWithPendingChanges.map((p) => p.alias).join(', ')}).` : ''} Los datos actuales se reemplazarán por el contenido de este JSON.`
            : ''
        }
        confirmLabel="Sí, importar JSON"
        onConfirm={() => void executeConfirmedAdminJsonImport()}
        onCancel={() => setPendingAdminJsonImport(null)}
      />

      {/* GESTIÓN DE TECNÓLOGOS (AEROS, AVIFAUNA Y QUIRÓPTEROS CON RENOMBRADO EN CASCADA) */}
      <AdminTechnologistsCatalogSection
        settings={settings}
        readOnly={readOnly}
        updateVisualPreferences={updateVisualPreferences}
        onFeedback={(msg) => setFeedback(msg)}
        onError={(msg) => setRuleError(msg)}
      />

      {/* Historial */}
      <section id="admin-sec-history" className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-amber-500" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Migraciones ({migrations.length}) y últimas operaciones (hora España)
          </h2>
        </div>
        <div className="mt-3 space-y-1.5">
          {recentLogs.map((log) => (
            <div
              key={log.id}
              className="flex flex-col justify-between gap-1 rounded-lg border border-slate-200/70 px-3 py-1.5 text-xs sm:flex-row sm:items-center dark:border-[#223042]"
            >
              <span className="text-slate-800 dark:text-slate-200">{log.summary}</span>
              <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {formatDateTimeEs(log.timestamp)}
              </span>
            </div>
          ))}
        </div>
      </section>

            <RoleIconPickerModal
        open={editingRoleModal !== null}
        role={editingRoleModal}
        currentIconSpec={
          editingRoleModal
            ? resolveEffectiveDeviceIconSpec(
                editingRoleModal,
                undefined,
                settings?.roleDefaultIcons,
                customDeviceTypes
              )
            : ''
        }
        currentLabel={
          editingRoleModal
            ? getRoleDisplayLabel(
                editingRoleModal,
                settings?.roleCustomLabels,
                customDeviceTypes
              )
            : ''
        }
        currentTextColor={
          editingRoleModal
            ? customDeviceTypes.find((t) => t.key === editingRoleModal)
                ?.textColor ??
              settings?.roleTextColors?.[editingRoleModal] ??
              ''
            : ''
        }
        readOnly={readOnly}
        allowEditRoleName
        onSave={async (res) => {
          if (editingRoleModal) {
            await handleSaveRoleModal(editingRoleModal, res);
          }
        }}
        onClose={() => setEditingRoleModal(null)}
      />

      {/* Modal creación de nuevo tipo / icono manual */}
      <RoleIconPickerModal
        open={creatingNewCustomType}
        role="other"
        currentIconSpec="wind_farm_net"
        currentLabel="Nuevo tipo de dispositivo"
        currentTextColor=""
        readOnly={readOnly}
        allowEditRoleName
        onSave={async (res) => {
          await handleCreateNewCustomType(res);
        }}
        onClose={() => setCreatingNewCustomType(false)}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        requireChallengeCode
        title="Resetear toda la aplicación a cero"
        description="Se eliminarán TODAS las instalaciones, armarios, dispositivos, aerogeneradores, interfaces, direcciones IP, esquemas y preferencias personalizadas de este navegador."
        confirmLabel="Sí, borrar toda la información"
        onConfirm={() => void handleConfirmFactoryReset()}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
};
