export interface BrowserStorageStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes?: number;
  quotaBytes?: number;
}

/**
 * Consulta el estado actual de almacenamiento local del navegador sin realizar llamadas externas.
 */
export async function getBrowserStorageStatus(): Promise<BrowserStorageStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false, persisted: false };
  }

  let persisted = false;
  let usageBytes: number | undefined;
  let quotaBytes: number | undefined;

  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted();
    }
  } catch {
    persisted = false;
  }

  try {
    if (typeof navigator.storage.estimate === 'function') {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage;
      quotaBytes = estimate.quota;
    }
  } catch {
    // Ignorado en navegadores que bloquean estimate()
  }

  return {
    supported: typeof navigator.storage.persist === 'function',
    persisted,
    usageBytes,
    quotaBytes,
  };
}

/**
 * Solicita al navegador que marque IndexedDB como almacenamiento persistente (no desalojable por presión de espacio).
 * Nota: incluso concedido, NO sustituye a las copias de seguridad JSON externas.
 */
export async function requestPersistentBrowserStorage(): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.persist !== 'function'
  ) {
    return false;
  }

  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes == null || Number.isNaN(bytes)) return 'No disponible';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
