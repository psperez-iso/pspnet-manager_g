import type { SchemaMigrationDefinition } from './types';

/**
 * Esquema inicial v1 de PSPnet Manager.
 * Define los 14 almacenes canónicos con claves UUID estables.
 * Nota crítica: `devices.name` NO es índice único (`&`), permitiendo nombres duplicados.
 */
export const migrationV1Initial: SchemaMigrationDefinition = {
  version: 1,
  description: 'Creación inicial del esquema local-first v1 (instalaciones, inventario, direccionamiento, esquemas, versiones y ajustes).',
  stores: {
    installations: 'id, type, status, updatedAt',
    groups: 'id, installationId, parentId, type',
    devices: 'id, installationId, groupId, parentDeviceId, name, role, vendor, isHidden',
    interfaces: 'id, deviceId, installationId, kind',
    networks: 'id, installationId, cidr, vlanId',
    ipAddresses: 'id, installationId, deviceId, interfaceId, networkId, address, ipInt, category',
    connections: 'id, installationId, sourceDeviceId, targetDeviceId, validationState',
    diagrams: 'id, installationId, isPrimary, updatedAt',
    validationVersions: 'id, installationId, versionNumber, status, createdAt',
    importTemplates: 'id, name, isActive, updatedAt',
    diagnosticSessions: 'id, installationId, deviceId, updatedAt',
    changeLogs: 'id, installationId, timestamp, entityType, entityId',
    appSettings: 'id',
    migrationHistory: 'version, appliedAt',
  },
};
