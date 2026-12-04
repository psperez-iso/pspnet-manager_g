import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  ChangeLogEntry,
  Connection,
  Device,
  Diagram,
  DiagnosticSession,
  Group,
  ImportTemplate,
  Installation,
  IpAddress,
  MigrationHistoryEntry,
  Network,
  NetworkInterface,
  ValidationVersion,
  WindTurbine,
} from '../domain/models/entities';
import { DEFAULT_SUBNET_COLOR_RULES } from '../domain/models/defaults';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  DEFAULT_INSTALLATION_COLUMNS,
  DEFAULT_INSTALLATION_TYPE_COLORS,
  DEFAULT_INVENTORY_COLUMNS,
  DEFAULT_REALISTIC_ROLE_ICONS,
  DEFAULT_ROLE_ICON_MAP,
} from '../domain/models/catalogs';
import { generateId, nowIso } from '../utils/id';
import { registerDexieMigrations, SCHEMA_MIGRATIONS } from './migrations';
import { APP_VERSION, CURRENT_SCHEMA_VERSION, DEFAULT_DB_NAME } from './version';

export class ReadOnlyDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReadOnlyDatabaseError';
  }
}

export class PSPnetDatabase extends Dexie {
  installations!: Table<Installation, string>;
  groups!: Table<Group, string>;
  devices!: Table<Device, string>;
  interfaces!: Table<NetworkInterface, string>;
  networks!: Table<Network, string>;
  ipAddresses!: Table<IpAddress, string>;
  connections!: Table<Connection, string>;
  diagrams!: Table<Diagram, string>;
  windTurbines!: Table<WindTurbine, string>;
  validationVersions!: Table<ValidationVersion, string>;
  importTemplates!: Table<ImportTemplate, string>;
  diagnosticSessions!: Table<DiagnosticSession, string>;
  changeLogs!: Table<ChangeLogEntry, string>;
  appSettings!: Table<AppSettings, 'global'>;
  migrationHistory!: Table<MigrationHistoryEntry, number>;

  private readOnlyLocked = false;
  private readOnlyReason: string | null = null;

  constructor(databaseName: string = DEFAULT_DB_NAME) {
    super(databaseName);
    registerDexieMigrations(this);
  }

  public isReadOnly(): boolean {
    return this.readOnlyLocked;
  }

  public getReadOnlyReason(): string | null {
    return this.readOnlyReason;
  }

  public setReadOnlyLock(locked: boolean, reason: string | null = null): void {
    this.readOnlyLocked = locked;
    this.readOnlyReason = locked ? reason : null;
  }

  public assertWritable(): void {
    if (this.readOnlyLocked) {
      throw new ReadOnlyDatabaseError(
        this.readOnlyReason ??
          'La base de datos local se encuentra en modo de solo lectura por protección de versión.'
      );
    }
  }
}

export interface DatabaseBootstrapResult {
  schemaVersion: number;
  readOnly: boolean;
  readOnlyReason: string | null;
  settings: AppSettings;
}

/**
 * Inicializa de forma idempotente y segura la base de datos local IndexedDB.
 * - Si detecta datos creados con una versión de esquema superior al código actual,
 *   activa bloqueo de solo lectura sin alterar ningún registro.
 * - En el primer arranque crea la configuración global por defecto y registra la migración v1.
 */
export async function initializeDatabase(
  database: PSPnetDatabase
): Promise<DatabaseBootstrapResult> {
  await database.open();

  const existingSettings = await database.appSettings.get('global');
  if (existingSettings && existingSettings.schemaVersion > CURRENT_SCHEMA_VERSION) {
    const reason =
      `Los datos almacenados tienen versión de esquema v${existingSettings.schemaVersion}, ` +
      `superior a la soportada por esta versión de la aplicación (v${CURRENT_SCHEMA_VERSION}). ` +
      `Se ha activado el modo lectura para evitar pérdida de datos.`;
    database.setReadOnlyLock(true, reason);
    return {
      schemaVersion: existingSettings.schemaVersion,
      readOnly: true,
      readOnlyReason: reason,
      settings: existingSettings,
    };
  }

  database.setReadOnlyLock(false, null);

  let resolvedSettings!: AppSettings;

  await database.transaction(
    'rw',
    [database.appSettings, database.migrationHistory, database.changeLogs],
    async () => {
      const now = nowIso();
      const current = await database.appSettings.get('global');

      if (!current) {
        resolvedSettings = {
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
          realisticRoleIcons: { ...DEFAULT_REALISTIC_ROLE_ICONS },
          customDeviceTypes: [],
          installationTypeColors: { ...DEFAULT_INSTALLATION_TYPE_COLORS },
          customWindTechnologists: [],
          customFaunaTechnologists: [],
          removedDefaultFaunaTechnologists: [],
          installationColumns: [...DEFAULT_INSTALLATION_COLUMNS],
          dashboardWidgets: [...DEFAULT_DASHBOARD_WIDGETS],
          clusterBoxColorHex: '#f59e0b',
          pdfDefaultTheme: 'light',
          subnetColorRules: DEFAULT_SUBNET_COLOR_RULES.map((rule) => ({ ...rule })),
          initializedAt: now,
          updatedAt: now,
        };
        await database.appSettings.put(resolvedSettings);
        await database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          operation: 'system',
          entityType: 'system',
          entityId: 'global',
          summary: `Inicialización de base de datos local PSPnet Manager (esquema v${CURRENT_SCHEMA_VERSION}).`,
        });
      } else if (
        current.schemaVersion < CURRENT_SCHEMA_VERSION ||
        current.appVersion !== APP_VERSION
      ) {
        resolvedSettings = {
          ...current,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          appVersion: APP_VERSION,
          updatedAt: now,
        };
        await database.appSettings.put(resolvedSettings);
      } else {
        resolvedSettings = current;
      }

      for (const migration of SCHEMA_MIGRATIONS) {
        if (migration.version <= CURRENT_SCHEMA_VERSION) {
          const recorded = await database.migrationHistory.get(migration.version);
          if (!recorded) {
            await database.migrationHistory.put({
              version: migration.version,
              description: migration.description,
              appVersion: APP_VERSION,
              appliedAt: now,
            });
          }
        }
      }
    }
  );

  return {
    schemaVersion: resolvedSettings.schemaVersion,
    readOnly: false,
    readOnlyReason: null,
    settings: resolvedSettings,
  };
}

export const db = new PSPnetDatabase(DEFAULT_DB_NAME);
