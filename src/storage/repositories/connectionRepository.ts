import {
  CONNECTION_MEDIUM_LABELS,
  CONNECTION_STATE_LABELS,
  type ConnectionMediumType,
  type ConnectionValidationState,
} from '../../domain/models/catalogs';
import type { Connection } from '../../domain/models/entities';
import {
  createConnectionInputSchema,
  type CreateConnectionInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';
import { parseIpv4ToInt, computeNetworkFromIpAndPrefix } from '../../domain/ipv4/ipv4Engine';
import { appActionUndoService } from '../appActionUndoService';
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export type UpdateConnectionPatch = Partial<
  Pick<
    Connection,
    | 'sourceInterfaceId'
    | 'sourcePortLabel'
    | 'sourceIpId'
    | 'targetInstallationId'
    | 'targetDeviceId'
    | 'targetInterfaceId'
    | 'targetPortLabel'
    | 'targetIpId'
    | 'associatedVlanId'
    | 'mediumType'
    | 'protocolLabel'
    | 'validationState'
    | 'isNatLink'
    | 'isInterPlantLink'
    | 'label'
    | 'notes'
  >
>;

export class ConnectionRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  /**
   * Lista únicamente los enlaces internos de una instalación (excluyendo enlaces inter-planta entre instalaciones distintas).
   */
  async listByInstallation(installationId: string): Promise<Connection[]> {
    const raw = await this.database.connections
      .where('installationId')
      .equals(installationId)
      .toArray();
    return raw.filter(
      (c) =>
        !c.isInterPlantLink &&
        (!c.targetInstallationId || c.targetInstallationId === installationId)
    );
  }

  /**
   * Lista todos los enlaces de interconexión entre instalaciones donde participa `installationId`
   * (ya sea como instalación origen o como instalación destino).
   */
  async listInterPlantForInstallation(
    installationId: string
  ): Promise<Connection[]> {
    const all = await this.database.connections.toArray();
    return all.filter(
      (c) =>
        (c.isInterPlantLink ||
          (c.targetInstallationId &&
            c.targetInstallationId !== c.installationId)) &&
        (c.installationId === installationId ||
          c.targetInstallationId === installationId)
    );
  }

  /**
   * Devuelve mediante búsqueda en anchura (BFS) todas las instalaciones del grupo interconectado
   * que comparten infraestructura de red con `seedInstallationId` (incluyendo `seedInstallationId` en primer lugar).
   */
  async getInterconnectedClusterInstallationIds(
    seedInstallationId: string
  ): Promise<string[]> {
    if (!seedInstallationId) return [];
    const [allConns, allInsts] = await Promise.all([
      this.database.connections.toArray(),
      this.database.installations.toArray(),
    ]);
    const validInstIds = new Set(allInsts.map((i) => i.id));
    if (!validInstIds.has(seedInstallationId)) return [seedInstallationId];

    const adj = new Map<string, Set<string>>();
    for (const c of allConns) {
      const dstInst = c.targetInstallationId;
      if (
        (c.isInterPlantLink || (dstInst && dstInst !== c.installationId)) &&
        dstInst &&
        dstInst !== c.installationId &&
        validInstIds.has(c.installationId) &&
        validInstIds.has(dstInst)
      ) {
        const s1 = adj.get(c.installationId) ?? new Set<string>();
        s1.add(dstInst);
        adj.set(c.installationId, s1);

        const s2 = adj.get(dstInst) ?? new Set<string>();
        s2.add(c.installationId);
        adj.set(dstInst, s2);
      }
    }

    const visited = new Set<string>([seedInstallationId]);
    const queue = [seedInstallationId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    return Array.from(visited);
  }

  /**
   * Lista todas las conexiones (tanto internas como inter-planta) comprendidas entre un subconjunto activo de instalaciones.
   */
  async listForInstallationSet(
    installationIds: string[]
  ): Promise<Connection[]> {
    const idSet = new Set(installationIds);
    const all = await this.database.connections.toArray();
    return all.filter((c) => {
      const dstInst = c.targetInstallationId || c.installationId;
      return idSet.has(c.installationId) && idSet.has(dstInst);
    });
  }

  async getById(id: string): Promise<Connection | undefined> {
    return this.database.connections.get(id);
  }

  private async validateEndpoints(params: {
    installationId: string;
    targetInstallationId?: string;
    sourceDeviceId: string;
    sourceInterfaceId?: string;
    targetDeviceId: string;
    targetInterfaceId?: string;
  }): Promise<{
    sourceName: string;
    targetName: string;
    effectiveTargetInstallationId: string;
    isCrossPlant: boolean;
    resolvedSourcePort?: string;
    resolvedTargetPort?: string;
  }> {
    const [srcDev, tgtDev] = await Promise.all([
      this.database.devices.get(params.sourceDeviceId),
      this.database.devices.get(params.targetDeviceId),
    ]);

    if (!srcDev || srcDev.installationId !== params.installationId) {
      throw new Error('El dispositivo de origen no pertenece a esta instalación.');
    }
    if (!tgtDev) {
      throw new Error('El dispositivo de destino no existe.');
    }
    const expectedTgtInst =
      params.targetInstallationId || tgtDev.installationId;
    if (tgtDev.installationId !== expectedTgtInst) {
      throw new Error('El dispositivo de destino no pertenece a la instalación destino seleccionada.');
    }

    let resolvedSourcePort: string | undefined;
    if (params.sourceInterfaceId) {
      const srcIf = await this.database.interfaces.get(params.sourceInterfaceId);
      if (!srcIf || srcIf.deviceId !== srcDev.id) {
        throw new Error('La interfaz de origen no pertenece al dispositivo origen.');
      }
      resolvedSourcePort = srcIf.portLabel ?? srcIf.name;
    }

    let resolvedTargetPort: string | undefined;
    if (params.targetInterfaceId) {
      const tgtIf = await this.database.interfaces.get(params.targetInterfaceId);
      if (!tgtIf || tgtIf.deviceId !== tgtDev.id) {
        throw new Error('La interfaz de destino no pertenece al dispositivo destino.');
      }
      resolvedTargetPort = tgtIf.portLabel ?? tgtIf.name;
    }

    return {
      sourceName: srcDev.name,
      targetName: tgtDev.name,
      effectiveTargetInstallationId: tgtDev.installationId,
      isCrossPlant: tgtDev.installationId !== srcDev.installationId,
      resolvedSourcePort,
      resolvedTargetPort,
    };
  }

  /**
   * Crea un enlace explícito entre dos dispositivos/puertos.
   * Nunca convierte sugerencias en enlaces confirmados sin acción explícita del usuario.
   */
  async create(rawInput: CreateConnectionInput): Promise<Connection> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en enlaces de red');
    const validated = createConnectionInputSchema.parse(rawInput);

    let created!: Connection;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const endpoints = await this.validateEndpoints({
          installationId: validated.installationId,
          targetInstallationId: validated.targetInstallationId,
          sourceDeviceId: validated.sourceDeviceId,
          sourceInterfaceId: validated.sourceInterfaceId,
          targetDeviceId: validated.targetDeviceId,
          targetInterfaceId: validated.targetInterfaceId,
        });

        await markPendingReviewIfValidated(
          this.database,
          validated.installationId,
          `Alta de enlace ${endpoints.sourceName} ↔ ${endpoints.targetName}`
        );

        const now = nowIso();
        created = {
          id: generateId(),
          installationId: validated.installationId,
          sourceDeviceId: validated.sourceDeviceId,
          sourceInterfaceId: validated.sourceInterfaceId,
          sourcePortLabel:
            validated.sourcePortLabel ?? endpoints.resolvedSourcePort,
          sourceIpId: validated.sourceIpId,
          targetInstallationId: endpoints.isCrossPlant
            ? endpoints.effectiveTargetInstallationId
            : undefined,
          targetDeviceId: validated.targetDeviceId,
          targetInterfaceId: validated.targetInterfaceId,
          targetPortLabel:
            validated.targetPortLabel ?? endpoints.resolvedTargetPort,
          targetIpId: validated.targetIpId,
          associatedVlanId: validated.associatedVlanId,
          mediumType: validated.mediumType,
          protocolLabel: validated.protocolLabel,
          validationState: validated.validationState,
          isNatLink: validated.isNatLink,
          isInterPlantLink: endpoints.isCrossPlant
            ? true
            : validated.isInterPlantLink,
          label:
            validated.label ??
            (endpoints.isCrossPlant ? 'enlace' : undefined),
          notes: validated.notes,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.connections.add(created);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: created.installationId,
          operation: 'create',
          entityType: 'connection',
          entityId: created.id,
          summary: `Enlace registrado (${CONNECTION_MEDIUM_LABELS[created.mediumType]}, ${CONNECTION_STATE_LABELS[created.validationState]}): «${endpoints.sourceName}»${created.sourcePortLabel ? ` [${created.sourcePortLabel}]` : ''} ↔ «${endpoints.targetName}»${created.targetPortLabel ? ` [${created.targetPortLabel}]` : ''}.`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateConnectionPatch): Promise<Connection> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en enlaces de red');
    let updated!: Connection;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.connections.get(id);
        if (!existing) {
          throw new Error('No se encontró el enlace solicitado.');
        }

        const nextSrcIfId =
          'sourceInterfaceId' in patch
            ? sanitizeText(patch.sourceInterfaceId) || undefined
            : existing.sourceInterfaceId;
        const nextTgtIfId =
          'targetInterfaceId' in patch
            ? sanitizeText(patch.targetInterfaceId) || undefined
            : existing.targetInterfaceId;

        const nextTgtDevId = patch.targetDeviceId ?? existing.targetDeviceId;
        const nextTgtInstId =
          patch.targetInstallationId ?? existing.targetInstallationId;
        const endpoints = await this.validateEndpoints({
          installationId: existing.installationId,
          targetInstallationId: nextTgtInstId,
          sourceDeviceId: existing.sourceDeviceId,
          sourceInterfaceId: nextSrcIfId,
          targetDeviceId: nextTgtDevId,
          targetInstallationId: endpoints.isCrossPlant
            ? endpoints.effectiveTargetInstallationId
            : undefined,
          targetDeviceId: nextTgtDevId,
          targetInterfaceId: nextTgtIfId,
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de enlace ${endpoints.sourceName} ↔ ${endpoints.targetName}`
        );

        const now = nowIso();
        updated = {
          ...existing,
          sourceInterfaceId: nextSrcIfId,
          sourcePortLabel:
            'sourcePortLabel' in patch
              ? sanitizeText(patch.sourcePortLabel) ||
                endpoints.resolvedSourcePort
              : existing.sourcePortLabel,
          targetInterfaceId: nextTgtIfId,
          sourceIpId:
            'sourceIpId' in patch
              ? sanitizeText(patch.sourceIpId) || undefined
              : existing.sourceIpId,
          targetPortLabel:
            'targetPortLabel' in patch
              ? sanitizeText(patch.targetPortLabel) ||
                endpoints.resolvedTargetPort
              : existing.targetPortLabel,
          targetIpId:
            'targetIpId' in patch
              ? sanitizeText(patch.targetIpId) || undefined
              : existing.targetIpId,
          associatedVlanId:
            'associatedVlanId' in patch
              ? patch.associatedVlanId
              : existing.associatedVlanId,
          mediumType: (patch.mediumType ??
            existing.mediumType) as ConnectionMediumType,
          protocolLabel:
            'protocolLabel' in patch
              ? sanitizeText(patch.protocolLabel) || undefined
              : existing.protocolLabel,
          validationState: (patch.validationState ??
            existing.validationState) as ConnectionValidationState,
          isNatLink: 'isNatLink' in patch ? patch.isNatLink : existing.isNatLink,
          isInterPlantLink: endpoints.isCrossPlant
            ? true
            : 'isInterPlantLink' in patch
              ? patch.isInterPlantLink
              : existing.isInterPlantLink,
          label:
            'label' in patch
              ? sanitizeText(patch.label) || undefined
              : existing.label,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.connections.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'connection',
          entityId: updated.id,
          summary: `Edición de enlace «${endpoints.sourceName}» ↔ «${endpoints.targetName}» (${CONNECTION_STATE_LABELS[updated.validationState]}).`,
        });
      }
    );

    return updated;
  }

  /**
   * Confirma explícitamente un enlace sugerido o pendiente de validación por acción directa del usuario.
   */
  async confirmSuggestedConnection(id: string): Promise<Connection> {
    return this.update(id, { validationState: 'confirmed' });
  }

  async delete(id: string): Promise<void> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en enlaces de red');

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.connections.get(id);
        if (!existing) return;

        deletionUndoManager.push({
          label: `Enlace topológico ${existing.sourcePortLabel ?? ''} ↔ ${existing.targetPortLabel ?? ''}`.trim(),
          payload: { connections: [existing] },
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Eliminación de enlace en esquema'
        );

        const diagrams = await this.database.diagrams
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        const now = nowIso();
        for (const diag of diagrams) {
          if (diag.edgeLayouts[id]) {
            const nextEdges = { ...diag.edgeLayouts };
            delete nextEdges[id];
            await this.database.diagrams.put({
              ...diag,
              edgeLayouts: nextEdges,
              updatedAt: now,
            });
          }
        }

        await this.database.connections.delete(id);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'connection',
          entityId: id,
          summary: `Eliminación de enlace de topología (ID ${id.slice(0, 8)}).`,
        });
      }
    );
  }

  async generateSuggestedTopologyConnections(
    installationId: string
  ): Promise<{ createdCount: number }> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en enlaces de red');
    let createdCount = 0;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const [devices, ips, existingConns] = await Promise.all([
          this.database.devices
            .where('installationId')
            .equals(installationId)
            .toArray(),
          this.database.ipAddresses
            .where('installationId')
            .equals(installationId)
            .toArray(),
          this.database.connections
            .where('installationId')
            .equals(installationId)
            .toArray(),
        ]);

        const standaloneDevices = devices.filter(
          (d) => !d.isHidden && (!d.parentDeviceId || d.role === 'bmc_irmc')
        );
        if (standaloneDevices.length < 2) return;

        const pairKey = (a: string, b: string) =>
          a < b ? `${a}::${b}` : `${b}::${a}`;
        const existingPairs = new Set(
          existingConns.map((c) => pairKey(c.sourceDeviceId, c.targetDeviceId))
        );

        const ipsByDev = new Map<string, typeof ips>();
        for (const ip of ips) {
          const list = ipsByDev.get(ip.deviceId) ?? [];
          list.push(ip);
          ipsByDev.set(ip.deviceId, list);
        }

        const devicesBySubnet = new Map<string, typeof standaloneDevices>();
        for (const dev of standaloneDevices) {
          const devIps = ipsByDev.get(dev.id) ?? [];
          const seenCidrs = new Set<string>();
          for (const ip of devIps) {
            const ipInt = parseIpv4ToInt(ip.address);
            if (ipInt === null) continue;
            const cidr = computeNetworkFromIpAndPrefix(
              ipInt,
              ip.prefixLength
            ).canonicalCidr;
            if (!seenCidrs.has(cidr)) {
              seenCidrs.add(cidr);
              const bucket = devicesBySubnet.get(cidr) ?? [];
              bucket.push(dev);
              devicesBySubnet.set(cidr, bucket);
            }
          }
        }

        const firewalls = standaloneDevices.filter((d) => d.role === 'firewall');
        const mainFirewall = firewalls[0];
        const switches = standaloneDevices.filter((d) => d.role === 'switch');
        const connectedSubnetsToFw = new Set<string>();
        const now = nowIso();

        const addSuggested = async (
          srcId: string,
          tgtId: string,
          opts?: { isNat?: boolean; proto?: string }
        ) => {
          if (srcId === tgtId) return;
          const pk = pairKey(srcId, tgtId);
          if (existingPairs.has(pk)) return;
          existingPairs.add(pk);

          const conn: Connection = {
            id: generateId(),
            installationId,
            sourceDeviceId: srcId,
            targetDeviceId: tgtId,
            mediumType: opts?.isNat ? 'logical' : 'ethernet',
            protocolLabel: opts?.proto ?? (opts?.isNat ? 'NAT' : undefined),
            validationState: 'suggested',
            isNatLink: opts?.isNat,
            notes:
              'Enlace sugerido automáticamente por afinidad de red/NAT (requiere confirmación manual).',
            createdAt: now,
            updatedAt: now,
          };
          await this.database.connections.add(conn);
          createdCount += 1;
        };

        const subnetSwitchHub = new Map<string, string>();
        for (const [cidr, bucket] of devicesBySubnet.entries()) {
          const swInSubnet =
            bucket.find((d) => d.role === 'switch') ?? switches[0];
          if (swInSubnet) {
            subnetSwitchHub.set(cidr, swInSubnet.id);
            for (const member of bucket) {
              if (member.id !== swInSubnet.id) {
                await addSuggested(swInSubnet.id, member.id);
              }
            }
          }
        }

        if (mainFirewall) {
          for (const [, swId] of subnetSwitchHub.entries()) {
            if (swId !== mainFirewall.id && !connectedSubnetsToFw.has(swId)) {
              connectedSubnetsToFw.add(swId);
              await addSuggested(mainFirewall.id, swId, {
                isNat: devicesBySubnet.size > 1,
                proto: devicesBySubnet.size > 1 ? 'NAT / Inter-LAN' : undefined,
              });
            }
          }

          for (const [, bucket] of devicesBySubnet.entries()) {
            const hasSw = bucket.some((d) => d.role === 'switch');
            if (!hasSw) {
              for (const dev of bucket) {
                if (dev.id !== mainFirewall.id) {
                  await addSuggested(mainFirewall.id, dev.id, {
                    isNat: true,
                    proto: 'NAT',
                  });
                }
              }
            }
          }

          for (const dev of standaloneDevices) {
            if (dev.natFirewallDeviceId) {
              await addSuggested(dev.natFirewallDeviceId, dev.id, {
                isNat: true,
                proto: 'NAT',
              });
            }
          }
        }

        if (createdCount > 0) {
          await markPendingReviewIfValidated(
            this.database,
            installationId,
            `Generados ${createdCount} enlaces sugeridos automáticos`
          );
          await this.database.changeLogs.add({
            id: generateId(),
            timestamp: now,
            installationId,
            operation: 'create',
            entityType: 'connection',
            entityId: installationId,
            summary: `Asistente de unión topológica: generados ${createdCount} enlaces en estado «Sugerido» pendientes de confirmación.`,
          });
        }
      }
    );

    return { createdCount };
  }

  async confirmAllSuggestedConnections(installationId: string): Promise<number> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        'Validación de sugerencias de uniones en esquema'
      );
    }
    let confirmedCount = 0;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const all = await this.database.connections
          .where('installationId')
          .equals(installationId)
          .toArray();
        const suggested = all.filter((c) => c.validationState === 'suggested');
        if (suggested.length === 0) return;

        const now = nowIso();
        await this.database.connections.bulkPut(
          suggested.map((c) => ({
            ...c,
            validationState: 'confirmed',
            updatedAt: now,
          }))
        );
        confirmedCount = suggested.length;

        await markPendingReviewIfValidated(
          this.database,
          installationId,
          `Validadas ${confirmedCount} sugerencias de unión en esquema`
        );

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId,
          operation: 'update',
          entityType: 'connection',
          entityId: installationId,
          summary: `Validadas y confirmadas ${confirmedCount} sugerencia(s) automáticas de conexión en el esquema.`,
        });
      }
    );

    return confirmedCount;
  }

  /**
   * Elimina de golpe todas las conexiones en estado «Sugerido» de la instalación
   * conservando intactos los enlaces confirmados y pendientes de validar, y permitiendo Deshacer.
   */
  async deleteSuggestedConnections(installationId: string): Promise<number> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en enlaces de red');
    let deletedCount = 0;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const all = await this.database.connections
          .where('installationId')
          .equals(installationId)
          .toArray();
        const suggested = all.filter((c) => c.validationState === 'suggested');
        if (suggested.length === 0) return;

        deletionUndoManager.push({
          label: `${suggested.length} sugerencia(s) de conexión eliminadas`,
          payload: { connections: suggested },
        });

        await this.database.connections.bulkDelete(suggested.map((s) => s.id));
        deletedCount = suggested.length;

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          installationId,
          operation: 'delete',
          entityType: 'connection',
          entityId: installationId,
          summary: `Eliminadas ${deletedCount} sugerencia(s) automáticas de conexión en el esquema.`,
        });
      }
    );

    return deletedCount;
  }

  /**
   * Actualiza los extremos de un enlace existente cuando el usuario arrastra el pequeño círculo
   * de conexión en el esquema hacia otro puerto o hacia otro dispositivo.
   */
  async reconnectEndpoints(
    id: string,
    nextEndpoints: {
      sourceDeviceId: string;
      sourceInterfaceId?: string;
      targetDeviceId: string;
      targetInterfaceId?: string;
    }
  ): Promise<Connection> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en enlaces de red');
    let updated!: Connection;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.connections.get(id);
        if (!existing) {
          throw new Error('No se encontró el enlace a reconectar.');
        }

        const nextSrcDevObj = await this.database.devices.get(
          nextEndpoints.sourceDeviceId
        );
        const effSrcInstId =
          nextSrcDevObj?.installationId ?? existing.installationId;
        const endpoints = await this.validateEndpoints({
          installationId: effSrcInstId,
          sourceDeviceId: nextEndpoints.sourceDeviceId,
          sourceInterfaceId: nextEndpoints.sourceInterfaceId,
          targetDeviceId: nextEndpoints.targetDeviceId,
          targetInterfaceId: nextEndpoints.targetInterfaceId,
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Reconexión visual de cable ${endpoints.sourceName} ↔ ${endpoints.targetName}`
        );

        updated = {
          ...existing,
          installationId: effSrcInstId,
          targetInstallationId: endpoints.isCrossPlant
            ? endpoints.effectiveTargetInstallationId
            : undefined,
          isInterPlantLink: endpoints.isCrossPlant
            ? true
            : existing.isInterPlantLink,
          sourceDeviceId: nextEndpoints.sourceDeviceId,
          sourceInterfaceId: nextEndpoints.sourceInterfaceId,
          sourcePortLabel:
            nextEndpoints.sourceInterfaceId !== existing.sourceInterfaceId
              ? endpoints.resolvedSourcePort
              : existing.sourcePortLabel,
          targetDeviceId: nextEndpoints.targetDeviceId,
          targetInterfaceId: nextEndpoints.targetInterfaceId,
          targetPortLabel:
            nextEndpoints.targetInterfaceId !== existing.targetInterfaceId
              ? endpoints.resolvedTargetPort
              : existing.targetPortLabel,
          updatedAt: nowIso(),
        };

        await this.database.connections.put(updated);
      }
    );

    return updated;
  }
}

export const connectionRepository = new ConnectionRepository(db);
