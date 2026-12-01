import { z } from 'zod';
import type {
  AppSettings,
  MigrationHistoryEntry,
  SubnetColorRule,
  ThemeMode,
} from '../../domain/models/entities';
import { DEFAULT_SUBNET_COLOR_RULES } from '../../domain/models/defaults';
import {
  subnetColorRuleSchema,
  updatePreferencesSchema,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import { db, initializeDatabase, type PSPnetDatabase } from '../db';

export class SettingsRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async getSettings(): Promise<AppSettings> {
    const existing = await this.database.appSettings.get('global');
    if (existing) {
      return existing;
    }
    const result = await initializeDatabase(this.database);
    return result.settings;
  }

  async setTheme(theme: ThemeMode): Promise<AppSettings> {
    return this.updatePreferences({ theme });
  }

  async updatePreferences(input: {
    theme?: ThemeMode;
    hoverDelayMs?: number;
  }): Promise<AppSettings> {
    this.database.assertWritable();
    const parsed = updatePreferencesSchema.parse(input);

    let updated!: AppSettings;
    await this.database.transaction(
      'rw',
      [this.database.appSettings, this.database.changeLogs],
      async () => {
        const current = await this.getSettings();
        const now = nowIso();
        updated = {
          ...current,
          ...(parsed.theme !== undefined ? { theme: parsed.theme } : {}),
          ...(parsed.hoverDelayMs !== undefined ? { hoverDelayMs: parsed.hoverDelayMs } : {}),
          updatedAt: now,
        };
        await this.database.appSettings.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          operation: 'update',
          entityType: 'settings',
          entityId: 'global',
          summary:
            parsed.theme !== undefined
              ? `Actualización de preferencias: tema visual cambiado a «${parsed.theme === 'dark' ? 'Oscuro' : 'Claro'}».`
              : `Actualización de preferencias globales (retardo hover: ${updated.hoverDelayMs} ms).`,
        });
      }
    );

    if (typeof window !== 'undefined' && parsed.theme) {
      try {
        window.localStorage.setItem('pspnet-theme-cache', parsed.theme);
      } catch {
        // Ignorado si localStorage no está disponible
      }
    }

    return updated;
  }

  async updateSubnetColorRules(rules: SubnetColorRule[]): Promise<AppSettings> {
    this.database.assertWritable();
    const validatedRules = z.array(subnetColorRuleSchema).parse(rules);

    let updated!: AppSettings;
    await this.database.transaction(
      'rw',
      [this.database.appSettings, this.database.changeLogs],
      async () => {
        const current = await this.getSettings();
        const now = nowIso();
        updated = {
          ...current,
          subnetColorRules: validatedRules,
          updatedAt: now,
        };
        await this.database.appSettings.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          operation: 'update',
          entityType: 'settings',
          entityId: 'global',
          summary: `Actualización de reglas globales de color por subred CIDR (${validatedRules.length} reglas).`,
        });
      }
    );

    return updated;
  }

  async resetSubnetColorRules(): Promise<AppSettings> {
    return this.updateSubnetColorRules(
      DEFAULT_SUBNET_COLOR_RULES.map((r) => ({ ...r }))
    );
  }

  async markPersistentStorage(granted: boolean): Promise<AppSettings> {
    this.database.assertWritable();
    const current = await this.getSettings();
    const updated: AppSettings = {
      ...current,
      persistentStorageGranted: granted,
      updatedAt: nowIso(),
    };
    await this.database.appSettings.put(updated);
    return updated;
  }

  async getMigrationHistory(): Promise<MigrationHistoryEntry[]> {
    return this.database.migrationHistory.orderBy('version').toArray();
  }
}

export const settingsRepository = new SettingsRepository(db);
