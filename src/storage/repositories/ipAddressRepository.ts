import {
  DEVICE_ROLE_LABELS,
  IP_CATEGORY_LABELS,
  type IpCategory,
} from '../../domain/models/catalogs';
import type { IpAddress, Network } from '../../domain/models/entities';
import {
  createIpAddressInputSchema,
  type CreateIpAddressInput,
} from '../../domain/models/schemas';
import {
  evaluateIpCoherence,
  parseIpv4ToInt,
  parsePrefixOrMask,
  prefixToMask,
  resolveNetworkColor,
  type AddressingValidationIssue,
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

export interface DuplicateIpPeerInfo {
  deviceId: string;
  deviceName: string;
  groupName?: string;
  category: IpCategory;
}

export interface GatewayCandidateOption {
  ipAddress: string;
  deviceId: string;
  deviceName: string;
  roleLabel: string;
  isPreferredGatewayRole: boolean;
}

export interface IpAddressDetailedItem {
  ip: IpAddress;
  subnetMask: string;
  interfaceName?: string;
  networkName?: string;
  networkCidr?: string;
  linkedLocalIpAddress?: string;
  effectiveColor: string;
  duplicateCountInInstallation: number;
  duplicatePeers: DuplicateIpPeerInfo[];
  issues: AddressingValidationIssue[];
}

export interface UpdateIpAddressPatch {
  interfaceId?: string;
  linkedLocalIpId?: string;
  category?: IpCategory;
  vrfScope?: string;
  address?: string;
  prefixOrMask?: number | string;
  gateway?: string;
  networkId?: string;
  vlanId?: number;
  notes?: string;
}

export class IpAddressRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listByDevice(deviceId: string): Promise<IpAddress[]> {
    const items = await this.database.ipAddresses
      .where('deviceId')
      .equals(deviceId)
      .toArray();
    return items.sort((a, b) => a.ipInt - b.ipInt);
  }

  async listGatewayDeviceCandidates(
    installationId: string,
    excludeDeviceId?: string
  ): Promise<GatewayCandidateOption[]> {
    const [devices, ips] = await Promise.all([
      this.database.devices
        .where('installationId')
        .equals(installationId)
        .toArray(),
      this.database.ipAddresses
        .where('installationId')
        .equals(installationId)
        .toArray(),
    ]);

    const devMap = new Map(devices.map((d) => [d.id, d]));
    const options: GatewayCandidateOption[] = [];

    for (const ip of ips) {
      if (excludeDeviceId && ip.deviceId === excludeDeviceId) continue;
      const dev = devMap.get(ip.deviceId);
      if (!dev || dev.isHidden) continue;

      const isPreferred =
        dev.role === 'router' ||
        dev.role === 'firewall' ||
        dev.role === 'vsat_modem' ||
        dev.role === 'switch';

      options.push({
        ipAddress: ip.address,
        deviceId: dev.id,
        deviceName: dev.name,
        roleLabel: (DEVICE_ROLE_LABELS as Record<string, string>)[dev.role] ?? dev.role,
        isPreferredGatewayRole: isPreferred,
      });
    }

    return options.sort((a, b) => {
      if (a.isPreferredGatewayRole !== b.isPreferredGatewayRole) {
        return a.isPreferredGatewayRole ? -1 : 1;
      }
      return a.deviceName.localeCompare(b.deviceName, 'es');
    });
  }

  async listDetailedByDevice(
    deviceId: string
  ): Promise<IpAddressDetailedItem[]> {
    const device = await this.database.devices.get(deviceId);
    if (!device) return [];

    const [
      deviceIps,
      allInstIps,
      allInstDevices,
      allGroups,
      interfaces,
      networks,
      settings,
      allConnsGlobal,
      allInstsGlobal,
      allIpsGlobal,
      allDevsGlobal,
    ] = await Promise.all([
      this.listByDevice(deviceId),
      this.database.ipAddresses
        .where('installationId')
        .equals(device.installationId)
        .toArray(),
      this.database.devices
        .where('installationId')
        .equals(device.installationId)
        .toArray(),
      this.database.groups
        .where('installationId')
        .equals(device.installationId)
        .toArray(),
      this.database.interfaces.where('deviceId').equals(deviceId).toArray(),
      this.database.networks
        .where('installationId')
        .equals(device.installationId)
        .toArray(),
      this.database.appSettings.get('global'),
      this.database.connections.toArray(),
      this.database.installations.toArray(),
      this.database.ipAddresses.toArray(),
      this.database.devices.toArray(),
    ]);

    // Calcular instalaciones vecinas interconectadas con `device.installationId` (BFS) para vigilar IPs duplicadas en red compartida (aviso no bloqueante)
    const peerInstIds = new Set<string>();
    const instAdj = new Map<string, Set<string>>();
    for (const c of allConnsGlobal) {
      if (
        (c.isInterPlantLink ||
          (c.targetInstallationId &&
            c.targetInstallationId !== c.installationId)) &&
        c.targetInstallationId
      ) {
        const a = instAdj.get(c.installationId) ?? new Set<string>();
        a.add(c.targetInstallationId);
        instAdj.set(c.installationId, a);
        const b = instAdj.get(c.targetInstallationId) ?? new Set<string>();
        b.add(c.installationId);
        instAdj.set(c.targetInstallationId, b);
      }
    }
    const bfsQ = [device.installationId];
    const visitedInst = new Set<string>([device.installationId]);
    while (bfsQ.length > 0) {
      const cur = bfsQ.shift()!;
      for (const nxt of instAdj.get(cur) ?? []) {
        if (!visitedInst.has(nxt)) {
          visitedInst.add(nxt);
          peerInstIds.add(nxt);
          bfsQ.push(nxt);
        }
      }
    }
    const instNameById = new Map(allInstsGlobal.map((i) => [i.id, i.name]));
    const globalDevById = new Map(allDevsGlobal.map((d) => [d.id, d]));
    const interPlantIpsByAddr = new Map<string, IpAddress[]>();
    if (peerInstIds.size > 0) {
      for (const gIp of allIpsGlobal) {
        if (peerInstIds.has(gIp.installationId)) {
          const arr = interPlantIpsByAddr.get(gIp.address) ?? [];
          arr.push(gIp);
          interPlantIpsByAddr.set(gIp.address, arr);
        }
      }
    }

    const ifaceMap = new Map(interfaces.map((i) => [i.id, i]));
    const netMap = new Map(networks.map((n) => [n.id, n]));
    const devMap = new Map(allInstDevices.map((d) => [d.id, d]));
    const grpMap = new Map(allGroups.map((g) => [g.id, g.name]));
    const ipMap = new Map(deviceIps.map((i) => [i.id, i]));
    const rules = settings?.subnetColorRules ?? [];

    const ipsByAddress = new Map<string, IpAddress[]>();
    for (const item of allInstIps) {
      const list = ipsByAddress.get(item.address) ?? [];
      list.push(item);
      ipsByAddress.set(item.address, list);
    }

    return deviceIps.map((ip) => {
      const assocNet: Network | undefined = ip.networkId
        ? netMap.get(ip.networkId)
        : undefined;
      const iface = ip.interfaceId ? ifaceMap.get(ip.interfaceId) : undefined;
      const linkedLocal = ip.linkedLocalIpId
        ? ipMap.get(ip.linkedLocalIpId)
        : undefined;

      const sameAddrList = ipsByAddress.get(ip.address) ?? [ip];
      const dupCount = sameAddrList.length;

      const duplicatePeers: DuplicateIpPeerInfo[] = sameAddrList
        .filter((other) => other.id !== ip.id)
        .map((other) => {
          const otherDev = devMap.get(other.deviceId);
          return {
            deviceId: other.deviceId,
            deviceName: otherDev?.name ?? 'Dispositivo desconocido',
            groupName: otherDev?.groupId
              ? grpMap.get(otherDev.groupId)
              : undefined,
            category: other.category,
          };
        });

      const issues = evaluateIpCoherence({
        address: ip.address,
        prefixLength: ip.prefixLength,
        gateway: ip.gateway,
        associatedNetworkCidr: assocNet?.cidr,
        associatedNetworkVlan: assocNet?.vlanId,
        ipVlanId: ip.vlanId,
      });

      const interPlantMatches = interPlantIpsByAddr.get(ip.address) ?? [];
      if (interPlantMatches.length > 0) {
        const crossLabels = interPlantMatches.map((m) => {
          const pName = instNameById.get(m.installationId) ?? 'Otra planta';
          const dName = globalDevById.get(m.deviceId)?.name ?? 'Equipo';
          return `«${dName}» (${pName})`;
        });
        issues.unshift({
          code: 'DUPLICATE_IP_IN_INSTALLATION',
          severity: 'warning',
          message: `Aviso de red compartida: esta IP también existe en instalación interconectada: ${crossLabels.join(', ')}.`,
        });
      }

      if (dupCount > 1) {
        const peerNames = duplicatePeers.map((p) => `«${p.deviceName}»`).join(', ');
        issues.unshift({
          code: 'DUPLICATE_IP_IN_INSTALLATION',
          severity: 'error',
          message: `IP duplicada (${dupCount} equipos): también asignada a ${peerNames}.`,
        });
      }

      const effectiveColor = assocNet
        ? resolveNetworkColor(assocNet.cidr, rules, assocNet.colorOverride)
        : resolveNetworkColor(ip.address, rules);

      return {
        ip,
        subnetMask: prefixToMask(ip.prefixLength),
        interfaceName: iface?.name,
        networkName: assocNet?.name,
        networkCidr: assocNet?.cidr,
        linkedLocalIpAddress: linkedLocal?.address,
        effectiveColor,
        duplicateCountInInstallation: dupCount,
        duplicatePeers,
        issues,
      };
    });
  }

  private async validateIpRelations(params: {
    installationId: string;
    deviceId: string;
    currentIpId: string | null;
    interfaceId?: string;
    networkId?: string;
    linkedLocalIpId?: string;
  }): Promise<Network | undefined> {
    if (params.interfaceId) {
      const iface = await this.database.interfaces.get(params.interfaceId);
      if (!iface || iface.deviceId !== params.deviceId) {
        throw new Error(
          'La interfaz seleccionada no pertenece a este dispositivo.'
        );
      }
    }

    let resolvedNetwork: Network | undefined;
    if (params.networkId) {
      resolvedNetwork = await this.database.networks.get(params.networkId);
      if (
        !resolvedNetwork ||
        resolvedNetwork.installationId !== params.installationId
      ) {
        throw new Error(
          'La red asociada no pertenece a la misma instalación.'
        );
      }
    }

    if (params.linkedLocalIpId) {
      if (params.currentIpId && params.linkedLocalIpId === params.currentIpId) {
        throw new Error('Una IP NAT no puede vincularse consigo misma.');
      }
      const targetIp = await this.database.ipAddresses.get(
        params.linkedLocalIpId
      );
      if (!targetIp || targetIp.deviceId !== params.deviceId) {
        throw new Error(
          'La IP local vinculada debe pertenecer al mismo dispositivo.'
        );
      }
    }

    return resolvedNetwork;
  }

  async create(
    rawInput: CreateIpAddressInput & { autoMatchNetwork?: boolean }
  ): Promise<IpAddress> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en direcciones IPv4');
    const validated = createIpAddressInputSchema.parse(rawInput);
    const ipInt = parseIpv4ToInt(validated.address);
    if (ipInt === null) {
      throw new Error('Dirección IPv4 inválida.');
    }

    let created!: IpAddress;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const device = await this.database.devices.get(validated.deviceId);
        if (!device) {
          throw new Error('El dispositivo indicado no existe.');
        }

        let resolvedNetwork = await this.validateIpRelations({
          installationId: device.installationId,
          deviceId: device.id,
          currentIpId: null,
          interfaceId: validated.interfaceId,
          networkId: validated.networkId,
          linkedLocalIpId: validated.linkedLocalIpId,
        });

        if (!resolvedNetwork && rawInput.autoMatchNetwork !== false) {
          const allNetworks = await this.database.networks
            .where('installationId')
            .equals(device.installationId)
            .toArray();
          for (const net of allNetworks) {
            if (ipInt >= net.networkInt && ipInt <= net.broadcastInt) {
              if (!resolvedNetwork || net.prefixLength > resolvedNetwork.prefixLength) {
                resolvedNetwork = net;
              }
            }
          }
        }

        await markPendingReviewIfValidated(
          this.database,
          device.installationId,
          `Asignación de IP ${validated.address}/${validated.prefixOrMask} en «${device.name}»`
        );

        const now = nowIso();
        const defaultVrf =
          validated.vrfScope ??
          (validated.category === 'nat_corporate'
            ? 'EXP'
            : validated.category === 'tso_telecontrol'
              ? 'TSO'
              : undefined);

        created = {
          id: generateId(),
          installationId: device.installationId,
          deviceId: device.id,
          interfaceId: validated.interfaceId,
          linkedLocalIpId: validated.linkedLocalIpId,
          category: validated.category,
          vrfScope: defaultVrf,
          address: validated.address,
          ipInt,
          prefixLength: validated.prefixOrMask,
          gateway: validated.gateway ?? resolvedNetwork?.defaultGateway,
          networkId: resolvedNetwork?.id,
          vlanId: validated.vlanId ?? resolvedNetwork?.vlanId,
          notes: validated.notes,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.ipAddresses.add(created);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: device.installationId,
          operation: 'create',
          entityType: 'ipAddress',
          entityId: created.id,
          summary: `Alta de ${IP_CATEGORY_LABELS[created.category]} ${created.address}/${created.prefixLength} en «${device.name}».`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateIpAddressPatch): Promise<IpAddress> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en direcciones IPv4');
    let updated!: IpAddress;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.ipAddresses.get(id);
        if (!existing) {
          throw new Error('No se encontró el registro de dirección IP.');
        }

        const nextAddress =
          patch.address !== undefined
            ? sanitizeText(patch.address)
            : existing.address;
        const nextIpInt = parseIpv4ToInt(nextAddress);
        if (nextIpInt === null) {
          throw new Error('Introduce una dirección IPv4 válida.');
        }

        const nextPrefix =
          patch.prefixOrMask !== undefined
            ? parsePrefixOrMask(patch.prefixOrMask)
            : existing.prefixLength;
        if (nextPrefix === null) {
          throw new Error(
            'Introduce un prefijo (/0../32) o una máscara decimal válida.'
          );
        }

        const nextGateway =
          'gateway' in patch
            ? sanitizeText(patch.gateway) || undefined
            : existing.gateway;
        if (nextGateway !== undefined && parseIpv4ToInt(nextGateway) === null) {
          throw new Error('El gateway indicado no es una dirección IPv4 válida.');
        }

        const nextInterfaceId =
          'interfaceId' in patch
            ? sanitizeText(patch.interfaceId) || undefined
            : existing.interfaceId;
        const nextNetworkId =
          'networkId' in patch
            ? sanitizeText(patch.networkId) || undefined
            : existing.networkId;
        const nextLinkedLocalIpId =
          'linkedLocalIpId' in patch
            ? sanitizeText(patch.linkedLocalIpId) || undefined
            : existing.linkedLocalIpId;

        await this.validateIpRelations({
          installationId: existing.installationId,
          deviceId: existing.deviceId,
          currentIpId: id,
          interfaceId: nextInterfaceId,
          networkId: nextNetworkId,
          linkedLocalIpId: nextLinkedLocalIpId,
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de IP ${existing.address} -> ${nextAddress}`
        );

        const now = nowIso();
        updated = {
          ...existing,
          interfaceId: nextInterfaceId,
          linkedLocalIpId: nextLinkedLocalIpId,
          category: patch.category ?? existing.category,
          vrfScope:
            'vrfScope' in patch
              ? sanitizeText(patch.vrfScope) || undefined
              : existing.vrfScope,
          address: nextAddress,
          ipInt: nextIpInt,
          prefixLength: nextPrefix,
          gateway: nextGateway,
          networkId: nextNetworkId,
          vlanId: 'vlanId' in patch ? patch.vlanId : existing.vlanId,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.ipAddresses.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'ipAddress',
          entityId: updated.id,
          summary: `Edición de dirección IP ${updated.address}/${updated.prefixLength}.`,
        });
      }
    );

    return updated;
  }

  async delete(id: string): Promise<void> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en direcciones IPv4');

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.ipAddresses.get(id);
        if (!existing) return;

        const siblingIps = await this.database.ipAddresses
          .where('deviceId')
          .equals(existing.deviceId)
          .toArray();
        const linkedSiblings = siblingIps.filter((s) => s.linkedLocalIpId === id);

        deletionUndoManager.push({
          label: `Dirección IP ${existing.address}/${existing.prefixLength}`,
          payload: {
            ipAddresses: [existing, ...linkedSiblings],
          },
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de IP ${existing.address}`
        );

        const now = nowIso();
        for (const sib of linkedSiblings) {
          await this.database.ipAddresses.put({
            ...sib,
            linkedLocalIpId: undefined,
            updatedAt: now,
          });
        }

        await this.database.ipAddresses.delete(id);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'ipAddress',
          entityId: id,
          summary: `Eliminación de dirección IP ${existing.address}/${existing.prefixLength}.`,
        });
      }
    );
  }
}

export const ipAddressRepository = new IpAddressRepository(db);
