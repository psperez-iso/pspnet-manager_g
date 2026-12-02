import { db } from './db';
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
      'Tu navegador no soporta vincular carpetas locales directamente. Usa Chrome o Edge, o utiliza el botón «Comparar archivo JSON».'
    );
  }
  const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
  await saveLinkedDirectoryHandle(handle);
  return handle;
}

export interface BackupFreshnessComparison {
  status: 'file_is_newer' | 'app_is_up_to_date' | 'app_has_unexported_changes';
  fileName: string;
  fileExportedAt: string;
  localLatestChangeAt?: string;
  localLastBackupAt?: string;
  fileCounts: {
    installations: number;
    devices: number;
    ips: number;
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

  const [settings, latestLog] = await Promise.all([
    db.appSettings.get('global'),
    db.changeLogs.orderBy('timestamp').reverse().first(),
  ]);

  const fileTime = new Date(parsed.exportedAt).getTime();
  const localChangeTime = latestLog
    ? new Date(latestLog.timestamp).getTime()
    : 0;
  const localBackupTime = settings?.lastBackupAt
    ? new Date(settings.lastBackupAt).getTime()
    : 0;
  const localRefTime = Math.max(localChangeTime, localBackupTime);

  // Margen de 1.5s para evitar falsos positivos justo después de exportar desde el mismo PC
  let status: BackupFreshnessComparison['status'] = 'app_is_up_to_date';
  if (fileTime > localRefTime + 1500) {
    status = 'file_is_newer';
  } else if (localChangeTime > fileTime + 1500) {
    status = 'app_has_unexported_changes';
  }

  return {
    status,
    fileName,
    fileExportedAt: parsed.exportedAt,
    localLatestChangeAt: latestLog?.timestamp,
    localLastBackupAt: settings?.lastBackupAt,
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
    },
    rawJsonText,
  };
}

/**
 * Escanea la carpeta local vinculada en el PC buscando el archivo JSON de backup de PSPnet Manager
 * con fecha `exportedAt` más reciente y lo compara contra IndexedDB actual.
 */
export async function checkLinkedFolderForNewestBackup(): Promise<
  BackupFreshnessComparison | { status: 'no_json_found'; folderName: string }
> {
  const dirHandle = await getLinkedDirectoryHandle();
  if (!dirHandle) {
    throw new Error('Todavía no has vinculado ninguna carpeta local en este navegador.');
  }

  if (dirHandle.queryPermission && dirHandle.requestPermission) {
    const perm = await dirHandle.queryPermission({ mode: 'read' });
    if (perm !== 'granted') {
      const req = await dirHandle.requestPermission({ mode: 'read' });
      if (req !== 'granted') {
        throw new Error('Permiso de lectura denegado sobre la carpeta local.');
      }
    }
  }

  let newestCandidate: {
    fileName: string;
    exportedAtMs: number;
    rawText: string;
  } | null = null;

  if (dirHandle.values) {
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.json')) {
        try {
          const fileHandle = entry as FileSystemFileHandle;
          const file = await fileHandle.getFile();
          const text = await file.text();
          const parsed = JSON.parse(text) as Partial<QuickFullSnapshotFile>;
          if (parsed.format === 'pspnet-manager-backup' && parsed.exportedAt) {
            const ms = new Date(parsed.exportedAt).getTime();
            if (!newestCandidate || ms > newestCandidate.exportedAtMs) {
              newestCandidate = {
                fileName: entry.name,
                exportedAtMs: ms,
                rawText: text,
              };
            }
          }
        } catch {
          // Ignorar otros archivos JSON ajenos en la carpeta
        }
      }
    }
  }

  if (!newestCandidate) {
    return { status: 'no_json_found', folderName: dirHandle.name };
  }

  return compareSnapshotJsonWithLocalDb(
    newestCandidate.fileName,
    newestCandidate.rawText
  );
}

/**
 * Guarda directamente una nueva copia JSON dentro de la carpeta local vinculada en el PC.
 */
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
  const stamp = new Date()
    .toISOString()
    .slice(0, 16)
    .replace('T', '_')
    .replace(':', '-');
  const fileName = `PSPnet_Backup_${stamp}.json`;

  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(snapshot, null, 2));
  await writable.close();
  return fileName;
}
