import {
  DEVICE_ROLE_LABELS,
  type DeviceRole,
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
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import { markPendingReviewIfValidated } from './versioningHelper';

import {
  evaluateIpCoherence,
  resolveNetworkColor,
} from '../../domain/ipv4/ipv4Engine';
import type { IpCategory } from '../../domain/models/catalogs';

export interface DeviceSearchFilters {
  installationId?: string | 'all';
  query?: string;
  role?: DeviceRole | 'all';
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
    | 'natFirewallDeviceId'
    | 'iconOverride'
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
    const [
      installations,
      groups,
      allDevices,
      allIps,
      allInterfaces,
      allNetworks,
      settings,
    ] = await Promise.all([
      this.database.installations.toArray(),
      this.database.groups.toArray(),
      this.database.devices.toArray(),
      this.database.ipAddresses.toArray(),
      this.database.interfaces.toArray(),
      this.database.networks.toArray(),
      this.database.appSettings.get('global'),
    ]);

    const installationMap = new Map(installations.map((i) => [i.id, i.name]));
    const groupMap = new Map(groups.map((g) => [g.id, g.name]));
    const deviceMap = new Map(allDevices.map((d) => [d.id, d]));
    const ifaceMap = new Map(allInterfaces.map((i) => [i.id, i]));
    const netMap = new Map(allNetworks.map((n) => [n.id, n]));
    const colorRules = settings?.subnetColorRules ?? [];

    const childrenCountMap = new Map<string, number>();
    const nameFrequencyByInst = new Map<string, number>();

    for (const dev of allDevices) {
      if (dev.parentDeviceId) {
        childrenCountMap.set(
          dev.parentDeviceId,
          (childrenCountMap.get(dev.parentDeviceId) ?? 0) + 1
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
    const roleFilter = filters.role ?? 'all';
    const groupFilter = filters.groupId ?? 'all';
    const vendorFilter = filters.vendor ?? 'all';
    const netFilter = filters.networkId ?? 'all';
    const visibility = filters.visibility ?? 'visible_only';
    const q = normalizeForSearch(filters.query);

    const matched: DeviceListItem[] = [];

    for (const dev of allDevices) {
      if (instFilter !== 'all' && dev.installationId !== instFilter) continue;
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
      const ipSummaries = ipsByDevice.get(dev.id) ?? [];
      const ipBadges = badgesByDevice.get(dev.id) ?? [];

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
            DEVICE_ROLE_LABELS[dev.role],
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
    const validated = createDeviceInputSchema.parse(rawInput);

    let created!: Device;
    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.changeLogs,
      ],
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
          natFirewallDeviceId: validated.natFirewallDeviceId,
          name: validated.name,
          role: validated.role,
          vendor: validated.vendor,
          model: validated.model,
          serialNumber: validated.serialNumber,
          iconOverride: validated.iconOverride,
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
          summary: `Alta de dispositivo «${created.name}» (${DEVICE_ROLE_LABELS[created.role]}, ID ${created.id.slice(0, 8)}).`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateDevicePatch): Promise<Device> {
    this.database.assertWritable();
    let updated!: Device;

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.changeLogs,
      ],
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
          iconOverride:
            'iconOverride' in patch
              ? patch.iconOverride?.trim() || undefined
              : existing.iconOverride,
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
  async deleteCascade(id: string): Promise<void> {
    this.database.assertWritable();

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.diagnosticSessions,
        this.database.changeLogs,
      ],
      async () => {
        const existing = await this.database.devices.get(id);
        if (!existing) return;

        const [devIfaces, devIps, srcConns, tgtConns, childrenSnap] = await Promise.all([
          this.database.interfaces.where('deviceId').equals(id).toArray(),
          this.database.ipAddresses.where('deviceId').equals(id).toArray(),
          this.database.connections.where('sourceDeviceId').equals(id).toArray(),
          this.database.connections.where('targetDeviceId').equals(id).toArray(),
          this.database.devices.where('parentDeviceId').equals(id).toArray(),
        ]);
        const uniqConns = Array.from(
          new Map([...srcConns, ...tgtConns].map((c) => [c.id, c])).values()
        );
        deletionUndoManager.push({
          label: `Dispositivo «${existing.name}» (${devIps.length} IPs, ${devIfaces.length} puertos)`,
          payload: {
            devices: [existing, ...childrenSnap],
            interfaces: devIfaces,
            ipAddresses: devIps,
            connections: uniqConns,
          },
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de dispositivo «${existing.name}»`
        );

        const now = nowIso();

        // Desvincular dispositivos hijos sin borrarlos
        const children = await this.database.devices
          .where('parentDeviceId')
          .equals(id)
          .toArray();
        for (const child of children) {
          await this.database.devices.put({
            ...child,
            parentDeviceId: undefined,
            updatedAt: now,
          });
        }

        // Borrar interfaces e IPs del dispositivo
        await this.database.interfaces.where('deviceId').equals(id).delete();
        await this.database.ipAddresses.where('deviceId').equals(id).delete();

        // Borrar conexiones donde participe como origen o destino
        await this.database.connections.where('sourceDeviceId').equals(id).delete();
        await this.database.connections.where('targetDeviceId').equals(id).delete();

        // Limpiar posición en esquemas de la instalación
        const diagrams = await this.database.diagrams
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        for (const diag of diagrams) {
          if (diag.nodeLayouts[id]) {
            const nextLayouts = { ...diag.nodeLayouts };
            delete nextLayouts[id];
            await this.database.diagrams.put({
              ...diag,
              nodeLayouts: nextLayouts,
              updatedAt: now,
            });
          }
        }

        // Desvincular sesiones de diagnóstico históricas sin borrarlas
        const sessions = await this.database.diagnosticSessions
          .where('deviceId')
          .equals(id)
          .toArray();
        for (const sess of sessions) {
          await this.database.diagnosticSessions.put({
            ...sess,
            deviceId: undefined,
            updatedAt: now,
          });
        }

        await this.database.devices.delete(id);

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'device',
          entityId: id,
          summary: `Eliminación de dispositivo «${existing.name}» (ID ${id.slice(0, 8)}).`,
        });
      }
    );
  }
}

export const deviceRepository = new DeviceRepository(db);
