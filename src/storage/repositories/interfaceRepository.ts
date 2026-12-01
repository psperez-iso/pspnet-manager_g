import { INTERFACE_KIND_LABELS } from '../../domain/models/catalogs';
import type { NetworkInterface } from '../../domain/models/entities';
import {
  createInterfaceInputSchema,
  type CreateInterfaceInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';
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
    | 'hidden'
    | 'notes'
  >
>;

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

  async listByInstallation(installationId: string): Promise<NetworkInterface[]> {
    return this.database.interfaces
      .where('installationId')
      .equals(installationId)
      .toArray();
  }

  async getById(id: string): Promise<NetworkInterface | undefined> {
    return this.database.interfaces.get(id);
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
          portLabel: validated.portLabel,
          vlanMode: validated.vlanMode,
          nativeVlanId: validated.nativeVlanId,
          allowedVlans: validated.allowedVlans,
          protocolLabel: validated.protocolLabel,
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

  async deleteSafe(id: string): Promise<void> {
    this.database.assertWritable();

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.interfaces.get(id);
        if (!existing) return;

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de interfaz «${existing.name}»`
        );

        const now = nowIso();

        const linkedIps = await this.database.ipAddresses
          .where('interfaceId')
          .equals(id)
          .toArray();
        for (const ip of linkedIps) {
          await this.database.ipAddresses.put({
            ...ip,
            interfaceId: undefined,
            updatedAt: now,
          });
        }

        const allConns = await this.database.connections
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        for (const conn of allConns) {
          if (conn.sourceInterfaceId === id || conn.targetInterfaceId === id) {
            await this.database.connections.put({
              ...conn,
              sourceInterfaceId:
                conn.sourceInterfaceId === id
                  ? undefined
                  : conn.sourceInterfaceId,
              targetInterfaceId:
                conn.targetInterfaceId === id
                  ? undefined
                  : conn.targetInterfaceId,
              updatedAt: now,
            });
          }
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
