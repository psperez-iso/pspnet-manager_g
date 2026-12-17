import {
  DEVICE_ROLE_LABELS,
  type DeviceRole,
  type InstallationType,
} from '../../domain/models/catalogs';
import type { Device } from '../../domain/models/entities';
import {
  createDeviceInputSchema,
  type CreateDeviceInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import {
  normalizeForSearch,
  sanitizeCustomFields,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';
import { appActionUndoService } from '../appActionUndoService';
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

import {
  evaluateIpCoherence,
  resolveNetworkColor,
  sortByCorporateTechnicalIpv4Priority,
} from '../../domain/ipv4/ipv4Engine';
import type { IpCategory } from '../../domain/models/catalogs';

export interface DeviceSearchFilters {
  installationId?: string | 'all';
  installationType?: InstallationType | 'all';
  query?: string;
  role?: DeviceRole | string | 'all';
  groupId?: string | 'all' | 'unassigned';
  vendor?: string | 'all';
  networkId?: string | 'all';
  visibility?: 'visible_only' | 'all' | 'hidden_only';
}

export interface DeviceIpBadgeInfo {
  id: string;
  address: string;
  cidrDisplay: string;
  category: IpCategory;
  vrfScope?: string;
  vlanId?: number;
  interfaceName?: string;
  colorHex: string;
  hasWarningOrError: boolean;
  issueTooltip?: string;
  duplicatePeers: Array<{ deviceId: string; deviceName: string }>;
}

export interface DeviceListItem {
  device: Device;
  installationName: string;
  groupName?: string;
  parentDeviceName?: string;
  clusterParentName?: string;
  clusteredMembersCount: number;
  natFirewallName?: string;
  childDevicesCount: number;
  ipSummaries: string[];
  ipBadges: DeviceIpBadgeInfo[];
  interfacesCount: number;
  duplicateNameCount: number;
}

export type UpdateDevicePatch = Partial<
  Pick<
    Device,
    | 'name'
    | 'role'
    | 'vendor'
    | 'model'
    | 'serialNumber'
    | 'groupId'
    | 'parentDeviceId'
    | 'clusterParentId'
    | 'natFirewallDeviceId'
    | 'iconOverride'
    | 'realisticIconOverride'
    | 'textColorOverride'
    | 'isHidden'
    | 'isVirtual'
    | 'incomingPorts'
    | 'outgoingPorts'
    | 'externalAccess'
    | 'customFields'
    | 'notes'
  >
>;

export class DeviceRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async getById(id: string): Promise<Device | undefined> {
    return this.database.devices.get(id);
  }

  async listAll(includeHidden = true): Promise<Device[]> {
    const items = await this.database.devices.toArray();
    const filtered = includeHidden ? items : items.filter((d) => !d.isHidden);
    return filtered.sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { numeric: true })
    );
  }

  async listByInstallation(
    installationId: string,
    includeHidden = true
  ): Promise<Device[]> {
    const items = await this.database.devices
      .where('installationId')
      .equals(installationId)
      .toArray();
    const filtered = includeHidden ? items : items.filter((d) => !d.isHidden);
    return filtered.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async listDistinctVendors(installationId?: string): Promise<string[]> {
    const devices =
      installationId && installationId !== 'all'
        ? await this.database.devices
            .where('installationId')
            .equals(installationId)
            .toArray()
        : await this.database.devices.toArray();

    const set = new Set<string>();
    for (const d of devices) {
      const clean = sanitizeText(d.vendor);
      if (clean.length > 0) {
        set.add(clean);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }

  async search(filters: DeviceSearchFilters = {}): Promise<DeviceListItem[]> {
    const scopedInstId =
      filters.installationId && filters.installationId !== 'all'
        ? filters.installationId
        : null;

    const [
      installations,
      groups,
      allDevices,
      allIps,
      allInterfaces,
      allNetworks,
      settings,
    ] = await Promise.all([
      scopedInstId
        ? this.database.installations
            .where('id')
            .equals(scopedInstId)
            .toArray()
        : this.database.installations.toArray(),
      scopedInstId
        ? this.database.groups
            .where('installationId')
            .equals(scopedInstId)
            .toArray()
        : this.database.groups.toArray(),
      scopedInstId
        ? this.database.devices
            .where('installationId')
            .equals(scopedInstId)
            .toArray()
        : this.database.devices.toArray(),
      scopedInstId
        ? this.database.ipAddresses
            .where('installationId')
            .equals(scopedInstId)
            .toArray()
        : this.database.ipAddresses.toArray(),
      scopedInstId
        ? this.database.interfaces
            .where('installationId')
            .equals(scopedInstId)
            .toArray()
        : this.database.interfaces.toArray(),
      scopedInstId
        ? this.database.networks
            .where('installationId')
            .equals(scopedInstId)
            .toArray()
        : this.database.networks.toArray(),
      this.database.appSettings.get('global'),
    ]);

    const installationMap = new Map(installations.map((i) => [i.id, i.name]));
    const installationTypeMap = new Map(installations.map((i) => [i.id, i.type]));
    const groupMap = new Map(groups.map((g) => [g.id, g.name]));
    const deviceMap = new Map(allDevices.map((d) => [d.id, d]));
    const ifaceMap = new Map(allInterfaces.map((i) => [i.id, i]));
    const netMap = new Map(allNetworks.map((n) => [n.id, n]));
    const colorRules = settings?.subnetColorRules ?? [];

    const childrenCountMap = new Map<string, number>();
    const clusterCountMap = new Map<string, number>();
    const nameFrequencyByInst = new Map<string, number>();

    for (const dev of allDevices) {
      if (dev.parentDeviceId) {
        childrenCountMap.set(
          dev.parentDeviceId,
          (childrenCountMap.get(dev.parentDeviceId) ?? 0) + 1
        );
      }
      if (dev.clusterParentId) {
        clusterCountMap.set(
          dev.clusterParentId,
          (clusterCountMap.get(dev.clusterParentId) ?? 0) + 1
        );
      }
      const normNameKey = `${dev.installationId}::${normalizeForSearch(dev.name)}`;
      nameFrequencyByInst.set(
        normNameKey,
        (nameFrequencyByInst.get(normNameKey) ?? 0) + 1
      );
    }

    const ipsByInstAddr = new Map<string, typeof allIps>();
    for (const ip of allIps) {
      const k = `${ip.installationId}::${ip.address}`;
      const bucket = ipsByInstAddr.get(k) ?? [];
      bucket.push(ip);
      ipsByInstAddr.set(k, bucket);
    }

    const ipsByDevice = new Map<string, string[]>();
    const badgesByDevice = new Map<string, DeviceIpBadgeInfo[]>();
    const networkIdsByDevice = new Set<string>();

    for (const ip of allIps) {
      const cidrDisplay = `${ip.address}/${ip.prefixLength}`;
      const list = ipsByDevice.get(ip.deviceId) ?? [];
      list.push(cidrDisplay);
      ipsByDevice.set(ip.deviceId, list);

      if (ip.networkId) {
        networkIdsByDevice.add(`${ip.deviceId}::${ip.networkId}`);
      }

      const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
      const iface = ip.interfaceId ? ifaceMap.get(ip.interfaceId) : undefined;
      const sameAddrItems = ipsByInstAddr.get(`${ip.installationId}::${ip.address}`) ?? [ip];
      const dupCount = sameAddrItems.length;
      const duplicatePeers = sameAddrItems
        .filter((other) => other.id !== ip.id)
        .map((other) => ({
          deviceId: other.deviceId,
          deviceName: deviceMap.get(other.deviceId)?.name ?? 'Equipo desconocido',
        }));

      const issues = evaluateIpCoherence({
        address: ip.address,
        prefixLength: ip.prefixLength,
        gateway: ip.gateway,
        associatedNetworkCidr: assocNet?.cidr,
        associatedNetworkVlan: assocNet?.vlanId,
        ipVlanId: ip.vlanId,
      });

      const messages = issues.map((i) => i.message);
      if (dupCount > 1) {
        const namesStr = duplicatePeers.map((p) => `«${p.deviceName}»`).join(', ');
        messages.unshift(`IP duplicada con: ${namesStr}.`);
      }

      const colorHex = assocNet
        ? resolveNetworkColor(assocNet.cidr, colorRules, assocNet.colorOverride)
        : resolveNetworkColor(ip.address, colorRules);

      const badgeList = badgesByDevice.get(ip.deviceId) ?? [];
      badgeList.push({
        id: ip.id,
        address: ip.address,
        cidrDisplay,
        category: ip.category,
        vrfScope: ip.vrfScope,
        vlanId: ip.vlanId ?? assocNet?.vlanId,
        interfaceName: iface?.name,
        colorHex,
        hasWarningOrError: messages.length > 0,
        issueTooltip: messages.length > 0 ? messages.join(' ') : undefined,
        duplicatePeers,
      });
      badgesByDevice.set(ip.deviceId, badgeList);
    }

    const ifacesCountByDevice = new Map<string, number>();
    const ifaceTextByDevice = new Map<string, string[]>();
    for (const iface of allInterfaces) {
      ifacesCountByDevice.set(
        iface.deviceId,
        (ifacesCountByDevice.get(iface.deviceId) ?? 0) + 1
      );
      const tList = ifaceTextByDevice.get(iface.deviceId) ?? [];
      tList.push(`${iface.name} ${iface.protocolLabel ?? ''}`);
      ifaceTextByDevice.set(iface.deviceId, tList);
    }

    const instFilter = filters.installationId ?? 'all';
    const instTypeFilter = filters.installationType ?? 'all';
    const roleFilter = filters.role ?? 'all';
    const groupFilter = filters.groupId ?? 'all';
    const vendorFilter = filters.vendor ?? 'all';
    const netFilter = filters.networkId ?? 'all';
    const visibility = filters.visibility ?? 'visible_only';
    const q = normalizeForSearch(filters.query);

    const matched: DeviceListItem[] = [];

    for (const dev of allDevices) {
      if (instFilter !== 'all' && dev.installationId !== instFilter) continue;
      if (instTypeFilter !== 'all' && installationTypeMap.get(dev.installationId) !== instTypeFilter) continue;
      if (visibility === 'visible_only' && dev.isHidden) continue;
      if (visibility === 'hidden_only' && !dev.isHidden) continue;
      if (roleFilter !== 'all' && dev.role !== roleFilter) continue;

      if (groupFilter === 'unassigned') {
        if (dev.groupId) continue;
      } else if (groupFilter !== 'all') {
        if (dev.groupId !== groupFilter) continue;
      }

      if (vendorFilter !== 'all' && sanitizeText(dev.vendor) !== vendorFilter) {
        continue;
      }

      if (
        netFilter !== 'all' &&
        !networkIdsByDevice.has(`${dev.id}::${netFilter}`)
      ) {
        continue;
      }

      const installationName =
        installationMap.get(dev.installationId) ?? 'Instalación desconocida';
      const groupName = dev.groupId ? groupMap.get(dev.groupId) : undefined;
      const parentDeviceName = dev.parentDeviceId
        ? deviceMap.get(dev.parentDeviceId)?.name
        : undefined;
      const natFirewallName = dev.natFirewallDeviceId
        ? deviceMap.get(dev.natFirewallDeviceId)?.name
        : undefined;
      const clusterParentName = dev.clusterParentId
        ? deviceMap.get(dev.clusterParentId)?.name
        : undefined;
      const ipSummaries = ipsByDevice.get(dev.id) ?? [];
      const ipBadges = sortByCorporateTechnicalIpv4Priority(
        badgesByDevice.get(dev.id) ?? [],
        (b) => b.address
      );

      if (q) {
        const customText = Object.entries(dev.customFields)
          .map(([k, v]) => `${k} ${v}`)
          .join(' ');
        const vlanTokens = ipBadges
          .map((b) => (b.vlanId ? `vlan${b.vlanId} vlan ${b.vlanId}` : ''))
          .join(' ');
        const ifaceTokens = (ifaceTextByDevice.get(dev.id) ?? []).join(' ');

        const searchable = normalizeForSearch(
          [
            dev.name,
            ((DEVICE_ROLE_LABELS as Record<string, string>)[dev.role] ?? dev.role),
            dev.vendor,
            dev.model ?? '',
            dev.serialNumber ?? '',
            groupName ?? '',
            parentDeviceName ?? '',
            installationName,
            dev.notes,
            customText,
            ipSummaries.join(' '),
            vlanTokens,
            ifaceTokens,
            dev.id,
          ].join(' ')
        );
        if (!searchable.includes(q)) {
          continue;
        }
      }

      const normNameKey = `${dev.installationId}::${normalizeForSearch(dev.name)}`;

      matched.push({
        device: dev,
        installationName,
        groupName,
        parentDeviceName,
        clusterParentName,
        clusteredMembersCount: clusterCountMap.get(dev.id) ?? 0,
        natFirewallName,
        childDevicesCount: childrenCountMap.get(dev.id) ?? 0,
        ipSummaries,
        ipBadges,
        interfacesCount: ifacesCountByDevice.get(dev.id) ?? 0,
        duplicateNameCount: nameFrequencyByInst.get(normNameKey) ?? 1,
      });
    }

    return matched.sort((a, b) => {
      const instCmp = a.installationName.localeCompare(b.installationName, 'es');
      if (instCmp !== 0) return instCmp;
      const grpCmp = (a.groupName ?? '').localeCompare(b.groupName ?? '', 'es');
      if (grpCmp !== 0) return grpCmp;
      const nameCmp = a.device.name.localeCompare(b.device.name, 'es');
      if (nameCmp !== 0) return nameCmp;
      return a.device.id.localeCompare(b.device.id);
    });
  }

  private async assertValidRelations(
    installationId: string,
    deviceId: string | null,
    groupId: string | undefined,
    parentDeviceId: string | undefined
  ): Promise<void> {
    if (groupId) {
      const grp = await this.database.groups.get(groupId);
      if (!grp) {
        throw new Error('La ubicación o grupo seleccionado no existe.');
      }
      if (grp.installationId !== installationId) {
        throw new Error('El grupo seleccionado pertenece a otra instalación.');
      }
    }

    if (parentDeviceId) {
      if (deviceId && parentDeviceId === deviceId) {
        throw new Error('Un dispositivo no puede ser equipo anfitrión de sí mismo.');
      }
      const parent = await this.database.devices.get(parentDeviceId);
      if (!parent) {
        throw new Error('El dispositivo anfitrión seleccionado no existe.');
      }
      if (parent.installationId !== installationId) {
        throw new Error('El dispositivo anfitrión debe pertenecer a la misma instalación.');
      }

      if (deviceId) {
        const visited = new Set<string>([deviceId]);
        let cursor: Device | undefined = parent;
        while (cursor) {
          if (visited.has(cursor.id)) {
            throw new Error(
              'Relación inválida: se detectó un ciclo en la jerarquía de dispositivos anfitrión.'
            );
          }
          visited.add(cursor.id);
          cursor = cursor.parentDeviceId
            ? await this.database.devices.get(cursor.parentDeviceId)
            : undefined;
        }
      }
    }
  }

  /**
   * Crea un dispositivo con UUID interno único permitiendo nombres repetidos.
   */
  async create(rawInput: CreateDeviceInput): Promise<Device> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    const validated = createDeviceInputSchema.parse(rawInput);

    let created!: Device;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const installation = await this.database.installations.get(validated.installationId);
        if (!installation) {
          throw new Error('La instalación seleccionada no existe.');
        }

        await this.assertValidRelations(
          validated.installationId,
          null,
          validated.groupId,
          validated.parentDeviceId
        );

        await markPendingReviewIfValidated(
          this.database,
          validated.installationId,
          `Alta de dispositivo «${validated.name}»`
        );

        const now = nowIso();
        created = {
          id: generateId(),
          installationId: validated.installationId,
          groupId: validated.groupId,
          parentDeviceId: validated.parentDeviceId,
          clusterParentId: validated.clusterParentId,
          natFirewallDeviceId: validated.natFirewallDeviceId,
          name: validated.name,
          role: validated.role,
          vendor: validated.vendor,
          model: validated.model,
          serialNumber: validated.serialNumber,
          iconOverride: validated.iconOverride,
          realisticIconOverride: validated.realisticIconOverride,
          textColorOverride: validated.textColorOverride,
          isHidden: validated.isHidden,
          isVirtual: validated.isVirtual,
          incomingPorts: validated.incomingPorts,
          outgoingPorts: validated.outgoingPorts,
          externalAccess: validated.externalAccess,
          customFields: validated.customFields,
          notes: validated.notes,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.devices.add(created);
        // Si algún modo del esquema de la instalación está bloqueado por validación, colocar el nuevo dispositivo abajo sin uniones en ese modo
        const instDiagrams = await this.database.diagrams
          .where('installationId')
          .equals(created.installationId)
          .toArray();
        for (const diag of instDiagrams) {
          const lockedModes = diag.lockedModes ?? {};
          const modes: Array<'with_cabinets' | 'without_cabinets' | 'simple'> = [
            'with_cabinets',
            'without_cabinets',
            'simple',
          ];
          let diagChanged = false;
          const nextUnconf = { ...(diag.unconfiguredInLockedModes ?? {}) };
          const nextL1 = { ...(diag.nodeLayouts ?? {}) };
          const nextL2 = { ...(diag.nodeLayoutsNoCabinets ?? {}) };
          const nextL3 = { ...(diag.nodeLayoutsSimple ?? {}) };

          for (const m of modes) {
            if (lockedModes[m]) {
              const mapRef =
                m === 'simple' ? nextL3 : m === 'without_cabinets' ? nextL2 : nextL1;
              let maxY = 580;
              let countAtBottom = 0;
              for (const entry of Object.values(mapRef)) {
                if (entry.y + (entry.height ?? 140) > maxY) {
                  maxY = entry.y + (entry.height ?? 140);
                }
              }
              const listIds = [...(nextUnconf[m] ?? [])];
              countAtBottom = listIds.length;
              if (!listIds.includes(created.id)) {
                listIds.push(created.id);
              }
              nextUnconf[m] = listIds;
              mapRef[created.id] = {
                entityId: created.id,
                entityKind: 'device',
                x: 220 + (countAtBottom % 5) * 280,
                y: maxY + 95,
                hidden: false,
              };
              diagChanged = true;
            }
          }

          if (diagChanged) {
            await this.database.diagrams.put({
              ...diag,
              nodeLayouts: nextL1,
              nodeLayoutsNoCabinets: nextL2,
              nodeLayoutsSimple: nextL3,
              unconfiguredInLockedModes: nextUnconf,
              updatedAt: now,
            });
          }
        }


        if (created.natFirewallDeviceId && created.natFirewallDeviceId !== created.id) {
          const fw = await this.database.devices.get(created.natFirewallDeviceId);
          if (fw && fw.installationId === created.installationId) {
            await this.database.connections.add({
              id: generateId(),
              installationId: created.installationId,
              sourceDeviceId: fw.id,
              targetDeviceId: created.id,
              mediumType: 'logical',
              protocolLabel: 'NAT',
              validationState: 'confirmed',
              isNatLink: true,
              notes: `Enlace NAT hacia Firewall «${fw.name}».`,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: created.installationId,
          operation: 'create',
          entityType: 'device',
          entityId: created.id,
          summary: `Alta de dispositivo «${created.name}» (${((DEVICE_ROLE_LABELS as Record<string, string>)[created.role] ?? created.role)}, ID ${created.id.slice(0, 8)}).`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateDevicePatch): Promise<Device> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    let updated!: Device;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.devices.get(id);
        if (!existing) {
          throw new Error('No se encontró el dispositivo solicitado.');
        }

        const nextName =
          patch.name !== undefined ? sanitizeText(patch.name) : existing.name;
        if (nextName.length < 1) {
          throw new Error('El nombre del dispositivo es obligatorio.');
        }
        if (nextName.length > 140) {
          throw new Error('El nombre del dispositivo no puede superar 140 caracteres.');
        }

        const nextGroupId =
          'groupId' in patch
            ? sanitizeText(patch.groupId) || undefined
            : existing.groupId;

        const nextParentDeviceId =
          'parentDeviceId' in patch
            ? sanitizeText(patch.parentDeviceId) || undefined
            : existing.parentDeviceId;

        await this.assertValidRelations(
          existing.installationId,
          id,
          nextGroupId,
          nextParentDeviceId
        );

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de dispositivo «${existing.name}»`
        );

        const now = nowIso();
        updated = {
          ...existing,
          name: nextName,
          role: patch.role ?? existing.role,
          vendor:
            patch.vendor !== undefined
              ? sanitizeText(patch.vendor)
              : existing.vendor,
          model:
            'model' in patch
              ? sanitizeText(patch.model) || undefined
              : existing.model,
          serialNumber:
            'serialNumber' in patch
              ? sanitizeText(patch.serialNumber) || undefined
              : existing.serialNumber,
          groupId: nextGroupId,
          parentDeviceId: nextParentDeviceId,
          natFirewallDeviceId:
            'natFirewallDeviceId' in patch
              ? sanitizeText(patch.natFirewallDeviceId) || undefined
              : existing.natFirewallDeviceId,
          clusterParentId:
            'clusterParentId' in patch
              ? sanitizeText(patch.clusterParentId) || undefined
              : existing.clusterParentId,
          iconOverride:
            'iconOverride' in patch
              ? patch.iconOverride?.trim() || undefined
              : existing.iconOverride,
          realisticIconOverride:
            'realisticIconOverride' in patch
              ? patch.realisticIconOverride?.trim() || undefined
              : existing.realisticIconOverride,
          textColorOverride:
            'textColorOverride' in patch
              ? sanitizeText(patch.textColorOverride) || undefined
              : existing.textColorOverride,
          isHidden: patch.isHidden ?? existing.isHidden,
          isVirtual: patch.isVirtual ?? existing.isVirtual,
          incomingPorts:
            'incomingPorts' in patch
              ? sanitizeText(patch.incomingPorts) || undefined
              : existing.incomingPorts,
          outgoingPorts:
            'outgoingPorts' in patch
              ? sanitizeText(patch.outgoingPorts) || undefined
              : existing.outgoingPorts,
          externalAccess:
            'externalAccess' in patch
              ? patch.externalAccess
              : existing.externalAccess,
          customFields:
            patch.customFields !== undefined
              ? sanitizeCustomFields(patch.customFields)
              : existing.customFields,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.devices.put(updated);

        if (
          updated.natFirewallDeviceId &&
          updated.natFirewallDeviceId !== updated.id &&
          updated.natFirewallDeviceId !== existing.natFirewallDeviceId
        ) {
          const existingConns = await this.database.connections
            .where('installationId')
            .equals(updated.installationId)
            .toArray();
          const alreadyLinked = existingConns.some(
            (c) =>
              (c.sourceDeviceId === updated.natFirewallDeviceId &&
                c.targetDeviceId === updated.id) ||
              (c.sourceDeviceId === updated.id &&
                c.targetDeviceId === updated.natFirewallDeviceId)
          );
          if (!alreadyLinked) {
            await this.database.connections.add({
              id: generateId(),
              installationId: updated.installationId,
              sourceDeviceId: updated.natFirewallDeviceId,
              targetDeviceId: updated.id,
              mediumType: 'logical',
              protocolLabel: 'NAT',
              validationState: 'confirmed',
              isNatLink: true,
              notes: 'Enlace NAT configurado desde ficha del dispositivo.',
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'device',
          entityId: updated.id,
          summary: `Edición de dispositivo «${updated.name}» (ID ${updated.id.slice(0, 8)}).`,
        });
      }
    );

    return updated;
  }

  /**
   * Oculta o vuelve a mostrar un dispositivo sin eliminar ninguno de sus datos o relaciones.
   */
  async setHidden(id: string, isHidden: boolean): Promise<Device> {
    return this.update(id, { isHidden });
  }

  /**
   * Duplica la ficha base de un dispositivo generando un nuevo UUID independiente (ideal para series repetitivas como inversores, reservas o switches).
   */
  async duplicate(id: string): Promise<Device> {
    const existing = await this.database.devices.get(id);
    if (!existing) {
      throw new Error('No se encontró el dispositivo a duplicar.');
    }

    return this.create({
      installationId: existing.installationId,
      groupId: existing.groupId,
      parentDeviceId: existing.parentDeviceId,
      name: existing.name,
      role: existing.role,
      vendor: existing.vendor,
      model: existing.model,
      serialNumber: undefined, // El número de serie físico se deja limpio en la copia
      isHidden: existing.isHidden,
      isVirtual: existing.isVirtual,
      incomingPorts: existing.incomingPorts,
      outgoingPorts: existing.outgoingPorts,
      externalAccess: existing.externalAccess,
      customFields: { ...existing.customFields },
      notes: existing.notes,
    });
  }

  /**
   * Elimina de forma transaccional un dispositivo junto con sus interfaces, IPs y enlaces directos,
   * desvinculando sin borrar cualquier dispositivo hijo (`parentDeviceId`).
   */
  async deleteCascade(
    id: string,
    options?: { deleteClusterMembers?: boolean }
  ): Promise<void> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    const deleteMembers = Boolean(options?.deleteClusterMembers);

    await this.database.transaction(
      'rw',
      [
        ...getSnapshotTransactionTables(this.database),
        this.database.diagnosticSessions,
      ],
      async () => {
        const existing = await this.database.devices.get(id);
        if (!existing) return;

        const allInstDevs = await this.database.devices
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        const clusterMembers = allInstDevs.filter(
          (d) => d.clusterParentId === id
        );

        const targetIdsToDelete =
          deleteMembers && clusterMembers.length > 0
            ? [id, ...clusterMembers.map((m) => m.id)]
            : [id];
        const targetIdSet = new Set(targetIdsToDelete);

        const [allIfaces, allIps, allConns, childrenSnap] = await Promise.all([
          this.database.interfaces
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.ipAddresses
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.connections
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.devices.where('parentDeviceId').equals(id).toArray(),
        ]);

        const affectedIfaces = allIfaces.filter((i) =>
          targetIdSet.has(i.deviceId)
        );
        const affectedIps = allIps.filter((ip) => targetIdSet.has(ip.deviceId));
        const affectedConns = allConns.filter(
          (c) =>
            targetIdSet.has(c.sourceDeviceId) ||
            targetIdSet.has(c.targetDeviceId)
        );

        deletionUndoManager.push({
          label:
            deleteMembers && clusterMembers.length > 0
              ? `Conjunto «${existing.name}» y sus ${clusterMembers.length} dispositivos`
              : clusterMembers.length > 0
                ? `Agrupación «${existing.name}» (conservando sus ${clusterMembers.length} equipos)`
                : `Dispositivo «${existing.name}» (${affectedIps.length} IPs, ${affectedIfaces.length} puertos)`,
          payload: {
            devices: [existing, ...clusterMembers, ...childrenSnap],
            interfaces: affectedIfaces,
            ipAddresses: affectedIps,
            connections: affectedConns,
          },
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de dispositivo «${existing.name}»`
        );

        const now = nowIso();

        // Si NO se borran los miembros combinados, liberarlos como dispositivos sueltos
        if (!deleteMembers && clusterMembers.length > 0) {
          for (const member of clusterMembers) {
            await this.database.devices.put({
              ...member,
              clusterParentId: undefined,
              updatedAt: now,
            });
          }
        }

        // Desvincular dispositivos hijos alojados (parentDeviceId) sin borrarlos si no están en targetIdSet
        for (const child of childrenSnap) {
          if (!targetIdSet.has(child.id)) {
            await this.database.devices.put({
              ...child,
              parentDeviceId: undefined,
              updatedAt: now,
            });
          }
        }

        // Borrar interfaces, IPs y conexiones de todos los dispositivos en targetIdSet
        if (affectedIfaces.length > 0) {
          await this.database.interfaces.bulkDelete(
            affectedIfaces.map((i) => i.id)
          );
        }
        if (affectedIps.length > 0) {
          await this.database.ipAddresses.bulkDelete(
            affectedIps.map((ip) => ip.id)
          );
        }
        if (affectedConns.length > 0) {
          await this.database.connections.bulkDelete(
            affectedConns.map((c) => c.id)
          );
        }

        // Limpiar posiciones en ambos modos de esquemas
        const diagrams = await this.database.diagrams
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        for (const diag of diagrams) {
          const nextLayouts = { ...diag.nodeLayouts };
          const nextNoCab = { ...(diag.nodeLayoutsNoCabinets ?? {}) };
          let touched = false;
          for (const delId of targetIdsToDelete) {
            if (nextLayouts[delId]) {
              delete nextLayouts[delId];
              touched = true;
            }
            if (nextNoCab[delId]) {
              delete nextNoCab[delId];
              touched = true;
            }
          }
          if (touched) {
            await this.database.diagrams.put({
              ...diag,
              nodeLayouts: nextLayouts,
              nodeLayoutsNoCabinets: nextNoCab,
              updatedAt: now,
            });
          }
        }

        // Desvincular sesiones de diagnóstico
        for (const delId of targetIdsToDelete) {
          const sessions = await this.database.diagnosticSessions
            .where('deviceId')
            .equals(delId)
            .toArray();
          for (const sess of sessions) {
            await this.database.diagnosticSessions.put({
              ...sess,
              deviceId: undefined,
              updatedAt: now,
            });
          }
        }

        await this.database.devices.bulkDelete(targetIdsToDelete);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'device',
          entityId: id,
          summary:
            targetIdsToDelete.length > 1
              ? `Eliminado conjunto «${existing.name}» junto con ${clusterMembers.length} equipos combinados.`
              : `Eliminación de «${existing.name}».`,
        });
      }
    );
  }

  /**
   * Eliminación múltiple en bloque de varios dispositivos seleccionados desde Inventario,
   * generando un único registro atómico en la cola de Deshacer.
   */
  async deleteManyCascade(ids: string[]): Promise<number> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return 0;

    let deletedCount = 0;

    await this.database.transaction(
      'rw',
      [
        ...getSnapshotTransactionTables(this.database),
        this.database.diagnosticSessions,
      ],
      async () => {
        const targetDevices = (
          await Promise.all(uniqueIds.map((id) => this.database.devices.get(id)))
        ).filter((d): d is Device => Boolean(d));

        if (targetDevices.length === 0) return;

        const targetIdSet = new Set(targetDevices.map((d) => d.id));
        const instIds = Array.from(
          new Set(targetDevices.map((d) => d.installationId))
        );

        const [allDevs, allIfaces, allIps, allConns] = await Promise.all([
          this.database.devices.where('installationId').anyOf(instIds).toArray(),
          this.database.interfaces.where('installationId').anyOf(instIds).toArray(),
          this.database.ipAddresses.where('installationId').anyOf(instIds).toArray(),
          this.database.connections.where('installationId').anyOf(instIds).toArray(),
        ]);

        const affectedDependents = allDevs.filter(
          (d) =>
            !targetIdSet.has(d.id) &&
            ((d.parentDeviceId && targetIdSet.has(d.parentDeviceId)) ||
              (d.clusterParentId && targetIdSet.has(d.clusterParentId)))
        );

        const affectedIfaces = allIfaces.filter((i) =>
          targetIdSet.has(i.deviceId)
        );
        const affectedIps = allIps.filter((ip) => targetIdSet.has(ip.deviceId));
        const affectedConns = allConns.filter(
          (c) =>
            targetIdSet.has(c.sourceDeviceId) ||
            targetIdSet.has(c.targetDeviceId)
        );

        deletionUndoManager.push({
          label: `Borrado múltiple de ${targetDevices.length} dispositivos (${targetDevices[0].name}…)`,
          payload: {
            devices: [...targetDevices, ...affectedDependents],
            interfaces: affectedIfaces,
            ipAddresses: affectedIps,
            connections: affectedConns,
          },
        });

        for (const instId of instIds) {
          await markPendingReviewIfValidated(
            this.database,
            instId,
            `Borrado múltiple de dispositivos`
          );
        }

        const now = nowIso();
        for (const dep of affectedDependents) {
          await this.database.devices.put({
            ...dep,
            parentDeviceId:
              dep.parentDeviceId && targetIdSet.has(dep.parentDeviceId)
                ? undefined
                : dep.parentDeviceId,
            clusterParentId:
              dep.clusterParentId && targetIdSet.has(dep.clusterParentId)
                ? undefined
                : dep.clusterParentId,
            updatedAt: now,
          });
        }

        if (affectedIfaces.length > 0) {
          await this.database.interfaces.bulkDelete(
            affectedIfaces.map((i) => i.id)
          );
        }
        if (affectedIps.length > 0) {
          await this.database.ipAddresses.bulkDelete(
            affectedIps.map((ip) => ip.id)
          );
        }
        if (affectedConns.length > 0) {
          await this.database.connections.bulkDelete(
            affectedConns.map((c) => c.id)
          );
        }

        const diagrams = await this.database.diagrams
          .where('installationId')
          .anyOf(instIds)
          .toArray();
        for (const diag of diagrams) {
          const nextLayouts = { ...diag.nodeLayouts };
          const nextNoCab = { ...(diag.nodeLayoutsNoCabinets ?? {}) };
          let touched = false;
          for (const delId of targetIdSet) {
            if (nextLayouts[delId]) {
              delete nextLayouts[delId];
              touched = true;
            }
            if (nextNoCab[delId]) {
              delete nextNoCab[delId];
              touched = true;
            }
          }
          if (touched) {
            await this.database.diagrams.put({
              ...diag,
              nodeLayouts: nextLayouts,
              nodeLayoutsNoCabinets: nextNoCab,
              updatedAt: now,
            });
          }
        }

        await this.database.devices.bulkDelete(Array.from(targetIdSet));
        deletedCount = targetDevices.length;

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: instIds[0],
          operation: 'delete',
          entityType: 'device',
          entityId: instIds[0],
          summary: `Eliminados en bloque ${deletedCount} dispositivos seleccionados.`,
        });
      }
    );

    return deletedCount;
  }

    /**
   * Crea de una sola vez `count` copias de un dispositivo (`1` a `200`).
   * Si el nombre termina en número (ej. «Tracker 1»), incrementa correlativamente («Tracker 2», «Tracker 3»…);
   * si no termina en número y `count > 1`, añade sufijo «1..N» opcional.
   */
  async duplicateMany(
    id: string,
    count: number,
    autoNumber = true
  ): Promise<Device[]> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    const safeCount = Math.max(1, Math.min(200, Math.floor(count)));
    const existing = await this.database.devices.get(id);
    if (!existing) {
      throw new Error('No se encontró el dispositivo base para duplicar.');
    }

    const trailingNumMatch = /^(.*?)[\s_-]*(\d+)$/.exec(existing.name.trim());
    const basePrefix = trailingNumMatch
      ? trailingNumMatch[1].trim()
      : existing.name.trim();
    const startNumber = trailingNumMatch ? Number(trailingNumMatch[2]) + 1 : 2;

    const createdList: Device[] = [];
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Duplicación múltiple (×${safeCount}) de «${existing.name}»`
        );

        const now = nowIso();
        for (let i = 0; i < safeCount; i += 1) {
          const seqName =
            autoNumber && safeCount > 1
              ? `${basePrefix} ${startNumber + i}`
              : existing.name;

          const clone: Device = {
            ...existing,
            id: generateId(),
            name: seqName,
            serialNumber: undefined,
            customFields: { ...existing.customFields },
            createdAt: now,
            updatedAt: now,
          };
          await this.database.devices.add(clone);
          createdList.push(clone);
        }

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'create',
          entityType: 'device',
          entityId: existing.id,
          summary: `Creadas ${createdList.length} copia(s) a partir de «${existing.name}».`,
        });
      }
    );

    return createdList;
  }

  /**
   * Combina múltiples dispositivos individuales (ej. Tracker 1, Tracker 2… Tracker 20)
   * dentro de un único cuadro agrupado contraído (ej. «Trackers») que se representa en el esquema
   * como un solo bloque con una única línea hacia su Switch/Router, conservando todos los equipos
   * individuales accesibles en una ventana emergente.
   */
  async combineDevicesIntoCluster(params: {
    installationId: string;
    deviceIds: string[];
    clusterName: string;
    groupId?: string;
    connectToPeerDeviceId?: string;
  }): Promise<Device> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    const cleanName = sanitizeText(params.clusterName);
    if (!cleanName) {
      throw new Error('Indica un nombre para el conjunto agrupado (ej. Trackers).');
    }
    if (params.deviceIds.length < 2) {
      throw new Error('Selecciona al menos 2 dispositivos para combinarlos.');
    }

    let clusterDevice!: Device;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const members: Device[] = [];
        for (const dId of params.deviceIds) {
          const d = await this.database.devices.get(dId);
          if (d && d.installationId === params.installationId && d.role !== 'device_cluster') {
            members.push(d);
          }
        }
        if (members.length < 2) {
          throw new Error('Selecciona al menos 2 dispositivos válidos de la misma instalación.');
        }

        await markPendingReviewIfValidated(
          this.database,
          params.installationId,
          `Combinación de ${members.length} equipos en «${cleanName}»`
        );

        const now = nowIso();
        const inferredGroupId = params.groupId ?? members[0].groupId;

        clusterDevice = {
          id: generateId(),
          installationId: params.installationId,
          groupId: inferredGroupId,
          name: cleanName,
          role: 'device_cluster',
          vendor: members[0].vendor,
          isHidden: false,
          isVirtual: false,
          customFields: {
            'Rol agrupado': (DEVICE_ROLE_LABELS as Record<string, string>)[members[0].role] ?? members[0].role,
          },
          notes: `Agrupación contraída de ${members.length} dispositivos (${members[0].name}…).`,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.devices.add(clusterDevice);

        // Asignar clusterParentId a todos los miembros
        const memberIdSet = new Set(members.map((m) => m.id));
        for (const member of members) {
          await this.database.devices.put({
            ...member,
            clusterParentId: clusterDevice.id,
            updatedAt: now,
          });
        }

        // Detectar a qué Switch/equipo estaban unidos los miembros (o usar connectToPeerDeviceId)
        // para asegurar que exista UNA ÚNICA línea limpia entre el cuadro contraído y dicho Switch!
        const allConns = await this.database.connections
          .where('installationId')
          .equals(params.installationId)
          .toArray();

        let targetHubId = params.connectToPeerDeviceId;
        if (!targetHubId) {
          const peerFreq = new Map<string, number>();
          for (const c of allConns) {
            if (memberIdSet.has(c.sourceDeviceId) && !memberIdSet.has(c.targetDeviceId)) {
              peerFreq.set(c.targetDeviceId, (peerFreq.get(c.targetDeviceId) ?? 0) + 1);
            } else if (memberIdSet.has(c.targetDeviceId) && !memberIdSet.has(c.sourceDeviceId)) {
              peerFreq.set(c.sourceDeviceId, (peerFreq.get(c.sourceDeviceId) ?? 0) + 1);
            }
          }
          let bestCount = 0;
          for (const [peerId, cnt] of peerFreq.entries()) {
            if (cnt > bestCount) {
              bestCount = cnt;
              targetHubId = peerId;
            }
          }
        }

        if (targetHubId) {
          await this.database.connections.add({
            id: generateId(),
            installationId: params.installationId,
            sourceDeviceId: targetHubId,
            targetDeviceId: clusterDevice.id,
            mediumType: 'ethernet',
            validationState: 'confirmed',
                        notes: `Enlace troncal único hacia el conjunto contraído «${cleanName}».`,
            createdAt: now,
            updatedAt: now,
          });
        }

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: params.installationId,
          operation: 'create',
          entityType: 'device',
          entityId: clusterDevice.id,
          summary: `Combinados ${members.length} dispositivos dentro del cuadro contraído «${cleanName}».`,
        });
      }
    );

    return clusterDevice;
  }

  /**
   * Descombina un cuadro agrupado devolviendo sus dispositivos miembros a equipos independientes.
   */
  async uncombineCluster(clusterDeviceId: string): Promise<number> {
    this.database.assertWritable();
    if (this.database === db) await appActionUndoService.captureBeforeAction('Cambio en dispositivos');
    let releasedCount = 0;

    await this.database.transaction(
      'rw',
      [
        ...getSnapshotTransactionTables(this.database),
        this.database.diagnosticSessions,
      ],
      async () => {
        const cluster = await this.database.devices.get(clusterDeviceId);
        if (!cluster) return;

        const allInstDevs = await this.database.devices
          .where('installationId')
          .equals(cluster.installationId)
          .toArray();
        const members = allInstDevs.filter(
          (d) => d.clusterParentId === clusterDeviceId
        );

        const now = nowIso();
        for (const m of members) {
          await this.database.devices.put({
            ...m,
            clusterParentId: undefined,
            updatedAt: now,
          });
          releasedCount += 1;
        }

        await this.database.connections
          .where('sourceDeviceId')
          .equals(clusterDeviceId)
          .delete();
        await this.database.connections
          .where('targetDeviceId')
          .equals(clusterDeviceId)
          .delete();
        await this.database.devices.delete(clusterDeviceId);
      }
    );

    return releasedCount;
  }
  /**
   * Al eliminar un tipo de dispositivo personalizado desde Administración,
   * reasigna a «other» cualquier dispositivo que lo tuviese para mantener 100 % sincronizado el inventario.
   */
  async reassignCustomRoleToOther(deletedRoleKey: string): Promise<number> {
    this.database.assertWritable();
    const affected = await this.database.devices
      .where('role')
      .equals(deletedRoleKey)
      .toArray();
    if (affected.length === 0) return 0;
    const now = nowIso();
    await this.database.devices.bulkPut(
      affected.map((d) => ({
        ...d,
        role: 'other',
        updatedAt: now,
      }))
    );
    return affected.length;
  }
}

export const deviceRepository = new DeviceRepository(db);
