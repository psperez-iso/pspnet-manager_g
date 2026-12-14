import { DEFAULT_SUBNET_COLOR_RULES } from '../../domain/models/defaults';
import {
  DEFAULT_INVENTORY_COLUMNS,
  DEFAULT_ROLE_ICON_MAP,
} from '../../domain/models/catalogs';
import type {
  AppSettings,
  Installation,
} from '../../domain/models/entities';
import { appActionUndoService } from '../appActionUndoService';
import { generateId, nowIso } from '../../utils/id';
import { db, type PSPnetDatabase } from '../db';
import { APP_VERSION, CURRENT_SCHEMA_VERSION } from '../version';
import { deletionUndoManager } from './deletionUndoService';
import { markLocalDeviceSyncedInControl } from '../multiDeviceControl';

export interface StoreBreakdownStats {
  installations: number;
  groups: number;
  devices: number;
  windTurbines: number;
  interfaces: number;
  networks: number;
  ipAddresses: number;
  connections: number;
  diagrams: number;
  validationVersions: number;
  changeLogs: number;
  customIconsCount: number;
}

export interface QuickFullSnapshotFile {
  format: 'pspnet-manager-backup';
  formatVersion: 1;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  data: {
    installations: unknown[];
    groups: unknown[];
    devices: unknown[];
    windTurbines?: unknown[];
    interfaces: unknown[];
    networks: unknown[];
    ipAddresses: unknown[];
    connections: unknown[];
    diagrams: unknown[];
    validationVersions: unknown[];
    importTemplates: unknown[];
    diagnosticSessions: unknown[];
    changeLogs: unknown[];
    appSettings: unknown[];
  };
}

export interface InstallationMergePreviewEntry {
  installationId: string;
  name: string;
  code?: string;
  type: Installation['type'];
  mergeState: 'new_in_json' | 'modified_in_json' | 'identical';
  jsonUpdatedAt?: string;
  localUpdatedAt?: string;
  jsonIsNewer: boolean;
  jsonCounts: {
    devices: number;
    groups: number;
    ips: number;
    connections: number;
    turbines: number;
  };
  localCounts: {
    devices: number;
    groups: number;
    ips: number;
    connections: number;
    turbines: number;
  };
  diffSummary: string;
}

export interface InstallationMergePreviewReport {
  exportedAt?: string;
  totalInJson: number;
  localOnlyCount: number;
  changedOrNewCount: number;
  entries: InstallationMergePreviewEntry[];
}

export class StorageMaintenanceRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async getBreakdownStats(): Promise<StoreBreakdownStats> {
    const [
      installations,
      groups,
      devices,
      windTurbines,
      interfaces,
      networks,
      ipAddresses,
      connections,
      diagrams,
      validationVersions,
      changeLogs,
      settings,
    ] = await Promise.all([
      this.database.installations.count(),
      this.database.groups.count(),
      this.database.devices.toArray(),
      this.database.windTurbines.count(),
      this.database.interfaces.count(),
      this.database.networks.count(),
      this.database.ipAddresses.count(),
      this.database.connections.count(),
      this.database.diagrams.count(),
      this.database.validationVersions.count(),
      this.database.changeLogs.count(),
      this.database.appSettings.get('global'),
    ]);

    const devCustomIcons = devices.filter((d) =>
      d.iconOverride?.startsWith('data:image/')
    ).length;
    const roleCustomIcons = Object.values(
      settings?.roleDefaultIcons ?? {}
    ).filter((v) => v.startsWith('data:image/')).length;

    return {
      installations,
      groups,
      devices: devices.length,
      windTurbines,
      interfaces,
      networks,
      ipAddresses,
      connections,
      diagrams,
      validationVersions,
      changeLogs,
      customIconsCount: devCustomIcons + roleCustomIcons,
    };
  }

  async pruneChangeLogs(keepRecent = 50): Promise<number> {
    this.database.assertWritable();
    let deletedCount = 0;

    await this.database.transaction('rw', [this.database.changeLogs], async () => {
      const all = await this.database.changeLogs
        .orderBy('timestamp')
        .reverse()
        .toArray();
      if (all.length <= keepRecent) return;

      const toRemoveIds = all.slice(keepRecent).map((item) => item.id);
      await this.database.changeLogs.bulkDelete(toRemoveIds);
      deletedCount = toRemoveIds.length;
    });

    return deletedCount;
  }

  async pruneInactiveSnapshots(): Promise<number> {
    this.database.assertWritable();
    let deletedCount = 0;

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.validationVersions,
        this.database.changeLogs,
      ],
      async () => {
        const [installations, allVersions] = await Promise.all([
          this.database.installations.toArray(),
          this.database.validationVersions.toArray(),
        ]);

        const activeIds = new Set(
          installations
            .map((i) => i.activeValidatedVersionId)
            .filter((id): id is string => Boolean(id))
        );

        const obsoleteIds = allVersions
          .filter((v) => !activeIds.has(v.id))
          .map((v) => v.id);

        if (obsoleteIds.length > 0) {
          await this.database.validationVersions.bulkDelete(obsoleteIds);
          deletedCount = obsoleteIds.length;
          await this.database.changeLogs.add({
            id: generateId(),
            timestamp: nowIso(),
            operation: 'delete',
            entityType: 'validationVersion',
            entityId: 'prune',
            summary: `Liberación de espacio: eliminadas ${deletedCount} instantáneas históricas no activas.`,
          });
        }
      }
    );

    return deletedCount;
  }

  async exportFullSnapshot(): Promise<QuickFullSnapshotFile> {
    const [
      installations,
      groups,
      devices,
      windTurbines,
      interfaces,
      networks,
      ipAddresses,
      connections,
      diagrams,
      validationVersions,
      importTemplates,
      diagnosticSessions,
      changeLogs,
      appSettings,
    ] = await Promise.all([
      this.database.installations.toArray(),
      this.database.groups.toArray(),
      this.database.devices.toArray(),
      this.database.windTurbines.toArray(),
      this.database.interfaces.toArray(),
      this.database.networks.toArray(),
      this.database.ipAddresses.toArray(),
      this.database.connections.toArray(),
      this.database.diagrams.toArray(),
      this.database.validationVersions.toArray(),
      this.database.importTemplates.toArray(),
      this.database.diagnosticSessions.toArray(),
      this.database.changeLogs.toArray(),
      this.database.appSettings.toArray(),
    ]);

    const now = nowIso();
    const updatedSettingsList = appSettings.map((s) =>
      (s as AppSettings).id === 'global'
        ? { ...(s as AppSettings), lastBackupAt: now, updatedAt: now }
        : s
    );

    if (!this.database.isReadOnly()) {
      const currentGlobal = updatedSettingsList.find(
        (s) => (s as AppSettings).id === 'global'
      ) as AppSettings | undefined;
      if (currentGlobal) {
        await this.database.appSettings.put(currentGlobal);
      }
      if (this.database === db) {
        await markLocalDeviceSyncedInControl();
      }
    }

    return {
      format: 'pspnet-manager-backup',
      formatVersion: 1,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now,
      data: {
        installations,
        groups,
        devices,
        windTurbines,
        interfaces,
        networks,
        ipAddresses,
        connections,
        diagrams,
        validationVersions,
        importTemplates,
        diagnosticSessions,
        changeLogs,
        appSettings: updatedSettingsList,
      },
    };
  }

  async importFullSnapshot(rawJson: string): Promise<void> {
    this.database.assertWritable();
    const parsed = JSON.parse(rawJson) as Partial<QuickFullSnapshotFile>;
    if (
      parsed.format !== 'pspnet-manager-backup' ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      throw new Error(
        'El archivo seleccionado no es una copia válida de PSPnet Manager.'
      );
    }

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.windTurbines,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.importTemplates,
        this.database.diagnosticSessions,
        this.database.changeLogs,
        this.database.appSettings,
      ],
      async () => {
        await Promise.all([
          this.database.installations.clear(),
          this.database.groups.clear(),
          this.database.devices.clear(),
          this.database.windTurbines.clear(),
          this.database.interfaces.clear(),
          this.database.networks.clear(),
          this.database.ipAddresses.clear(),
          this.database.connections.clear(),
          this.database.diagrams.clear(),
          this.database.validationVersions.clear(),
          this.database.importTemplates.clear(),
          this.database.diagnosticSessions.clear(),
          this.database.changeLogs.clear(),
        ]);

        const d = parsed.data!;
        if (Array.isArray(d.installations) && d.installations.length > 0) {
          await this.database.installations.bulkAdd(d.installations as never[]);
        }
        if (Array.isArray(d.groups) && d.groups.length > 0) {
          await this.database.groups.bulkAdd(d.groups as never[]);
        }
        if (Array.isArray(d.devices) && d.devices.length > 0) {
          await this.database.devices.bulkAdd(d.devices as never[]);
        }
        if (Array.isArray(d.windTurbines) && d.windTurbines.length > 0) {
          await this.database.windTurbines.bulkAdd(d.windTurbines as never[]);
        }
        if (Array.isArray(d.interfaces) && d.interfaces.length > 0) {
          await this.database.interfaces.bulkAdd(d.interfaces as never[]);
        }
        if (Array.isArray(d.networks) && d.networks.length > 0) {
          await this.database.networks.bulkAdd(d.networks as never[]);
        }
        if (Array.isArray(d.ipAddresses) && d.ipAddresses.length > 0) {
          await this.database.ipAddresses.bulkAdd(d.ipAddresses as never[]);
        }
        if (Array.isArray(d.connections) && d.connections.length > 0) {
          await this.database.connections.bulkAdd(d.connections as never[]);
        }
        if (Array.isArray(d.diagrams) && d.diagrams.length > 0) {
          await this.database.diagrams.bulkAdd(d.diagrams as never[]);
        }
        if (Array.isArray(d.validationVersions) && d.validationVersions.length > 0) {
          await this.database.validationVersions.bulkAdd(d.validationVersions as never[]);
        }
        if (Array.isArray(d.importTemplates) && d.importTemplates.length > 0) {
          await this.database.importTemplates.bulkAdd(d.importTemplates as never[]);
        }
        if (Array.isArray(d.diagnosticSessions) && d.diagnosticSessions.length > 0) {
          await this.database.diagnosticSessions.bulkAdd(d.diagnosticSessions as never[]);
        }
        if (Array.isArray(d.changeLogs) && d.changeLogs.length > 0) {
          await this.database.changeLogs.bulkAdd(d.changeLogs as never[]);
        }

        const restoreTimestamp = nowIso();
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: restoreTimestamp,
          operation: 'system',
          entityType: 'system',
          entityId: 'global',
          summary: 'Restauración completa de copia JSON aplicada.',
        });

        if (Array.isArray(d.appSettings) && d.appSettings.length > 0) {
          await this.database.appSettings.clear();
          const syncedSettings = (d.appSettings as AppSettings[]).map((s) =>
            s.id === 'global'
              ? {
                  ...s,
                  schemaVersion: CURRENT_SCHEMA_VERSION,
                  appVersion: APP_VERSION,
                  // Marcar lastBackupAt >= restoreTimestamp para que quede inmediatamente en VERDE sincronizado!
                  lastBackupAt: restoreTimestamp,
                  updatedAt: restoreTimestamp,
                }
              : s
          );
          await this.database.appSettings.bulkAdd(syncedSettings as never[]);
        } else {
          const cur = await this.database.appSettings.get('global');
          if (cur) {
            await this.database.appSettings.put({
              ...cur,
              lastBackupAt: restoreTimestamp,
              updatedAt: restoreTimestamp,
            });
          }
        }
      }
    );
  }

  async previewInstallationsMergeFromSnapshot(
    rawJson: string
  ): Promise<InstallationMergePreviewReport> {
    const parsed = JSON.parse(rawJson) as Partial<QuickFullSnapshotFile>;
    if (
      parsed.format !== 'pspnet-manager-backup' ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      throw new Error(
        'El archivo seleccionado no es una copia válida de PSPnet Manager.'
      );
    }

    const d = parsed.data;
    const asRecArr = (v: unknown): Array<Record<string, unknown>> =>
      Array.isArray(v) ? (v as Array<Record<string, unknown>>) : [];

    const jsonInsts = asRecArr(d.installations) as unknown as Installation[];
    const jsonGroups = asRecArr(d.groups);
    const jsonDevices = asRecArr(d.devices);
    const jsonTurbines = asRecArr(d.windTurbines);
    const jsonIfaces = asRecArr(d.interfaces);
    const jsonNetworks = asRecArr(d.networks);
    const jsonIps = asRecArr(d.ipAddresses);
    const jsonConns = asRecArr(d.connections);
    const jsonDiagrams = asRecArr(d.diagrams);

    const [
      localInsts,
      localGroups,
      localDevices,
      localTurbines,
      localIfaces,
      localNetworks,
      localIps,
      localConns,
      localDiagrams,
    ] = await Promise.all([
      this.database.installations.toArray(),
      this.database.groups.toArray(),
      this.database.devices.toArray(),
      this.database.windTurbines.toArray(),
      this.database.interfaces.toArray(),
      this.database.networks.toArray(),
      this.database.ipAddresses.toArray(),
      this.database.connections.toArray(),
      this.database.diagrams.toArray(),
    ]);

    const localInstMap = new Map(localInsts.map((i) => [i.id, i]));
    const jsonInstIds = new Set(jsonInsts.map((i) => i.id));
    const localOnlyCount = localInsts.filter((i) => !jsonInstIds.has(i.id)).length;

    const stripVolatile = (obj: Record<string, unknown>) => {
      const copy = { ...obj };
      delete copy.updatedAt;
      delete copy.createdAt;
      delete copy.viewport;
      return copy;
    };

    const canonicalizeCollectionForInst = (
      arr: Array<Record<string, unknown>>,
      instId: string,
      isInstSelf = false
    ): string => {
      const filtered = arr
        .filter((x) =>
          isInstSelf
            ? String(x.id ?? '') === instId
            : String(x.installationId ?? '') === instId
        )
        .sort((a, b) =>
          String(a.id ?? '').localeCompare(String(b.id ?? ''))
        )
        .map(stripVolatile);
      return JSON.stringify(filtered);
    };

    const countRealDevs = (arr: Array<Record<string, unknown>>, instId: string) =>
      arr.filter(
        (x) =>
          String(x.installationId ?? '') === instId &&
          x.role !== 'device_cluster'
      ).length;
    const countByInst = (arr: Array<Record<string, unknown>>, instId: string) =>
      arr.filter((x) => String(x.installationId ?? '') === instId).length;

    const entries: InstallationMergePreviewEntry[] = jsonInsts.map((jInst) => {
      const instId = jInst.id;
      const lInst = localInstMap.get(instId);

      const jsonCounts = {
        devices: countRealDevs(jsonDevices, instId),
        groups: countByInst(jsonGroups, instId),
        ips: countByInst(jsonIps, instId),
        connections: countByInst(jsonConns, instId),
        turbines: countByInst(jsonTurbines, instId),
      };
      const localCounts = {
        devices: countRealDevs(
          localDevices as unknown as Array<Record<string, unknown>>,
          instId
        ),
        groups: countByInst(
          localGroups as unknown as Array<Record<string, unknown>>,
          instId
        ),
        ips: countByInst(
          localIps as unknown as Array<Record<string, unknown>>,
          instId
        ),
        connections: countByInst(
          localConns as unknown as Array<Record<string, unknown>>,
          instId
        ),
        turbines: countByInst(
          localTurbines as unknown as Array<Record<string, unknown>>,
          instId
        ),
      };

      if (!lInst) {
        return {
          installationId: instId,
          name: jInst.name,
          code: jInst.code,
          type: jInst.type,
          mergeState: 'new_in_json',
          jsonUpdatedAt: jInst.updatedAt,
          jsonIsNewer: true,
          jsonCounts,
          localCounts,
          diffSummary: `Instalación nueva en JSON (${jsonCounts.devices} eq. · ${jsonCounts.ips} IPs${jsonCounts.turbines > 0 ? ` · ${jsonCounts.turbines} aeros` : ''})`,
        };
      }

      const collectionsToCompare: Array<
        [string, Array<Record<string, unknown>>, Array<Record<string, unknown>>, boolean?]
      > = [
        [
          'Ficha',
          jsonInsts as unknown as Array<Record<string, unknown>>,
          localInsts as unknown as Array<Record<string, unknown>>,
          true,
        ],
        [
          'Armarios',
          jsonGroups,
          localGroups as unknown as Array<Record<string, unknown>>,
        ],
        [
          'Equipos',
          jsonDevices,
          localDevices as unknown as Array<Record<string, unknown>>,
        ],
        [
          'Aeros',
          jsonTurbines,
          localTurbines as unknown as Array<Record<string, unknown>>,
        ],
        [
          'Interfaces',
          jsonIfaces,
          localIfaces as unknown as Array<Record<string, unknown>>,
        ],
        [
          'Redes CIDR',
          jsonNetworks,
          localNetworks as unknown as Array<Record<string, unknown>>,
        ],
        [
          'IPs',
          jsonIps,
          localIps as unknown as Array<Record<string, unknown>>,
        ],
        [
          'Enlaces',
          jsonConns,
          localConns as unknown as Array<Record<string, unknown>>,
        ],
        [
          'Esquemas',
          jsonDiagrams,
          localDiagrams as unknown as Array<Record<string, unknown>>,
        ],
      ];

      const changedDomains: string[] = [];
      for (const [domLabel, jArr, lArr, isSelf] of collectionsToCompare) {
        const jSig = canonicalizeCollectionForInst(jArr, instId, Boolean(isSelf));
        const lSig = canonicalizeCollectionForInst(lArr, instId, Boolean(isSelf));
        if (jSig !== lSig) {
          changedDomains.push(domLabel);
        }
      }

      const jsonIsNewer =
        Boolean(jInst.updatedAt) &&
        (!lInst.updatedAt || jInst.updatedAt > lInst.updatedAt);

      if (changedDomains.length === 0) {
        return {
          installationId: instId,
          name: jInst.name,
          code: jInst.code,
          type: jInst.type,
          mergeState: 'identical',
          jsonUpdatedAt: jInst.updatedAt,
          localUpdatedAt: lInst.updatedAt,
          jsonIsNewer: false,
          jsonCounts,
          localCounts,
          diffSummary: 'Idéntica a tu base local (0 diferencias)',
        };
      }

      return {
        installationId: instId,
        name: jInst.name,
        code: jInst.code,
        type: jInst.type,
        mergeState: 'modified_in_json',
        jsonUpdatedAt: jInst.updatedAt,
        localUpdatedAt: lInst.updatedAt,
        jsonIsNewer,
        jsonCounts,
        localCounts,
        diffSummary: `Diferencias en: ${changedDomains.join(', ')} (JSON: ${jsonCounts.devices} eq./${jsonCounts.ips} IPs vs Local: ${localCounts.devices} eq./${localCounts.ips} IPs)`,
      };
    });

    entries.sort((a, b) => {
      const rank = (s: InstallationMergePreviewEntry['mergeState']) =>
        s === 'new_in_json' ? 0 : s === 'modified_in_json' ? 1 : 2;
      return (
        rank(a.mergeState) - rank(b.mergeState) ||
        a.name.localeCompare(b.name, 'es', { numeric: true })
      );
    });

    return {
      exportedAt: parsed.exportedAt,
      totalInJson: jsonInsts.length,
      localOnlyCount,
      changedOrNewCount: entries.filter((e) => e.mergeState !== 'identical')
        .length,
      entries,
    };
  }

  async mergeSelectedInstallationsFromSnapshot(
    rawJson: string,
    selectedInstallationIds: string[]
  ): Promise<{ mergedCount: number; mergedNames: string[] }> {
    this.database.assertWritable();
    const targetSet = new Set(selectedInstallationIds.filter(Boolean));
    if (targetSet.size === 0) {
      return { mergedCount: 0, mergedNames: [] };
    }

    const parsed = JSON.parse(rawJson) as Partial<QuickFullSnapshotFile>;
    if (
      parsed.format !== 'pspnet-manager-backup' ||
      !parsed.data ||
      typeof parsed.data !== 'object'
    ) {
      throw new Error(
        'El archivo seleccionado no es una copia válida de PSPnet Manager.'
      );
    }

    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        `Fusión selectiva de ${targetSet.size} instalación(es) desde JSON`
      );
    }

    const d = parsed.data;
    const asRecArr = (v: unknown): Array<Record<string, unknown>> =>
      Array.isArray(v) ? (v as Array<Record<string, unknown>>) : [];

    const filterBySelectedInst = (
      arr: Array<Record<string, unknown>>,
      isInstSelf = false
    ) =>
      arr.filter((item) =>
        isInstSelf
          ? targetSet.has(String(item.id ?? ''))
          : targetSet.has(String(item.installationId ?? ''))
      );

    const instsToPut = filterBySelectedInst(asRecArr(d.installations), true);
    const groupsToPut = filterBySelectedInst(asRecArr(d.groups));
    const devicesToPut = filterBySelectedInst(asRecArr(d.devices));
    const turbinesToPut = filterBySelectedInst(asRecArr(d.windTurbines));
    const ifacesToPut = filterBySelectedInst(asRecArr(d.interfaces));
    const networksToPut = filterBySelectedInst(asRecArr(d.networks));
    const ipsToPut = filterBySelectedInst(asRecArr(d.ipAddresses));
    const connsToPut = filterBySelectedInst(asRecArr(d.connections));
    const diagramsToPut = filterBySelectedInst(asRecArr(d.diagrams));
    const versionsToPut = filterBySelectedInst(asRecArr(d.validationVersions));
    const diagsSessionsToPut = filterBySelectedInst(
      asRecArr(d.diagnosticSessions)
    );

    const mergedNames = instsToPut.map((i) => String(i.name ?? i.id ?? 'Planta'));

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.windTurbines,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.diagnosticSessions,
        this.database.changeLogs,
        this.database.appSettings,
      ],
      async () => {
        const idsList = Array.from(targetSet);

        await Promise.all([
          this.database.installations.bulkDelete(idsList),
          this.database.groups.where('installationId').anyOf(idsList).delete(),
          this.database.devices.where('installationId').anyOf(idsList).delete(),
          this.database.windTurbines
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.interfaces
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.networks
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.ipAddresses
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.connections
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.diagrams
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.validationVersions
            .where('installationId')
            .anyOf(idsList)
            .delete(),
          this.database.diagnosticSessions
            .where('installationId')
            .anyOf(idsList)
            .delete(),
        ]);

        if (instsToPut.length > 0) {
          await this.database.installations.bulkPut(instsToPut as never[]);
        }
        if (groupsToPut.length > 0) {
          await this.database.groups.bulkPut(groupsToPut as never[]);
        }
        if (devicesToPut.length > 0) {
          await this.database.devices.bulkPut(devicesToPut as never[]);
        }
        if (turbinesToPut.length > 0) {
          await this.database.windTurbines.bulkPut(turbinesToPut as never[]);
        }
        if (ifacesToPut.length > 0) {
          await this.database.interfaces.bulkPut(ifacesToPut as never[]);
        }
        if (networksToPut.length > 0) {
          await this.database.networks.bulkPut(networksToPut as never[]);
        }
        if (ipsToPut.length > 0) {
          await this.database.ipAddresses.bulkPut(ipsToPut as never[]);
        }
        if (connsToPut.length > 0) {
          await this.database.connections.bulkPut(connsToPut as never[]);
        }
        if (diagramsToPut.length > 0) {
          await this.database.diagrams.bulkPut(diagramsToPut as never[]);
        }
        if (versionsToPut.length > 0) {
          await this.database.validationVersions.bulkPut(
            versionsToPut as never[]
          );
        }
        if (diagsSessionsToPut.length > 0) {
          await this.database.diagnosticSessions.bulkPut(
            diagsSessionsToPut as never[]
          );
        }

        const jsonGlobalSettings = (asRecArr(d.appSettings) as unknown as AppSettings[]).find(
          (s) => s.id === 'global'
        );
        const localGlobalSettings =
          await this.database.appSettings.get('global');
        if (jsonGlobalSettings && localGlobalSettings) {
          const mergeByKey = <T extends { key: string }>(
            loc: T[] = [],
            rem: T[] = []
          ): T[] => {
            const map = new Map(loc.map((x) => [x.key, x]));
            for (const item of rem) {
              if (!map.has(item.key)) map.set(item.key, item);
            }
            return Array.from(map.values());
          };
          const mergeStrList = (loc: string[] = [], rem: string[] = []) =>
            Array.from(new Set([...loc, ...rem]));

          await this.database.appSettings.put({
            ...localGlobalSettings,
            customDeviceTypes: mergeByKey(
              localGlobalSettings.customDeviceTypes,
              jsonGlobalSettings.customDeviceTypes
            ),
            customRealisticIcons: mergeByKey(
              localGlobalSettings.customRealisticIcons,
              jsonGlobalSettings.customRealisticIcons
            ),
            customTechLogoIcons: mergeByKey(
              localGlobalSettings.customTechLogoIcons,
              jsonGlobalSettings.customTechLogoIcons
            ),
            customWindTechnologists: mergeStrList(
              localGlobalSettings.customWindTechnologists,
              jsonGlobalSettings.customWindTechnologists
            ),
            customFaunaTechnologists: mergeStrList(
              localGlobalSettings.customFaunaTechnologists,
              jsonGlobalSettings.customFaunaTechnologists
            ),
            customChiropteraTechnologists: mergeStrList(
              localGlobalSettings.customChiropteraTechnologists,
              jsonGlobalSettings.customChiropteraTechnologists
            ),
          });
        }

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          operation: 'update',
          entityType: 'system',
          entityId: 'selective-merge',
          summary: `Fusión selectiva JSON aplicada (${instsToPut.length} planta${instsToPut.length === 1 ? '' : 's'}: ${mergedNames.slice(0, 4).join(', ')}${mergedNames.length > 4 ? '…' : ''}).`,
        });
      }
    );

    return { mergedCount: instsToPut.length, mergedNames };
  }

  async resetAllApplicationData(): Promise<AppSettings> {
    this.database.assertWritable();
    deletionUndoManager.clear();
    if (this.database === db) {
      await markLocalDeviceSyncedInControl();
    }

    let freshSettings!: AppSettings;

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.windTurbines,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.importTemplates,
        this.database.diagnosticSessions,
        this.database.changeLogs,
        this.database.appSettings,
      ],
      async () => {
        await Promise.all([
          this.database.installations.clear(),
          this.database.groups.clear(),
          this.database.devices.clear(),
          this.database.windTurbines.clear(),
          this.database.interfaces.clear(),
          this.database.networks.clear(),
          this.database.ipAddresses.clear(),
          this.database.connections.clear(),
          this.database.diagrams.clear(),
          this.database.validationVersions.clear(),
          this.database.importTemplates.clear(),
          this.database.diagnosticSessions.clear(),
          this.database.changeLogs.clear(),
          this.database.appSettings.clear(),
        ]);

        const now = nowIso();
        freshSettings = {
          id: 'global',
          schemaVersion: CURRENT_SCHEMA_VERSION,
          appVersion: APP_VERSION,
          theme: 'dark',
          hoverDelayMs: 350,
          autoSyncCheckEnabled: true,
          autoSyncIntervalMinutes: 5,
          showTechnicalIds: false,
          showInventoryIcons: true,
          inventoryColumns: [...DEFAULT_INVENTORY_COLUMNS],
          roleDefaultIcons: { ...DEFAULT_ROLE_ICON_MAP },
          customDeviceTypes: [],
          clusterBoxColorHex: '#f59e0b',
          pdfDefaultTheme: 'light',
          subnetColorRules: DEFAULT_SUBNET_COLOR_RULES.map((r) => ({ ...r })),
          initializedAt: now,
          updatedAt: now,
        };

        await this.database.appSettings.put(freshSettings);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          operation: 'system',
          entityType: 'system',
          entityId: 'global',
          summary:
            'Reset total ejecutado: toda la información ha sido eliminada dejando la aplicación limpia desde cero.',
        });
      }
    );

    return freshSettings;
  }
}

export const storageMaintenanceRepository = new StorageMaintenanceRepository(db);
