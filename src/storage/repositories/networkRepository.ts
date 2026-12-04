import type { Network } from '../../domain/models/entities';
import {
  createNetworkInputSchema,
  type CreateNetworkInput,
} from '../../domain/models/schemas';
import {
  isIpInNetwork,
  parseCidr,
  resolveNetworkColor,
} from '../../domain/ipv4/ipv4Engine';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';
import { appActionUndoService } from '../appActionUndoService';
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface NetworkSummaryItem {
  network: Network;
  effectiveColor: string;
  subnetMask: string;
  networkAddress: string;
  broadcastAddress: string;
  assignedIpsCount: number;
  gatewayCoherent: boolean;
}

export type UpdateNetworkPatch = Partial<
  Pick<
    Network,
    | 'name'
    | 'subsystem'
    | 'cidr'
    | 'defaultGateway'
    | 'rangeStart'
    | 'rangeEnd'
    | 'vlanId'
    | 'vlanTag'
    | 'zoneOrVrf'
    | 'colorOverride'
    | 'notes'
  >
>;

export class NetworkRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listByInstallation(installationId: string): Promise<Network[]> {
    const items = await this.database.networks
      .where('installationId')
      .equals(installationId)
      .toArray();
    return items.sort(
      (a, b) =>
        (a.vlanId ?? 9999) - (b.vlanId ?? 9999) ||
        a.networkInt - b.networkInt ||
        a.name.localeCompare(b.name, 'es')
    );
  }

  async listSummariesByInstallation(
    installationId: string
  ): Promise<NetworkSummaryItem[]> {
    const [networks, ips, settings] = await Promise.all([
      this.listByInstallation(installationId),
      this.database.ipAddresses
        .where('installationId')
        .equals(installationId)
        .toArray(),
      this.database.appSettings.get('global'),
    ]);

    const rules = settings?.subnetColorRules ?? [];

    return networks.map((network) => {
      const spec = parseCidr(network.cidr);
      const assignedIpsCount = ips.filter(
        (ip) =>
          ip.networkId === network.id ||
          (ip.networkId === undefined &&
            ip.ipInt >= network.networkInt &&
            ip.ipInt <= network.broadcastInt)
      ).length;

      const gatewayCoherent = network.defaultGateway
        ? isIpInNetwork(network.defaultGateway, network)
        : true;

      return {
        network,
        effectiveColor: resolveNetworkColor(
          network.cidr,
          rules,
          network.colorOverride
        ),
        subnetMask: spec?.subnetMask ?? '',
        networkAddress: spec?.networkAddress ?? '',
        broadcastAddress: spec?.broadcastAddress ?? '',
        assignedIpsCount,
        gatewayCoherent,
      };
    });
  }

  async getById(id: string): Promise<Network | undefined> {
    return this.database.networks.get(id);
  }

  async findBestMatchingNetwork(
    installationId: string,
    ipInt: number
  ): Promise<Network | undefined> {
    const networks = await this.database.networks
      .where('installationId')
      .equals(installationId)
      .toArray();

    let best: Network | undefined;
    for (const net of networks) {
      if (ipInt >= net.networkInt && ipInt <= net.broadcastInt) {
        if (!best || net.prefixLength > best.prefixLength) {
          best = net;
        }
      }
    }
    return best;
  }

  async create(rawInput: CreateNetworkInput): Promise<Network> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en subredes CIDR');
    const validated = createNetworkInputSchema.parse(rawInput);
    const spec = parseCidr(validated.cidr);
    if (!spec) {
      throw new Error('El rango CIDR indicado no es válido.');
    }

    let created!: Network;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const installation = await this.database.installations.get(
          validated.installationId
        );
        if (!installation) {
          throw new Error('La instalación seleccionada no existe.');
        }

        await markPendingReviewIfValidated(
          this.database,
          validated.installationId,
          `Alta de red «${validated.name}» (${spec.canonicalCidr})`
        );

        const now = nowIso();
        created = {
          id: generateId(),
          installationId: validated.installationId,
          name: validated.name,
          subsystem: validated.subsystem,
          cidr: spec.canonicalCidr,
          networkInt: spec.networkInt,
          broadcastInt: spec.broadcastInt,
          prefixLength: spec.prefixLength,
          defaultGateway: validated.defaultGateway,
          rangeStart: validated.rangeStart,
          rangeEnd: validated.rangeEnd,
          vlanId: validated.vlanId,
          vlanTag: validated.vlanTag,
          zoneOrVrf: validated.zoneOrVrf,
          colorOverride: validated.colorOverride,
          notes: validated.notes,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.networks.add(created);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: created.installationId,
          operation: 'create',
          entityType: 'network',
          entityId: created.id,
          summary: `Alta de red «${created.name}» (${created.cidr}${created.vlanId ? `, VLAN ${created.vlanId}` : ''}).`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateNetworkPatch): Promise<Network> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en subredes CIDR');
    let updated!: Network;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.networks.get(id);
        if (!existing) {
          throw new Error('No se encontró la red solicitada.');
        }

        const nextName =
          patch.name !== undefined ? sanitizeText(patch.name) : existing.name;
        if (nextName.length < 1) {
          throw new Error('El nombre de la red es obligatorio.');
        }

        const nextRawCidr =
          patch.cidr !== undefined ? sanitizeText(patch.cidr) : existing.cidr;
        const spec = parseCidr(nextRawCidr);
        if (!spec) {
          throw new Error('El rango CIDR indicado no es válido.');
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de red «${existing.name}»`
        );

        const now = nowIso();
        updated = {
          ...existing,
          name: nextName,
          subsystem:
            'subsystem' in patch
              ? sanitizeText(patch.subsystem) || undefined
              : existing.subsystem,
          cidr: spec.canonicalCidr,
          networkInt: spec.networkInt,
          broadcastInt: spec.broadcastInt,
          prefixLength: spec.prefixLength,
          defaultGateway:
            'defaultGateway' in patch
              ? sanitizeText(patch.defaultGateway) || undefined
              : existing.defaultGateway,
          rangeStart:
            'rangeStart' in patch
              ? sanitizeText(patch.rangeStart) || undefined
              : existing.rangeStart,
          rangeEnd:
            'rangeEnd' in patch
              ? sanitizeText(patch.rangeEnd) || undefined
              : existing.rangeEnd,
          vlanId: 'vlanId' in patch ? patch.vlanId : existing.vlanId,
          vlanTag:
            'vlanTag' in patch
              ? sanitizeText(patch.vlanTag) || undefined
              : existing.vlanTag,
          zoneOrVrf:
            'zoneOrVrf' in patch
              ? sanitizeText(patch.zoneOrVrf) || undefined
              : existing.zoneOrVrf,
          colorOverride:
            'colorOverride' in patch
              ? sanitizeText(patch.colorOverride) || undefined
              : existing.colorOverride,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.networks.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'network',
          entityId: updated.id,
          summary: `Edición de red «${updated.name}» (${updated.cidr}).`,
        });
      }
    );

    return updated;
  }

  async deleteSafe(id: string): Promise<void> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en subredes CIDR');

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.networks.get(id);
        if (!existing) return;
        const prevIps = await this.database.ipAddresses.where('networkId').equals(id).toArray();
        deletionUndoManager.push({ label: `Red CIDR «${existing.name}» (${existing.cidr})`, payload: { networks: [existing], ipAddresses: prevIps } });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de red «${existing.name}»`
        );

        const now = nowIso();
        const linkedIps = await this.database.ipAddresses
          .where('networkId')
          .equals(id)
          .toArray();

        for (const ip of linkedIps) {
          await this.database.ipAddresses.put({
            ...ip,
            networkId: undefined,
            updatedAt: now,
          });
        }

        const diagrams = await this.database.diagrams
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        for (const diag of diagrams) {
          if (diag.busSegments.some((b) => b.networkId === id)) {
            await this.database.diagrams.put({
              ...diag,
              busSegments: diag.busSegments.map((b) =>
                b.networkId === id ? { ...b, networkId: undefined } : b
              ),
              updatedAt: now,
            });
          }
        }

        await this.database.networks.delete(id);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'network',
          entityId: id,
          summary: `Eliminación de red «${existing.name}» (${existing.cidr}; ${linkedIps.length} IPs conservadas).`,
        });
      }
    );
  }
}

export const networkRepository = new NetworkRepository(db);
