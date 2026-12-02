import {
  INTERFACE_KIND_LABELS,
  type ConnectionValidationState,
} from '../../domain/models/catalogs';
import type { NetworkInterface } from '../../domain/models/entities';
import {
  createInterfaceInputSchema,
  type CreateInterfaceInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import {
  normalizeForSearch,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export type UpdateInterfacePatch = Partial<
  Pick<
    NetworkInterface,
    | 'name'
    | 'kind'
    | 'portNumber'
    | 'portLabel'
    | 'vlanMode'
    | 'nativeVlanId'
    | 'allowedVlans'
    | 'protocolLabel'
    | 'validationState'
    | 'hidden'
    | 'notes'
  >
>;

export interface InterfaceWithAudit {
  iface: NetworkInterface;
  isDuplicatePortName: boolean;
  connectedToSummary?: string;
}

export class InterfaceRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listByDevice(deviceId: string): Promise<NetworkInterface[]> {
    const items = await this.database.interfaces
      .where('deviceId')
      .equals(deviceId)
      .toArray();
    return items.sort(
      (a, b) =>
        (a.portNumber ?? 9999) - (b.portNumber ?? 9999) ||
        a.name.localeCompare(b.name, 'es')
    );
  }

  async listDetailedByDevice(deviceId: string): Promise<InterfaceWithAudit[]> {
    const dev = await this.database.devices.get(deviceId);
    if (!dev) return [];

    const [ifaces, allDevices, allConns] = await Promise.all([
      this.listByDevice(deviceId),
      this.database.devices
        .where('installationId')
        .equals(dev.installationId)
        .toArray(),
      this.database.connections
        .where('installationId')
        .equals(dev.installationId)
        .toArray(),
    ]);

    const devMap = new Map(allDevices.map((d) => [d.id, d.name]));
    const nameFreq = new Map<string, number>();
    for (const item of ifaces) {
      const k = normalizeForSearch(item.name);
      nameFreq.set(k, (nameFreq.get(k) ?? 0) + 1);
    }

    return ifaces.map((iface) => {
      const k = normalizeForSearch(iface.name);
      const isDuplicatePortName = (nameFreq.get(k) ?? 1) > 1;

      const conn = allConns.find(
        (c) => c.sourceInterfaceId === iface.id || c.targetInterfaceId === iface.id
      );
      let connectedToSummary: string | undefined;
      if (conn) {
        if (conn.sourceInterfaceId === iface.id) {
          const peerName = devMap.get(conn.targetDeviceId) ?? 'Equipo remoto';
          connectedToSummary = `${peerName}${conn.targetPortLabel ? ` [${conn.targetPortLabel}]` : ''}`;
        } else {
          const peerName = devMap.get(conn.sourceDeviceId) ?? 'Equipo remoto';
          connectedToSummary = `${peerName}${conn.sourcePortLabel ? ` [${conn.sourcePortLabel}]` : ''}`;
        }
      }

      return {
        iface: {
          ...iface,
          validationState: iface.validationState ?? 'confirmed',
        },
        isDuplicatePortName,
        connectedToSummary,
      };
    });
  }

  async listByInstallation(installationId: string): Promise<NetworkInterface[]> {
    return this.database.interfaces
      .where('installationId')
      .equals(installationId)
      .toArray();
  }

  async getById(id: string): Promise<NetworkInterface | undefined> {
    return this.database.interfaces.get(id);
  }

  async findOrCreateByName(params: {
    deviceId: string;
    portName: string;
    validationState?: ConnectionValidationState;
  }): Promise<{ iface: NetworkInterface; alreadyExisted: boolean }> {
    const cleanName = sanitizeText(params.portName);
    const existingList = await this.listByDevice(params.deviceId);
    const match = existingList.find(
      (i) => normalizeForSearch(i.name) === normalizeForSearch(cleanName)
    );
    if (match) {
      return { iface: match, alreadyExisted: true };
    }
    const created = await this.create({
      deviceId: params.deviceId,
      name: cleanName,
      portLabel: cleanName,
      kind: 'physical',
      validationState: params.validationState ?? 'confirmed',
    });
    return { iface: created, alreadyExisted: false };
  }

  async create(rawInput: CreateInterfaceInput): Promise<NetworkInterface> {
    this.database.assertWritable();
    const validated = createInterfaceInputSchema.parse(rawInput);

    let created!: NetworkInterface;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const device = await this.database.devices.get(validated.deviceId);
        if (!device) {
          throw new Error('El dispositivo seleccionado para la interfaz no existe.');
        }

        await markPendingReviewIfValidated(
          this.database,
          device.installationId,
          `Alta de interfaz «${validated.name}» en «${device.name}»`
        );

        const now = nowIso();
        created = {
          id: generateId(),
          deviceId: device.id,
          installationId: device.installationId,
          name: validated.name,
          kind: validated.kind,
          portNumber: validated.portNumber,
          portLabel: validated.portLabel ?? validated.name,
          vlanMode: validated.vlanMode,
          nativeVlanId: validated.nativeVlanId,
          allowedVlans: validated.allowedVlans,
          protocolLabel: validated.protocolLabel,
          validationState: validated.validationState ?? 'confirmed',
          hidden: validated.hidden,
          notes: validated.notes,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.interfaces.add(created);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: device.installationId,
          operation: 'create',
          entityType: 'interface',
          entityId: created.id,
          summary: `Alta de interfaz «${created.name}» (${INTERFACE_KIND_LABELS[created.kind]}) en dispositivo «${device.name}».`,
        });
      }
    );

    return created;
  }

  async createBulkEthernetPorts(params: {
    deviceId: string;
    prefix?: string;
    startPort: number;
    endPort: number;
    vlanMode?: 'access' | 'trunk' | 'hybrid';
    nativeVlanId?: number;
    validationState?: ConnectionValidationState;
  }): Promise<NetworkInterface[]> {
    this.database.assertWritable();
    const prefix = sanitizeText(params.prefix) || 'ETH';
    if (
      !Number.isInteger(params.startPort) ||
      !Number.isInteger(params.endPort) ||
      params.startPort < 1 ||
      params.endPort < params.startPort ||
      params.endPort - params.startPort > 64
    ) {
      throw new Error('Rango de puertos inválido (máximo 64 puertos por lote).');
    }

    const createdList: NetworkInterface[] = [];
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const device = await this.database.devices.get(params.deviceId);
        if (!device) {
          throw new Error('El dispositivo seleccionado no existe.');
        }

        const existing = await this.database.interfaces
          .where('deviceId')
          .equals(device.id)
          .toArray();
        const existingNames = new Set(existing.map((i) => i.name.toUpperCase()));

        await markPendingReviewIfValidated(
          this.database,
          device.installationId,
          `Generación de puertos ${prefix}${params.startPort}..${prefix}${params.endPort} en «${device.name}»`
        );

        const now = nowIso();
        for (let p = params.startPort; p <= params.endPort; p += 1) {
          const portName = `${prefix}${p}`;
          if (existingNames.has(portName.toUpperCase())) continue;

          const iface: NetworkInterface = {
            id: generateId(),
            deviceId: device.id,
            installationId: device.installationId,
            name: portName,
            kind: 'physical',
            portNumber: p,
            portLabel: portName,
            vlanMode: params.vlanMode ?? 'access',
            nativeVlanId: params.nativeVlanId,
            validationState: params.validationState ?? 'confirmed',
            hidden: false,
            notes: '',
            createdAt: now,
            updatedAt: now,
          };
          await this.database.interfaces.add(iface);
          createdList.push(iface);
        }

        if (createdList.length > 0) {
          await this.database.changeLogs.add({
            id: generateId(),
            timestamp: now,
            installationId: device.installationId,
            operation: 'create',
            entityType: 'interface',
            entityId: device.id,
            summary: `Generadas ${createdList.length} interfaces físicas (${prefix}${params.startPort}–${prefix}${params.endPort}) en «${device.name}».`,
          });
        }
      }
    );

    return createdList;
  }

  async update(
    id: string,
    patch: UpdateInterfacePatch
  ): Promise<NetworkInterface> {
    this.database.assertWritable();
    let updated!: NetworkInterface;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.interfaces.get(id);
        if (!existing) {
          throw new Error('No se encontró la interfaz solicitada.');
        }

        const nextName =
          patch.name !== undefined ? sanitizeText(patch.name) : existing.name;
        if (nextName.length < 1) {
          throw new Error('El nombre de la interfaz no puede quedar vacío.');
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de interfaz «${existing.name}»`
        );

        const now = nowIso();
        updated = {
          ...existing,
          name: nextName,
          kind: patch.kind ?? existing.kind,
          portNumber:
            'portNumber' in patch ? patch.portNumber : existing.portNumber,
          portLabel:
            'portLabel' in patch
              ? sanitizeText(patch.portLabel) || undefined
              : existing.portLabel,
          vlanMode: 'vlanMode' in patch ? patch.vlanMode : existing.vlanMode,
          nativeVlanId:
            'nativeVlanId' in patch
              ? patch.nativeVlanId
              : existing.nativeVlanId,
          allowedVlans:
            'allowedVlans' in patch
              ? patch.allowedVlans
              : existing.allowedVlans,
          protocolLabel:
            'protocolLabel' in patch
              ? sanitizeText(patch.protocolLabel) || undefined
              : existing.protocolLabel,
          validationState: patch.validationState ?? existing.validationState ?? 'confirmed',
          hidden: patch.hidden ?? existing.hidden,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.interfaces.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'interface',
          entityId: updated.id,
          summary: `Edición de interfaz «${updated.name}».`,
        });
      }
    );

    return updated;
  }

  async confirmInterface(id: string): Promise<NetworkInterface> {
    return this.update(id, { validationState: 'confirmed' });
  }

  async deleteSafe(id: string): Promise<void> {
    this.database.assertWritable();

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.interfaces.get(id);
        if (!existing) return;

        const linkedIps = await this.database.ipAddresses
          .where('interfaceId')
          .equals(id)
          .toArray();
        const allConns = await this.database.connections
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        const affectedConns = allConns.filter(
          (c) => c.sourceInterfaceId === id || c.targetInterfaceId === id
        );

        deletionUndoManager.push({
          label: `Puerto/Interfaz «${existing.name}»`,
          payload: {
            interfaces: [existing],
            ipAddresses: linkedIps,
            connections: affectedConns,
          },
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de interfaz «${existing.name}»`
        );

        const now = nowIso();
        for (const ip of linkedIps) {
          await this.database.ipAddresses.put({
            ...ip,
            interfaceId: undefined,
            updatedAt: now,
          });
        }

        for (const conn of affectedConns) {
          await this.database.connections.put({
            ...conn,
            sourceInterfaceId:
              conn.sourceInterfaceId === id ? undefined : conn.sourceInterfaceId,
            targetInterfaceId:
              conn.targetInterfaceId === id ? undefined : conn.targetInterfaceId,
            updatedAt: now,
          });
        }

        await this.database.interfaces.delete(id);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'interface',
          entityId: id,
          summary: `Eliminación de interfaz «${existing.name}» (${linkedIps.length} IPs conservadas en el dispositivo).`,
        });
      }
    );
  }
}

export const interfaceRepository = new InterfaceRepository(db);
