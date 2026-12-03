import type { ValidationVersion } from '../../domain/models/entities';
import { generateId, nowIso } from '../../utils/id';
import type { PSPnetDatabase } from '../db';

/**
 * Devuelve la lista completa de tablas requeridas por cualquier transacción Dexie
 * que invoque `createValidatedSnapshot` o `markPendingReviewIfValidated`.
 */
export function getSnapshotTransactionTables(database: PSPnetDatabase) {
  return [
    database.installations,
    database.groups,
    database.devices,
    database.interfaces,
    database.networks,
    database.ipAddresses,
    database.connections,
    database.diagrams,
    database.windTurbines,
    database.validationVersions,
    database.changeLogs,
  ];
}

/**
 * Construye una instantánea completa e inmutable de una instalación y sus entidades asociadas.
 */
export async function createValidatedSnapshot(
  database: PSPnetDatabase,
  installationId: string,
  summary: string
): Promise<ValidationVersion> {
  const [
    installation,
    groups,
    devices,
    interfaces,
    networks,
    ipAddresses,
    connections,
    diagrams,
    windTurbines,
    existingVersions,
  ] = await Promise.all([
    database.installations.get(installationId),
    database.groups.where('installationId').equals(installationId).toArray(),
    database.devices.where('installationId').equals(installationId).toArray(),
    database.interfaces.where('installationId').equals(installationId).toArray(),
    database.networks.where('installationId').equals(installationId).toArray(),
    database.ipAddresses.where('installationId').equals(installationId).toArray(),
    database.connections.where('installationId').equals(installationId).toArray(),
    database.diagrams.where('installationId').equals(installationId).toArray(),
    database.windTurbines.where('installationId').equals(installationId).toArray(),
    database.validationVersions.where('installationId').equals(installationId).toArray(),
  ]);

  if (!installation) {
    throw new Error('Instalación no encontrada al generar versión validada.');
  }

  const maxVersion = existingVersions.reduce(
    (max, v) => (v.versionNumber > max ? v.versionNumber : max),
    0
  );

  const versionEntry: ValidationVersion = {
    id: generateId(),
    installationId,
    versionNumber: maxVersion + 1,
    status: 'validated',
    createdAt: nowIso(),
    summary,
    snapshot: {
      installation,
      groups,
      devices,
      interfaces,
      networks,
      ipAddresses,
      connections,
      diagrams,
      windTurbines,
    },
  };

  await database.validationVersions.add(versionEntry);
  return versionEntry;
}

/**
 * Si una instalación se encontraba en estado `validated` y sufre una edición en su inventario,
 * grupos o datos maestros, conserva la versión validada previa (si aún no tuviera snapshot activo)
 * y marca la instalación actual como `pending_review` según CLAUDE.md §7.
 */
export async function markPendingReviewIfValidated(
  database: PSPnetDatabase,
  installationId: string,
  reasonSummary: string
): Promise<void> {
  const installation = await database.installations.get(installationId);
  if (!installation || installation.status !== 'validated') {
    return;
  }

  let activeSnapshotId = installation.activeValidatedVersionId;
  if (!activeSnapshotId) {
    const fallbackSnapshot = await createValidatedSnapshot(
      database,
      installationId,
      `Instantánea automática previa a modificación: ${reasonSummary}`
    );
    activeSnapshotId = fallbackSnapshot.id;
  }

  const now = nowIso();
  await database.installations.put({
    ...installation,
    status: 'pending_review',
    activeValidatedVersionId: activeSnapshotId,
    updatedAt: now,
  });

  await database.changeLogs.add({
    id: generateId(),
    timestamp: now,
    installationId,
    operation: 'update',
    entityType: 'installation',
    entityId: installationId,
    summary: `Instalación «${installation.name}» marcada como Pendiente de revisión tras cambios (versión validada previa conservada).`,
  });
}
