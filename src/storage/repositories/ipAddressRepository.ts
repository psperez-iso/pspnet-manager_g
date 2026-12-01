import { IP_CATEGORY_LABELS, type IpCategory } from '../../domain/models/catalogs';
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
import { db, type PSPnetDatabase } from '../db';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface IpAddressDetailedItem {
  ip: IpAddress;
  subnetMask: string;
  interfaceName?: string;
  networkName?: string;
  networkCidr?: string;
  linkedLocalIpAddress?: string;
  effectiveColor: string;
  duplicateCountInInstallation: number;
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

  async listDetailedByDevice(
    deviceId: string
  ): Promise<IpAddressDetailedItem[]> {
    const device = await this.database.devices.get(deviceId);
    if (!device) return [];

    const [deviceIps, allInstIps, interfaces, networks, settings] =
      await Promise.all([
        this.listByDevice(deviceId),
        this.database.ipAddresses
          .where('installationId')
          .equals(device.installationId)
          .toArray(),
        this.database.interfaces.where('deviceId').equals(deviceId).toArray(),
        this.database.networks
          .where('installationId')
          .equals(device.installationId)
          .toArray(),
        this.database.appSettings.get('global'),
      ]);

    const ifaceMap = new Map(interfaces.map((i) => [i.id, i]));
    const netMap = new Map(networks.map((n) => [n.id, n]));
    const ipMap = new Map(deviceIps.map((i) => [i.id, i]));
    const rules = settings?.subnetColorRules ?? [];

    const addressFreq = new Map<string, number>();
    for (const item of allInstIps) {
      const key = `${item.address}`;
      addressFreq.set(key, (addressFreq.get(key) ?? 0) + 1);
    }

    return deviceIps.map((ip) => {
      const assocNet: Network | undefined = ip.networkId
        ? netMap.get(ip.networkId)
        : undefined;
      const iface = ip.interfaceId ? ifaceMap.get(ip.interfaceId) : undefined;
      const linkedLocal = ip.linkedLocalIpId
        ? ipMap.get(ip.linkedLocalIpId)
        : undefined;

      const dupCount = addressFreq.get(ip.address) ?? 1;
      const issues = evaluateIpCoherence({
        address: ip.address,
        prefixLength: ip.prefixLength,
        gateway: ip.gateway,
        associatedNetworkCidr: assocNet?.cidr,
        associatedNetworkVlan: assocNet?.vlanId,
        ipVlanId: ip.vlanId,
      });

      if (dupCount > 1) {
        issues.unshift({
          code: 'DUPLICATE_IP_IN_INSTALLATION',
          severity: 'error',
          message: `IP duplicada: ${ip.address} está asignada ${dupCount} veces en esta instalación.`,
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

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.ipAddresses.get(id);
        if (!existing) return;

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de IP ${existing.address}`
        );

        const now = nowIso();
        const siblingIps = await this.database.ipAddresses
          .where('deviceId')
          .equals(existing.deviceId)
          .toArray();
        for (const sib of siblingIps) {
          if (sib.linkedLocalIpId === id) {
            await this.database.ipAddresses.put({
              ...sib,
              linkedLocalIpId: undefined,
              updatedAt: now,
            });
          }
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
