import { DEFAULT_SUBNET_COLOR_RULES } from '../../domain/models/defaults';
import {
  DEFAULT_INVENTORY_COLUMNS,
  DEFAULT_ROLE_ICON_MAP,
} from '../../domain/models/catalogs';
import type { AppSettings } from '../../domain/models/entities';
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
