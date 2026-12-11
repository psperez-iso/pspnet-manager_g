import { generateId, nowIso } from '../utils/id';
import { sanitizeText } from '../utils/sanitize';
import { getLinkedDirectoryHandle } from './localFolderSync';

export const CONTROL_SUBDIR_NAME = '_pspnet_sync_control';

const LS_DEVICE_ID_KEY = 'pspnet_local_device_id';
const LS_DEVICE_ALIAS_KEY = 'pspnet_local_device_alias';
const LS_LAST_JSON_FILE_KEY = 'pspnet_local_last_json_file';
const LS_PENDING_SUMMARIES_KEY = 'pspnet_local_pending_summaries';
const LS_WELCOME_DISMISSED_KEY = 'pspnet_welcome_onboarding_dismissed';

export interface DeviceControlRecord {
  format: 'pspnet-device-control';
  deviceId: string;
  alias: string;
  browserOs: string;
  lastActiveAt: string;
  lastLoadedJsonFile?: string;
  pendingChangesCount: number;
  pendingSummaries: string[];
  status: 'synced' | 'pending_changes';
}

export interface EnrichedDeviceActivityItem extends DeviceControlRecord {
  isCurrentDevice: boolean;
  isInactiveByDays: boolean;
  inactiveDays: number;
}

export interface MultiDeviceActivityReport {
  supportedAndLinked: boolean;
  permissionGranted: boolean;
  folderName?: string;
  currentDevice: DeviceControlRecord;
  allDevices: EnrichedDeviceActivityItem[];
  visibleDevices: EnrichedDeviceActivityItem[];
  hiddenInactiveDevices: EnrichedDeviceActivityItem[];
  peersWithPendingChanges: EnrichedDeviceActivityItem[];
}

interface ExtendedSubDirectoryHandle extends FileSystemDirectoryHandle {
  values?: () => AsyncIterable<FileSystemHandle>;
  removeEntry?: (name: string) => Promise<void>;
}

interface ExtendedRootDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor: {
    mode: 'read' | 'readwrite';
  }) => Promise<PermissionState>;
  requestPermission?: (descriptor: {
    mode: 'read' | 'readwrite';
  }) => Promise<PermissionState>;
}

export function detectBrowserAndOsLabel(): string {
  if (typeof navigator === 'undefined') return 'Navegador Local';
  const ua = navigator.userAgent || '';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'PC';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} (${os})`;
}

function safeGetStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignorar en entornos restringidos de test
  }
}

export function isWelcomeOnboardingDismissed(): boolean {
  return safeGetStorage(LS_WELCOME_DISMISSED_KEY) === 'true';
}

export function setWelcomeOnboardingDismissed(dismissed: boolean): void {
  safeSetStorage(LS_WELCOME_DISMISSED_KEY, dismissed ? 'true' : 'false');
}

export function getOrCreateLocalDeviceId(): string {
  const existing = safeGetStorage(LS_DEVICE_ID_KEY);
  if (existing && /^[a-zA-Z0-9_-]{6,40}$/.test(existing)) {
    return existing;
  }
  const created = generateId().replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  safeSetStorage(LS_DEVICE_ID_KEY, created);
  return created;
}

export function getLocalDeviceAlias(): string {
  const saved = sanitizeText(safeGetStorage(LS_DEVICE_ALIAS_KEY) ?? '');
  if (saved) return saved;
  const fallback = detectBrowserAndOsLabel();
  safeSetStorage(LS_DEVICE_ALIAS_KEY, fallback);
  return fallback;
}

export function hasExplicitCustomDeviceAlias(): boolean {
  const saved = sanitizeText(safeGetStorage(LS_DEVICE_ALIAS_KEY) ?? '');
  return Boolean(saved);
}

export function getLocalPendingSummaries(): string[] {
  const raw = safeGetStorage(LS_PENDING_SUMMARIES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x)).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function saveLocalPendingSummaries(list: string[]): void {
  safeSetStorage(LS_PENDING_SUMMARIES_KEY, JSON.stringify(list.slice(0, 25)));
}

export function getLocalLastLoadedJsonFile(): string | undefined {
  const val = sanitizeText(safeGetStorage(LS_LAST_JSON_FILE_KEY) ?? '');
  return val || undefined;
}

export function buildLocalDeviceControlRecord(
  overrides?: Partial<DeviceControlRecord>
): DeviceControlRecord {
  const deviceId = getOrCreateLocalDeviceId();
  const alias = getLocalDeviceAlias();
  const browserOs = detectBrowserAndOsLabel();
  const pendingSummaries =
    overrides?.pendingSummaries ?? getLocalPendingSummaries();
  const pendingChangesCount =
    overrides?.pendingChangesCount ?? pendingSummaries.length;

  return {
    format: 'pspnet-device-control',
    deviceId,
    alias,
    browserOs,
    lastActiveAt: nowIso(),
    lastLoadedJsonFile:
      overrides?.lastLoadedJsonFile ?? getLocalLastLoadedJsonFile(),
    pendingChangesCount,
    pendingSummaries,
    status: pendingChangesCount > 0 ? 'pending_changes' : 'synced',
    ...overrides,
  };
}

function emitMultiDeviceUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pspnet-multidevice-updated'));
  }
}

/**
 * Escribe únicamente el archivo ligero propio `device_<deviceId>.json` dentro de `_pspnet_sync_control/`,
 * creando automáticamente la subcarpeta si aún no existía (incluso en navegadores que ya tenían carpeta seleccionada).
 */
export async function flushOwnDeviceControlFileToFolder(
  interactivePermission = false
): Promise<boolean> {
  const rootDir = (await getLinkedDirectoryHandle()) as ExtendedRootDirectoryHandle | null;
  if (!rootDir) return false;

  try {
    let perm: PermissionState = 'granted';
    if (rootDir.queryPermission) {
      perm = await rootDir.queryPermission({ mode: 'readwrite' });
    }
    if (
      perm !== 'granted' &&
      interactivePermission &&
      rootDir.requestPermission
    ) {
      perm = await rootDir.requestPermission({ mode: 'readwrite' });
    }
    if (perm !== 'granted') return false;

    const controlDir = await rootDir.getDirectoryHandle(CONTROL_SUBDIR_NAME, {
      create: true,
    });
    const record = buildLocalDeviceControlRecord();
    const fileName = `device_${record.deviceId}.json`;
    const fileHandle = await controlDir.getFileHandle(fileName, {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(record, null, 2));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function updateLocalDeviceAliasAndFlush(
  nextAlias: string
): Promise<string> {
  const clean = sanitizeText(nextAlias) || detectBrowserAndOsLabel();
  safeSetStorage(LS_DEVICE_ALIAS_KEY, clean);
  await flushOwnDeviceControlFileToFolder(false);
  emitMultiDeviceUpdated();
  return clean;
}

/**
 * Registra al instante una edición local realizada en este navegador/PC y actualiza su archivo de control.
 */
export async function recordLocalEditInDeviceControl(
  actionSummary: string
): Promise<void> {
  const clean = sanitizeText(actionSummary);
  if (!clean) return;
  const current = getLocalPendingSummaries();
  const stamped = `${clean}`;
  const deduped = [stamped, ...current.filter((x) => x !== stamped)].slice(
    0,
    20
  );
  saveLocalPendingSummaries(deduped);
  await flushOwnDeviceControlFileToFolder(false);
  emitMultiDeviceUpdated();
}

/**
 * Limpia automáticamente los cambios pendientes de este dispositivo tras exportar o importar una copia JSON.
 */
export async function markLocalDeviceSyncedInControl(
  jsonFileName?: string
): Promise<void> {
  saveLocalPendingSummaries([]);
  if (jsonFileName && jsonFileName.trim()) {
    safeSetStorage(LS_LAST_JSON_FILE_KEY, sanitizeText(jsonFileName));
  }
  await flushOwnDeviceControlFileToFolder(false);
  emitMultiDeviceUpdated();
}

/**
 * Sincroniza el contador de cambios pendientes de este dispositivo con el resultado real de la comparación frente al último JSON de la carpeta.
 */
export async function reconcileOwnControlWithFolderHealth(params: {
  syncedWithLatestJson: boolean;
  latestJsonFileName?: string;
  discrepancySummaryLines: string[];
}): Promise<void> {
  const { syncedWithLatestJson, latestJsonFileName, discrepancySummaryLines } =
    params;

  if (syncedWithLatestJson) {
    saveLocalPendingSummaries([]);
    if (latestJsonFileName) {
      safeSetStorage(LS_LAST_JSON_FILE_KEY, latestJsonFileName);
    }
  } else if (
    getLocalPendingSummaries().length === 0 &&
    discrepancySummaryLines.length > 0
  ) {
    saveLocalPendingSummaries(discrepancySummaryLines.slice(0, 12));
  }

  await flushOwnDeviceControlFileToFolder(false);
}

/**
 * Lee todos los archivos `device_*.json` de `_pspnet_sync_control/` sin colisiones y clasifica activos, con cambios pendientes e inactivos.
 */
export async function readMultiDeviceActivityReport(options?: {
  inactiveDaysThreshold?: number;
  ensureOwnRecord?: boolean;
  interactivePermission?: boolean;
}): Promise<MultiDeviceActivityReport> {
  const inactiveDaysThreshold = Math.max(
    1,
    options?.inactiveDaysThreshold ?? 14
  );
  const ensureOwnRecord = options?.ensureOwnRecord ?? true;
  const interactivePermission = options?.interactivePermission ?? false;

  const ownRecord = buildLocalDeviceControlRecord();
  const rootDir = (await getLinkedDirectoryHandle()) as ExtendedRootDirectoryHandle | null;

  if (!rootDir) {
    const selfItem: EnrichedDeviceActivityItem = {
      ...ownRecord,
      isCurrentDevice: true,
      isInactiveByDays: false,
      inactiveDays: 0,
    };
    return {
      supportedAndLinked: false,
      permissionGranted: false,
      currentDevice: ownRecord,
      allDevices: [selfItem],
      visibleDevices: [selfItem],
      hiddenInactiveDevices: [],
      peersWithPendingChanges: [],
    };
  }

  let readPerm: PermissionState = 'granted';
  if (rootDir.queryPermission) {
    readPerm = await rootDir.queryPermission({ mode: 'read' });
  }
  if (
    readPerm !== 'granted' &&
    interactivePermission &&
    rootDir.requestPermission
  ) {
    readPerm = await rootDir.requestPermission({ mode: 'readwrite' });
  }

  if (readPerm !== 'granted') {
    const selfItem: EnrichedDeviceActivityItem = {
      ...ownRecord,
      isCurrentDevice: true,
      isInactiveByDays: false,
      inactiveDays: 0,
    };
    return {
      supportedAndLinked: true,
      permissionGranted: false,
      folderName: rootDir.name,
      currentDevice: ownRecord,
      allDevices: [selfItem],
      visibleDevices: [selfItem],
      hiddenInactiveDevices: [],
      peersWithPendingChanges: [],
    };
  }

  if (ensureOwnRecord) {
    await flushOwnDeviceControlFileToFolder(interactivePermission);
  }

  const parsedRecords = new Map<string, DeviceControlRecord>();
  parsedRecords.set(ownRecord.deviceId, buildLocalDeviceControlRecord());

  try {
    let writePerm: PermissionState = 'prompt';
    if (rootDir.queryPermission) {
      writePerm = await rootDir.queryPermission({ mode: 'readwrite' });
    }
    const controlDir = (await rootDir.getDirectoryHandle(CONTROL_SUBDIR_NAME, {
      create: writePerm === 'granted',
    })) as ExtendedSubDirectoryHandle;

    if (controlDir.values) {
      for await (const entry of controlDir.values()) {
        if (
          entry.kind === 'file' &&
          entry.name.startsWith('device_') &&
          entry.name.endsWith('.json')
        ) {
          try {
            const fh = entry as FileSystemFileHandle;
            const file = await fh.getFile();
            const txt = await file.text();
            const data = JSON.parse(txt) as Partial<DeviceControlRecord>;
            if (
              data.format === 'pspnet-device-control' &&
              data.deviceId &&
              data.alias
            ) {
              const summaries = Array.isArray(data.pendingSummaries)
                ? data.pendingSummaries.map((s) => String(s))
                : [];
              const pCount =
                typeof data.pendingChangesCount === 'number'
                  ? data.pendingChangesCount
                  : summaries.length;
              parsedRecords.set(data.deviceId, {
                format: 'pspnet-device-control',
                deviceId: data.deviceId,
                alias: data.alias,
                browserOs: data.browserOs || 'Navegador',
                lastActiveAt: data.lastActiveAt || nowIso(),
                lastLoadedJsonFile: data.lastLoadedJsonFile,
                pendingChangesCount: pCount,
                pendingSummaries: summaries,
                status: pCount > 0 ? 'pending_changes' : 'synced',
              });
            }
          } catch {
            // Ignorar archivo corrupto o en tránsito
          }
        }
      }
    }
  } catch {
    // Si aún no existe la subcarpeta y sólo había permiso de lectura, continuamos con el registro propio
  }

  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const allDevices: EnrichedDeviceActivityItem[] = Array.from(
    parsedRecords.values()
  )
    .map((rec) => {
      const isCurrentDevice = rec.deviceId === ownRecord.deviceId;
      const activeMs = new Date(rec.lastActiveAt).getTime();
      const diffDays = Number.isFinite(activeMs)
        ? Math.max(0, Math.floor((nowMs - activeMs) / dayMs))
        : 0;
      // Regla acordada: auto-ocultar tras X días de inactividad SIEMPRE Y CUANDO tenga 0 cambios pendientes (y no sea el dispositivo actual)
      const isInactiveByDays =
        !isCurrentDevice &&
        rec.pendingChangesCount === 0 &&
        diffDays >= inactiveDaysThreshold;

      return {
        ...rec,
        isCurrentDevice,
        isInactiveByDays,
        inactiveDays: diffDays,
      };
    })
    .sort((a, b) => {
      if (a.isCurrentDevice !== b.isCurrentDevice) {
        return a.isCurrentDevice ? -1 : 1;
      }
      if ((a.pendingChangesCount > 0) !== (b.pendingChangesCount > 0)) {
        return a.pendingChangesCount > 0 ? -1 : 1;
      }
      return b.lastActiveAt.localeCompare(a.lastActiveAt);
    });

  const visibleDevices = allDevices.filter((d) => !d.isInactiveByDays);
  const hiddenInactiveDevices = allDevices.filter((d) => d.isInactiveByDays);
  const peersWithPendingChanges = allDevices.filter(
    (d) => !d.isCurrentDevice && d.pendingChangesCount > 0
  );

  return {
    supportedAndLinked: true,
    permissionGranted: true,
    folderName: rootDir.name,
    currentDevice:
      allDevices.find((d) => d.isCurrentDevice) ?? {
        ...ownRecord,
      },
    allDevices,
    visibleDevices,
    hiddenInactiveDevices,
    peersWithPendingChanges,
  };
}

/**
 * Elimina manualmente el archivo `device_<targetDeviceId>.json` de un dispositivo antiguo o en desuso en `_pspnet_sync_control/`.
 */
export async function forgetPeerDeviceRecordInFolder(
  targetDeviceId: string
): Promise<void> {
  const rootDir = (await getLinkedDirectoryHandle()) as ExtendedRootDirectoryHandle | null;
  if (!rootDir) {
    throw new Error('No hay ninguna carpeta vinculada.');
  }
  if (rootDir.queryPermission && rootDir.requestPermission) {
    const perm = await rootDir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      const req = await rootDir.requestPermission({ mode: 'readwrite' });
      if (req !== 'granted') {
        throw new Error(
          'Permiso de escritura denegado para limpiar el registro del dispositivo.'
        );
      }
    }
  }

  const controlDir = (await rootDir.getDirectoryHandle(CONTROL_SUBDIR_NAME, {
    create: true,
  })) as ExtendedSubDirectoryHandle;

  const fileName = `device_${targetDeviceId}.json`;
  if (controlDir.removeEntry) {
    await controlDir.removeEntry(fileName);
  }
  emitMultiDeviceUpdated();
}
