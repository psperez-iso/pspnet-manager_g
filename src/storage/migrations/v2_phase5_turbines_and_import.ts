import type { SchemaMigrationDefinition } from './types';

/**
 * Migración v2 (Fase 5):
 * Añade el almacén `windTurbines` para el inventario dedicado de aerogeneradores
 * manteniendo intactos los 14 almacenes previos de v1 sin pérdida de datos.
 */
export const migrationV2Phase5: SchemaMigrationDefinition = {
  version: 2,
  description:
    'Fase 5 (v2): Almacén dedicado de inventario de aerogeneradores, metadatos eólicos (MW, tecnólogos, Avifauna, Quirópteros), tipos personalizados e importador Excel/CSV.',
  stores: {
    installations: 'id, type, status, updatedAt',
    groups: 'id, installationId, parentId, type',
    devices: 'id, installationId, groupId, parentDeviceId, name, role, vendor, isHidden',
    interfaces: 'id, deviceId, installationId, kind',
    networks: 'id, installationId, cidr, vlanId',
    ipAddresses: 'id, installationId, deviceId, interfaceId, networkId, address, ipInt, category',
    connections: 'id, installationId, sourceDeviceId, targetDeviceId, validationState',
    diagrams: 'id, installationId, isPrimary, updatedAt',
    windTurbines: 'id, installationId, turbineNumber, technologist, model, plcType, updatedAt',
    validationVersions: 'id, installationId, versionNumber, status, createdAt',
    importTemplates: 'id, name, isActive, updatedAt',
    diagnosticSessions: 'id, installationId, deviceId, updatedAt',
    changeLogs: 'id, installationId, timestamp, entityType, entityId',
    appSettings: 'id',
    migrationHistory: 'version, appliedAt',
  },
};
