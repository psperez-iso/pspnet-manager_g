import { db } from './db';
import { getSpainFileTimestamp } from '../utils/sanitize';
import {
  storageMaintenanceRepository,
  type QuickFullSnapshotFile,
} from './repositories/storageMaintenanceRepository';

const HANDLE_DB_NAME = 'PSPnetLocalFolderHandleDB';
const HANDLE_STORE = 'handles';
const FOLDER_KEY = 'backupDirectory';

interface ExtendedDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  values?: () => AsyncIterable<FileSystemHandle>;
}

interface WindowWithPicker extends Window {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<ExtendedDirectoryHandle>;
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithPicker).showDirectoryPicker === 'function'
  );
}

async function openHandleStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(HANDLE_STORE)) {
        idb.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLinkedDirectoryHandle(
  handle: ExtendedDirectoryHandle
): Promise<void> {
  const idb = await openHandleStore();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(HANDLE_STORE, 'readwrite');
    tx.objectStore(HANDLE_STORE).put(handle, FOLDER_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  idb.close();
}

export async function getLinkedDirectoryHandle(): Promise<ExtendedDirectoryHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const idb = await openHandleStore();
    const res = await new Promise<ExtendedDirectoryHandle | null>((resolve) => {
      const tx = idb.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(FOLDER_KEY);
      req.onsuccess = () =>
        resolve((req.result as ExtendedDirectoryHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
    idb.close();
    return res;
  } catch {
    return null;
  }
}

export async function pickAndLinkLocalBackupFolder(): Promise<ExtendedDirectoryHandle> {
  const win = window as WindowWithPicker;
  if (!win.showDirectoryPicker) {
    throw new Error(
      'Tu navegador no soporta vincular carpetas locales directamente. Usa Chrome o Edge, o busca el archivo manualmente.'
    );
  }
  const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
  await saveLinkedDirectoryHandle(handle);
  return handle;
}

export interface EntityDiffCounter {
  label: string;
  onlyInApp: number;
  onlyInJson: number;
  modified: number;
  totalDiffs: number;
}

export interface DiscrepancyItemDetail {
  id: string;
  category: string;
  elementName: string;
  installationName: string;
  state: 'only_in_app' | 'only_in_json' | 'modified';
  professionalDetail: string;
}

export interface DetailedDiscrepancyReport {
  identicalData: boolean;
  totalDiscrepancies: number;
  summaryLines: string[];
  categories: EntityDiffCounter[];
  items: DiscrepancyItemDetail[];
}

function getHumanItemLabel(
  category: string,
  item: Record<string, unknown>,
  devNameMap: Map<string, string>
): string {
  if (typeof item.name === 'string' && item.name.trim()) return item.name;
  if (typeof item.turbineNumber === 'string' && item.turbineNumber.trim()) {
    return `Aero ${item.turbineNumber}`;
  }
  if (typeof item.address === 'string') {
    const owner = devNameMap.get(String(item.deviceId ?? ''));
    return `${item.address}/${item.prefixLength ?? 24}${owner ? ` (${owner})` : ''}`;
  }
  if (typeof item.cidr === 'string') return item.cidr;
  if (item.sourceDeviceId && item.targetDeviceId) {
    const s = devNameMap.get(String(item.sourceDeviceId)) ?? 'Equipo A';
    const t = devNameMap.get(String(item.targetDeviceId)) ?? 'Equipo B';
    return `Enlace ${s} ↔ ${t}`;
  }
  return `${category} #${String(item.id ?? '').slice(0, 8)}`;
}

function diffEntityCollectionDetailed(
  label: string,
  appItems: Array<Record<string, unknown>>,
  jsonItems: Array<Record<string, unknown>>,
  instNameMap: Map<string, string>,
  devNameMap: Map<string, string>
): { counter: EntityDiffCounter; rows: DiscrepancyItemDetail[] } {
  const appMap = new Map<string, { raw: Record<string, unknown>; str: string }>();
  for (const item of appItems) {
    const id = String(item.id ?? '');
    if (!id) continue;
    appMap.set(id, { raw: item, str: JSON.stringify(item) });
  }

  const jsonMap = new Map<string, { raw: Record<string, unknown>; str: string }>();
  for (const item of jsonItems) {
    const id = String(item.id ?? '');
    if (!id) continue;
    jsonMap.set(id, { raw: item, str: JSON.stringify(item) });
  }

  let onlyInApp = 0;
  let onlyInJson = 0;
  let modified = 0;
  const rows: DiscrepancyItemDetail[] = [];

  const resolveParkName = (raw: Record<string, unknown>): string => {
    if (label === 'Instalaciones' && typeof raw.name === 'string') return raw.name;
    const instId = String(raw.installationId ?? '');
    return instNameMap.get(instId) ?? 'General';
  };

  for (const [id, appEntry] of appMap.entries()) {
    const jsonEntry = jsonMap.get(id);
    const elemName = getHumanItemLabel(label, appEntry.raw, devNameMap);
    const parkName = resolveParkName(appEntry.raw);

    if (!jsonEntry) {
      onlyInApp += 1;
      rows.push({
        id: `${label}-${id}-app`,
        category: label,
        elementName: elemName,
        installationName: parkName,
        state: 'only_in_app',
        professionalDetail: `Registrado en la App Web («${parkName}»), pero ausente en el archivo JSON de referencia.`,
      });
    } else if (appEntry.str !== jsonEntry.str) {
      modified += 1;
      rows.push({
        id: `${label}-${id}-mod`,
        category: label,
        elementName: elemName,
        installationName: parkName,
        state: 'modified',
        professionalDetail: `Configuración o atributos modificados entre la App Web y el archivo JSON («${parkName}»).`,
      });
    }
  }

  for (const [id, jsonEntry] of jsonMap.entries()) {
    if (!appMap.has(id)) {
      onlyInJson += 1;
      const elemName = getHumanItemLabel(label, jsonEntry.raw, devNameMap);
      const parkName = resolveParkName(jsonEntry.raw);
      rows.push({
        id: `${label}-${id}-json`,
        category: label,
        elementName: elemName,
        installationName: parkName,
        state: 'only_in_json',
        professionalDetail: `Presente en el archivo JSON de backup («${parkName}»), pero no existe actualmente en la App Web.`,
      });
    }
  }

  return {
    counter: {
      label,
      onlyInApp,
      onlyInJson,
      modified,
      totalDiffs: onlyInApp + onlyInJson + modified,
    },
    rows,
  };
}

export async function computeDiscrepanciesAgainstSnapshot(
  parsedData: QuickFullSnapshotFile['data']
): Promise<DetailedDiscrepancyReport> {
  const [
    appInsts,
    appGroups,
    appDevices,
    appTurbines,
    appIfaces,
    appNetworks,
    appIps,
    appConns,
    appDiagrams,
  ] = await Promise.all([
    db.installations.toArray(),
    db.groups.toArray(),
    db.devices.toArray(),
    db.windTurbines.toArray(),
    db.interfaces.toArray(),
    db.networks.toArray(),
    db.ipAddresses.toArray(),
    db.connections.toArray(),
    db.diagrams.toArray(),
  ]);

  const asArr = (v: unknown) =>
    (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;

  const instNameMap = new Map<string, string>();
  for (const i of appInsts) instNameMap.set(i.id, i.name);
  for (const rawI of asArr(parsedData.installations)) {
    if (rawI.id && rawI.name && !instNameMap.has(String(rawI.id))) {
      instNameMap.set(String(rawI.id), String(rawI.name));
    }
  }

  const devNameMap = new Map<string, string>();
  for (const d of appDevices) devNameMap.set(d.id, d.name);
  for (const rawD of asArr(parsedData.devices)) {
    if (rawD.id && rawD.name && !devNameMap.has(String(rawD.id))) {
      devNameMap.set(String(rawD.id), String(rawD.name));
    }
  }

  const specs: Array<[string, Array<Record<string, unknown>>, Array<Record<string, unknown>>]> = [
    ['Instalaciones', appInsts as unknown as Array<Record<string, unknown>>, asArr(parsedData.installations)],
    ['Armarios / Ubicaciones', appGroups as unknown as Array<Record<string, unknown>>, asArr(parsedData.groups)],
    ['Dispositivos', appDevices as unknown as Array<Record<string, unknown>>, asArr(parsedData.devices)],
    ['Aerogeneradores', appTurbines as unknown as Array<Record<string, unknown>>, asArr(parsedData.windTurbines)],
    ['Puertos / Interfaces', appIfaces as unknown as Array<Record<string, unknown>>, asArr(parsedData.interfaces)],
    ['Redes CIDR', appNetworks as unknown as Array<Record<string, unknown>>, asArr(parsedData.networks)],
    ['Direcciones IP', appIps as unknown as Array<Record<string, unknown>>, asArr(parsedData.ipAddresses)],
    ['Conexiones', appConns as unknown as Array<Record<string, unknown>>, asArr(parsedData.connections)],
    ['Esquemas', appDiagrams as unknown as Array<Record<string, unknown>>, asArr(parsedData.diagrams)],
  ];

  const categories: EntityDiffCounter[] = [];
  const items: DiscrepancyItemDetail[] = [];

  for (const [lbl, aList, jList] of specs) {
    const res = diffEntityCollectionDetailed(lbl, aList, jList, instNameMap, devNameMap);
    categories.push(res.counter);
    items.push(...res.rows);
  }

  const nonZero = categories.filter((c) => c.totalDiffs > 0);
  const totalDiscrepancies = nonZero.reduce((acc, c) => acc + c.totalDiffs, 0);

  const summaryLines = nonZero.map((c) => {
    const parts: string[] = [];
    if (c.onlyInApp > 0) parts.push(`+${c.onlyInApp} sólo en App`);
    if (c.onlyInJson > 0) parts.push(`+${c.onlyInJson} sólo en JSON`);
    if (c.modified > 0) parts.push(`${c.modified} modificado(s)`);
    return `${c.label}: ${c.totalDiffs} dif. (${parts.join(', ')})`;
  });

  return {
    identicalData: totalDiscrepancies === 0,
    totalDiscrepancies,
    summaryLines,
    categories,
    items,
  };
}

export interface BackupFreshnessComparison {
  status: 'file_is_newer' | 'app_is_up_to_date' | 'app_has_unexported_changes';
  fileName: string;
  fileExportedAt: string;
  localLatestChangeAt?: string;
  localLastBackupAt?: string;
  discrepancyReport: DetailedDiscrepancyReport;
  fileCounts: {
    installations: number;
    devices: number;
    ips: number;
    turbines: number;
  };
  rawJsonText: string;
}

export async function compareSnapshotJsonWithLocalDb(
  fileName: string,
  rawJsonText: string
): Promise<BackupFreshnessComparison> {
  const parsed = JSON.parse(rawJsonText) as Partial<QuickFullSnapshotFile>;
  if (
    parsed.format !== 'pspnet-manager-backup' ||
    !parsed.exportedAt ||
    !parsed.data
  ) {
    throw new Error(
      `El archivo «${fileName}» no tiene el formato de copia de seguridad de PSPnet Manager.`
    );
  }

  const [settings, latestUserLog, discrepancyReport] = await Promise.all([
    db.appSettings.get('global'),
    db.changeLogs
      .filter((l) => l.operation !== 'system' && l.operation !== 'restore')
      .reverse()
      .sortBy('timestamp')
      .then((arr) => arr[0]),
    computeDiscrepanciesAgainstSnapshot(parsed.data),
  ]);

  const fileTime = new Date(parsed.exportedAt).getTime();
  const localChangeTime = latestUserLog
    ? new Date(latestUserLog.timestamp).getTime()
    : 0;

  let status: BackupFreshnessComparison['status'] = 'app_is_up_to_date';

  // Si los datos reales coinciden 100% (0 diferencias en plantas, dispositivos, IPs, esquemas, aeros...), SIEMPRE está sincronizado en verde!
  if (discrepancyReport.identicalData) {
    status = 'app_is_up_to_date';
  } else if (fileTime >= localChangeTime) {
    status = 'file_is_newer';
  } else {
    status = 'app_has_unexported_changes';
  }

  return {
    status,
    fileName,
    fileExportedAt: parsed.exportedAt,
    localLatestChangeAt: latestUserLog?.timestamp,
    localLastBackupAt: settings?.lastBackupAt,
    discrepancyReport,
    fileCounts: {
      installations: Array.isArray(parsed.data.installations)
        ? parsed.data.installations.length
        : 0,
      devices: Array.isArray(parsed.data.devices)
        ? parsed.data.devices.length
        : 0,
      ips: Array.isArray(parsed.data.ipAddresses)
        ? parsed.data.ipAddresses.length
        : 0,
      turbines: Array.isArray(parsed.data.windTurbines)
        ? parsed.data.windTurbines.length
        : 0,
    },
    rawJsonText,
  };
}

export interface FolderBackupFileCandidate {
  fileName: string;
  exportedAt: string;
  exportedAtMs: number;
  rawText: string;
}

/**
 * Lista TODOS los archivos JSON válidos de PSPnet Manager disponibles en la carpeta vinculada,
 * ordenados del más reciente (índice 0, preseleccionado por defecto) al más antiguo.
 */
export async function listAvailableBackupsInLinkedFolder(
  interactiveClick = false
): Promise<{
  permissionState: PermissionState;
  folderName?: string;
  files: FolderBackupFileCandidate[];
}> {
  const dirHandle = await getLinkedDirectoryHandle();
  if (!dirHandle) {
    return { permissionState: 'prompt', files: [] };
  }

  let perm: PermissionState = 'granted';
  if (dirHandle.queryPermission) {
    perm = await dirHandle.queryPermission({ mode: 'read' });
  }
  if (perm !== 'granted' && interactiveClick && dirHandle.requestPermission) {
    perm = await dirHandle.requestPermission({ mode: 'read' });
  }
  if (perm !== 'granted') {
    return { permissionState: perm, folderName: dirHandle.name, files: [] };
  }

  const found: FolderBackupFileCandidate[] = [];
  if (dirHandle.values) {
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.json')) {
        try {
          const fileHandle = entry as FileSystemFileHandle;
          const file = await fileHandle.getFile();
          const text = await file.text();
          const parsed = JSON.parse(text) as Partial<QuickFullSnapshotFile>;
          if (parsed.format === 'pspnet-manager-backup' && parsed.exportedAt) {
            found.push({
              fileName: entry.name,
              exportedAt: parsed.exportedAt,
              exportedAtMs: new Date(parsed.exportedAt).getTime(),
              rawText: text,
            });
          }
        } catch {
          // Ignorar archivos JSON ajenos
        }
      }
    }
  }

  found.sort((a, b) => b.exportedAtMs - a.exportedAtMs);
  return {
    permissionState: 'granted',
    folderName: dirHandle.name,
    files: found,
  };
}

export async function checkLinkedFolderForNewestBackup(): Promise<
  BackupFreshnessComparison | { status: 'no_json_found'; folderName: string }
> {
  const listing = await listAvailableBackupsInLinkedFolder(true);
  if (!listing.folderName) {
    throw new Error('Todavía no has vinculado ninguna carpeta local en este navegador.');
  }
  if (listing.permissionState !== 'granted') {
    throw new Error('Permiso de lectura denegado sobre la carpeta local.');
  }
  if (listing.files.length === 0) {
    return { status: 'no_json_found', folderName: listing.folderName };
  }
  const newest = listing.files[0];
  return compareSnapshotJsonWithLocalDb(newest.fileName, newest.rawText);
}

export async function exportSnapshotDirectlyToLinkedFolder(): Promise<string> {
  const dirHandle = await getLinkedDirectoryHandle();
  if (!dirHandle) {
    throw new Error('Primero vincula una carpeta local.');
  }
  if (dirHandle.queryPermission && dirHandle.requestPermission) {
    const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      const req = await dirHandle.requestPermission({ mode: 'readwrite' });
      if (req !== 'granted') {
        throw new Error('Permiso de escritura no concedido en la carpeta.');
      }
    }
  }

  const snapshot = await storageMaintenanceRepository.exportFullSnapshot();
  const stamp = getSpainFileTimestamp(true);
  const fileName = `PSPnet_Backup_${stamp}.json`;

  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(snapshot, null, 2));
  await writable.close();
  return fileName;
}

export interface GlobalSyncHealthResult {
  synced: boolean;
  reason:
    | 'synced_with_folder'
    | 'synced_with_last_export'
    | 'newer_json_in_folder'
    | 'unexported_local_changes'
    | 'folder_permission_needed'
    | 'never_exported';
  message: string;
  discrepancyLines: string[];
  folderName?: string;
  availableFolderFiles: FolderBackupFileCandidate[];
  newestFileComparison?: BackupFreshnessComparison;
}

export async function evaluateGlobalSyncHealth(
  interactiveClick = false
): Promise<GlobalSyncHealthResult> {
  const [listing, settings, latestUserLog, instCount, devCount, ipCount] =
    await Promise.all([
      listAvailableBackupsInLinkedFolder(interactiveClick),
      db.appSettings.get('global'),
      db.changeLogs
        .filter((l) => l.operation !== 'system' && l.operation !== 'restore')
        .reverse()
        .sortBy('timestamp')
        .then((arr) => arr[0]),
      db.installations.count(),
      db.devices.count(),
      db.ipAddresses.count(),
    ]);

  const localChangeMs = latestUserLog
    ? new Date(latestUserLog.timestamp).getTime()
    : 0;
  const lastBackupMs = settings?.lastBackupAt
    ? new Date(settings.lastBackupAt).getTime()
    : 0;

  if (listing.folderName) {
    if (listing.permissionState !== 'granted') {
      return {
        synced: false,
        reason: 'folder_permission_needed',
        folderName: listing.folderName,
        availableFolderFiles: [],
        discrepancyLines: [
          `El navegador requiere confirmar permiso de lectura sobre la carpeta «${listing.folderName}».`,
        ],
        message: `Haz clic en «Sincronización» para verificar la carpeta «${listing.folderName}».`,
      };
    }

    if (listing.files.length === 0) {
      if (instCount === 0 && devCount === 0) {
        return {
          synced: true,
          reason: 'synced_with_folder',
          folderName: listing.folderName,
          availableFolderFiles: [],
          discrepancyLines: [],
          message: `Carpeta «${listing.folderName}» vinculada (aplicación limpia).`,
        };
      }
      return {
        synced: false,
        reason: 'never_exported',
        folderName: listing.folderName,
        availableFolderFiles: [],
        discrepancyLines: [
          `En la app hay ${instCount} planta(s), ${devCount} dispositivo(s) y ${ipCount} IP(s), pero ningún JSON en «${listing.folderName}».`,
        ],
        message: `No sincronizado: la carpeta «${listing.folderName}» no tiene ninguna copia JSON todavía.`,
      };
    }

    const newest = listing.files[0];
    const cmp = await compareSnapshotJsonWithLocalDb(
      newest.fileName,
      newest.rawText
    );

    if (cmp.discrepancyReport.identicalData) {
      return {
        synced: true,
        reason: 'synced_with_folder',
        folderName: listing.folderName,
        availableFolderFiles: listing.files,
        newestFileComparison: cmp,
        discrepancyLines: [],
        message: `Sincronizado 100 % con «${newest.fileName}» (0 discrepancias).`,
      };
    }

    return {
      synced: false,
      reason:
        cmp.status === 'file_is_newer'
          ? 'newer_json_in_folder'
          : 'unexported_local_changes',
      folderName: listing.folderName,
      availableFolderFiles: listing.files,
      newestFileComparison: cmp,
      discrepancyLines: cmp.discrepancyReport.summaryLines,
      message:
        cmp.status === 'file_is_newer'
          ? `El JSON «${newest.fileName}» es más reciente (${cmp.discrepancyReport.totalDiscrepancies} diferencia(s)).`
          : `Tienes cambios en la app sin guardar en «${newest.fileName}» (${cmp.discrepancyReport.totalDiscrepancies} diferencia(s)).`,
    };
  }

  // Sin carpeta vinculada: evaluar frente a lastBackupAt
  if (instCount === 0 && devCount === 0) {
    return {
      synced: true,
      reason: 'synced_with_last_export',
      availableFolderFiles: [],
      discrepancyLines: [],
      message: 'Sin cambios pendientes de exportar.',
    };
  }

  if (!lastBackupMs) {
    return {
      synced: false,
      reason: 'never_exported',
      availableFolderFiles: [],
      discrepancyLines: [
        `Datos en la app sin copia JSON: ${instCount} instalación(es), ${devCount} dispositivo(s), ${ipCount} IP(s).`,
      ],
      message: 'No sincronizado: aún no se ha guardado ninguna copia JSON.',
    };
  }

  if (localChangeMs > lastBackupMs + 500) {
    const unsavedLogs = await db.changeLogs
      .filter(
        (l) =>
          l.operation !== 'system' &&
          l.operation !== 'restore' &&
          new Date(l.timestamp).getTime() > lastBackupMs + 500
      )
      .toArray();

    return {
      synced: false,
      reason: 'unexported_local_changes',
      availableFolderFiles: [],
      discrepancyLines: [
        `${unsavedLogs.length} operación(es) realizadas desde la última copia JSON.`,
        ...unsavedLogs.slice(-3).map((l) => `• ${l.summary}`),
      ],
      message: `No sincronizado: ${unsavedLogs.length} cambio(s) locales posteriores al último JSON.`,
    };
  }

  return {
    synced: true,
    reason: 'synced_with_last_export',
    availableFolderFiles: [],
    discrepancyLines: [],
    message: 'Sincronizado con la última copia JSON exportada.',
  };
}
