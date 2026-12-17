import { z } from 'zod';
import type {
  AppSettings,
  CabinetBorderStyle,
  CustomDeviceTypeDefinition,
  CustomRealisticIconDefinition,
  EdgeLineDashStyle,
  MigrationHistoryEntry,
  TechLogoIndividualVariant,
  TechLogoRenderVariant,
  RoleIconMapping,
  SubnetColorRule,
  ThemeMode,
} from '../../domain/models/entities';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  DEFAULT_INSTALLATION_COLUMNS,
  DEFAULT_INSTALLATION_TYPE_COLORS,
  DEFAULT_INVENTORY_COLUMNS,
  DEFAULT_REALISTIC_ROLE_ICONS,
  DEFAULT_ROLE_ICON_MAP,
  type DashboardWidgetId,
  type InstallationColumnKey,
  type InstallationType,
  type InventoryColumnKey,
} from '../../domain/models/catalogs';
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
      return {
        ...existing,
        autoSyncCheckEnabled: existing.autoSyncCheckEnabled ?? true,
        autoSyncIntervalMinutes: existing.autoSyncIntervalMinutes ?? 5,
        multiDeviceInactiveDaysThreshold:
          existing.multiDeviceInactiveDaysThreshold ?? 14,
        showTechnicalIds: existing.showTechnicalIds ?? false,
        showInventoryIcons: existing.showInventoryIcons ?? true,
        inventoryColumns:
          existing.inventoryColumns && existing.inventoryColumns.length > 0
            ? existing.inventoryColumns
            : [...DEFAULT_INVENTORY_COLUMNS],
        roleDefaultIcons: {
          ...DEFAULT_ROLE_ICON_MAP,
          ...(existing.roleDefaultIcons ?? {}),
        },
        realisticRoleIcons: (() => {
          const merged: Record<string, string> = {
            ...DEFAULT_REALISTIC_ROLE_ICONS,
            ...(existing.realisticRoleIcons ?? {}),
          };
          if (merged.ups === 'real_ups_tower') merged.ups = 'real_ups_horizontal';
          if (merged.tracker === 'real_plc_controller') merged.tracker = 'real_solar_tracker';
          if (merged.rtu === 'real_plc_controller') merged.rtu = 'real_rtu_pc';
          if (merged.other === 'real_router_box') merged.other = 'real_other_gray';
          if (merged.reserve === 'real_router_box') merged.reserve = 'real_reserve_ip';
          if (merged.technologist === 'real_server_towers') merged.technologist = 'real_technologist_unit';
          if (merged.ppc === 'real_plc_controller') merged.ppc = 'real_ppc_controller';
          if (merged.ucs === 'real_plc_controller') merged.ucs = 'real_ucs_bay';
          return merged;
        })(),
        roleCustomLabels: existing.roleCustomLabels ?? {},
        roleTextColors: existing.roleTextColors ?? {},
        customDeviceTypes: existing.customDeviceTypes ?? [],
        installationTypeColors: {
          ...DEFAULT_INSTALLATION_TYPE_COLORS,
          ...(existing.installationTypeColors ?? {}),
        },
        customWindTechnologists: existing.customWindTechnologists ?? [],
        removedDefaultWindTechnologists:
          existing.removedDefaultWindTechnologists ?? [],
        customFaunaTechnologists: existing.customFaunaTechnologists ?? [],
        removedDefaultFaunaTechnologists:
          existing.removedDefaultFaunaTechnologists ?? [],
        customChiropteraTechnologists:
          existing.customChiropteraTechnologists ??
          existing.customFaunaTechnologists ??
          [],
        removedDefaultChiropteraTechnologists:
          existing.removedDefaultChiropteraTechnologists ?? [],
        techLogoDisplayStyle: existing.techLogoDisplayStyle ?? '3d_logo',
        techLogoPerKeyStyle: existing.techLogoPerKeyStyle ?? {},
        removedDefaultTechLogoKeys: existing.removedDefaultTechLogoKeys ?? [],
        deletedCustomTechLogoIcons: existing.deletedCustomTechLogoIcons ?? [],
        removedDefaultDeviceRoles: existing.removedDefaultDeviceRoles ?? [],
        deletedCustomDeviceTypes: existing.deletedCustomDeviceTypes ?? [],
        removedDefaultRealisticIconKeys:
          existing.removedDefaultRealisticIconKeys ?? [],
        deletedCustomRealisticIcons: existing.deletedCustomRealisticIcons ?? [],
        techLogoCustomLabels: existing.techLogoCustomLabels ?? {},
        techLogoCustomImages: existing.techLogoCustomImages ?? {},
        customTechLogoIcons: existing.customTechLogoIcons ?? [],
        cabinetDefaultColorHex: existing.cabinetDefaultColorHex ?? '#a855f7',
        cabinetDefaultBorderStyle:
          existing.cabinetDefaultBorderStyle ?? 'dashed',
        installationColumns:
          existing.installationColumns && existing.installationColumns.length > 0
            ? existing.installationColumns
            : [...DEFAULT_INSTALLATION_COLUMNS],
        dashboardWidgets:
          existing.dashboardWidgets ?? [...DEFAULT_DASHBOARD_WIDGETS],
        clusterBoxColorHex: existing.clusterBoxColorHex ?? '#f59e0b',
        freeLinkDefaultColorHex: existing.freeLinkDefaultColorHex ?? '#0ea5e9',
        interPlantLinkDefaultColorHex:
          existing.interPlantLinkDefaultColorHex ?? '#ec4899',
        interPlantLinkDefaultDashStyle:
          existing.interPlantLinkDefaultDashStyle ?? 'solid',
        interPlantLinkDefaultLabel:
          existing.interPlantLinkDefaultLabel ?? 'enlace',
        pdfDefaultTheme: existing.pdfDefaultTheme ?? 'light',
      };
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
    autoSyncCheckEnabled?: boolean;
    autoSyncIntervalMinutes?: number;
    multiDeviceInactiveDaysThreshold?: number;
    showTechnicalIds?: boolean;
    showInventoryIcons?: boolean;
    inventoryColumns?: InventoryColumnKey[];
    roleDefaultIcons?: RoleIconMapping;
    realisticRoleIcons?: RoleIconMapping;
    realisticCatalogCustomLabels?: Record<string, string>;
    realisticCatalogCustomImages?: Record<string, string>;
    customRealisticIcons?: CustomRealisticIconDefinition[];
    turbineVisibleFilters?: string[];
    overviewIpColumnsOrder?: string[];
    roleCustomLabels?: Record<string, string>;
    roleTextColors?: Record<string, string>;
    customDeviceTypes?: CustomDeviceTypeDefinition[];
    installationTypeColors?: Partial<Record<InstallationType, string>>;
    customWindTechnologists?: string[];
    removedDefaultWindTechnologists?: string[];
    customFaunaTechnologists?: string[];
    removedDefaultFaunaTechnologists?: string[];
    customChiropteraTechnologists?: string[];
    removedDefaultChiropteraTechnologists?: string[];
    techLogoDisplayStyle?: TechLogoRenderVariant;
    techLogoPerKeyStyle?: Record<string, TechLogoIndividualVariant>;
    removedDefaultTechLogoKeys?: string[];
    deletedCustomTechLogoIcons?: CustomRealisticIconDefinition[];
    removedDefaultDeviceRoles?: string[];
    deletedCustomDeviceTypes?: CustomDeviceTypeDefinition[];
    removedDefaultRealisticIconKeys?: string[];
    deletedCustomRealisticIcons?: CustomRealisticIconDefinition[];
    techLogoCustomLabels?: Record<string, string>;
    techLogoCustomImages?: Record<string, string>;
    customTechLogoIcons?: CustomRealisticIconDefinition[];
    cabinetDefaultColorHex?: string;
    cabinetDefaultBorderStyle?: CabinetBorderStyle;
    installationColumns?: InstallationColumnKey[];
    dashboardWidgets?: DashboardWidgetId[];
    clusterBoxColorHex?: string;
    freeLinkDefaultColorHex?: string;
    interPlantLinkDefaultColorHex?: string;
    interPlantLinkDefaultDashStyle?: EdgeLineDashStyle;
    interPlantLinkDefaultLabel?: string;
    pdfDefaultTheme?: ThemeMode;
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
          ...(parsed.autoSyncCheckEnabled !== undefined
            ? { autoSyncCheckEnabled: parsed.autoSyncCheckEnabled }
            : {}),
          ...(parsed.autoSyncIntervalMinutes !== undefined
            ? { autoSyncIntervalMinutes: parsed.autoSyncIntervalMinutes }
            : {}),
          ...(parsed.multiDeviceInactiveDaysThreshold !== undefined
            ? {
                multiDeviceInactiveDaysThreshold:
                  parsed.multiDeviceInactiveDaysThreshold,
              }
            : {}),
          ...(parsed.showTechnicalIds !== undefined
            ? { showTechnicalIds: parsed.showTechnicalIds }
            : {}),
          ...(parsed.showInventoryIcons !== undefined
            ? { showInventoryIcons: parsed.showInventoryIcons }
            : {}),
          ...(parsed.inventoryColumns !== undefined
            ? { inventoryColumns: parsed.inventoryColumns }
            : {}),
          ...(parsed.roleDefaultIcons !== undefined
            ? {
                roleDefaultIcons: {
                  ...DEFAULT_ROLE_ICON_MAP,
                  ...parsed.roleDefaultIcons,
                },
              }
            : {}),
          ...(parsed.realisticRoleIcons !== undefined
            ? {
                realisticRoleIcons: {
                  ...DEFAULT_REALISTIC_ROLE_ICONS,
                  ...parsed.realisticRoleIcons,
                },
              }
            : {}),
          ...(parsed.realisticCatalogCustomLabels !== undefined
            ? { realisticCatalogCustomLabels: parsed.realisticCatalogCustomLabels }
            : {}),
          ...(parsed.realisticCatalogCustomImages !== undefined
            ? { realisticCatalogCustomImages: parsed.realisticCatalogCustomImages }
            : {}),
          ...(parsed.customRealisticIcons !== undefined
            ? { customRealisticIcons: parsed.customRealisticIcons }
            : {}),
          ...(parsed.turbineVisibleFilters !== undefined
            ? { turbineVisibleFilters: parsed.turbineVisibleFilters }
            : {}),
          ...(parsed.overviewIpColumnsOrder !== undefined
            ? { overviewIpColumnsOrder: parsed.overviewIpColumnsOrder }
            : {}),
          ...(parsed.roleCustomLabels !== undefined
            ? { roleCustomLabels: parsed.roleCustomLabels }
            : {}),
          ...(parsed.roleTextColors !== undefined
            ? { roleTextColors: parsed.roleTextColors }
            : {}),
          ...(parsed.customDeviceTypes !== undefined
            ? { customDeviceTypes: parsed.customDeviceTypes }
            : {}),
          ...(parsed.installationTypeColors !== undefined
            ? {
                installationTypeColors: {
                  ...DEFAULT_INSTALLATION_TYPE_COLORS,
                  ...parsed.installationTypeColors,
                },
              }
            : {}),
          ...(parsed.customWindTechnologists !== undefined
            ? { customWindTechnologists: parsed.customWindTechnologists }
            : {}),
          ...(parsed.removedDefaultWindTechnologists !== undefined
            ? {
                removedDefaultWindTechnologists:
                  parsed.removedDefaultWindTechnologists,
              }
            : {}),
          ...(parsed.customChiropteraTechnologists !== undefined
            ? {
                customChiropteraTechnologists:
                  parsed.customChiropteraTechnologists,
              }
            : {}),
          ...(parsed.removedDefaultChiropteraTechnologists !== undefined
            ? {
                removedDefaultChiropteraTechnologists:
                  parsed.removedDefaultChiropteraTechnologists,
              }
            : {}),
          ...(parsed.techLogoDisplayStyle !== undefined
            ? { techLogoDisplayStyle: parsed.techLogoDisplayStyle }
            : {}),
          ...(parsed.techLogoPerKeyStyle !== undefined
            ? { techLogoPerKeyStyle: parsed.techLogoPerKeyStyle }
            : {}),
          ...(parsed.removedDefaultTechLogoKeys !== undefined
            ? { removedDefaultTechLogoKeys: parsed.removedDefaultTechLogoKeys }
            : {}),
          ...(parsed.deletedCustomTechLogoIcons !== undefined
            ? { deletedCustomTechLogoIcons: parsed.deletedCustomTechLogoIcons }
            : {}),
          ...(parsed.removedDefaultDeviceRoles !== undefined
            ? { removedDefaultDeviceRoles: parsed.removedDefaultDeviceRoles }
            : {}),
          ...(parsed.deletedCustomDeviceTypes !== undefined
            ? { deletedCustomDeviceTypes: parsed.deletedCustomDeviceTypes }
            : {}),
          ...(parsed.removedDefaultRealisticIconKeys !== undefined
            ? {
                removedDefaultRealisticIconKeys:
                  parsed.removedDefaultRealisticIconKeys,
              }
            : {}),
          ...(parsed.deletedCustomRealisticIcons !== undefined
            ? {
                deletedCustomRealisticIcons: parsed.deletedCustomRealisticIcons,
              }
            : {}),
          ...(parsed.techLogoCustomLabels !== undefined
            ? { techLogoCustomLabels: parsed.techLogoCustomLabels }
            : {}),
          ...(parsed.cabinetDefaultColorHex !== undefined
            ? { cabinetDefaultColorHex: parsed.cabinetDefaultColorHex }
            : {}),
          ...(parsed.cabinetDefaultBorderStyle !== undefined
            ? { cabinetDefaultBorderStyle: parsed.cabinetDefaultBorderStyle }
            : {}),
          ...(parsed.techLogoCustomImages !== undefined
            ? { techLogoCustomImages: parsed.techLogoCustomImages }
            : {}),
          ...(parsed.customTechLogoIcons !== undefined
            ? { customTechLogoIcons: parsed.customTechLogoIcons }
            : {}),
          ...(parsed.customFaunaTechnologists !== undefined
            ? { customFaunaTechnologists: parsed.customFaunaTechnologists }
            : {}),
          ...(parsed.removedDefaultFaunaTechnologists !== undefined
            ? {
                removedDefaultFaunaTechnologists:
                  parsed.removedDefaultFaunaTechnologists,
              }
            : {}),
          ...(parsed.installationColumns !== undefined
            ? { installationColumns: parsed.installationColumns }
            : {}),
          ...(parsed.dashboardWidgets !== undefined
            ? { dashboardWidgets: parsed.dashboardWidgets }
            : {}),
          ...(parsed.clusterBoxColorHex !== undefined
            ? { clusterBoxColorHex: parsed.clusterBoxColorHex }
            : {}),
          ...(parsed.freeLinkDefaultColorHex !== undefined
            ? { freeLinkDefaultColorHex: parsed.freeLinkDefaultColorHex }
            : {}),
          ...(parsed.interPlantLinkDefaultColorHex !== undefined
            ? {
                interPlantLinkDefaultColorHex:
                  parsed.interPlantLinkDefaultColorHex,
              }
            : {}),
          ...(parsed.interPlantLinkDefaultDashStyle !== undefined
            ? {
                interPlantLinkDefaultDashStyle:
                  parsed.interPlantLinkDefaultDashStyle,
              }
            : {}),
          ...(parsed.interPlantLinkDefaultLabel !== undefined
            ? { interPlantLinkDefaultLabel: parsed.interPlantLinkDefaultLabel }
            : {}),
          ...(parsed.pdfDefaultTheme !== undefined
            ? { pdfDefaultTheme: parsed.pdfDefaultTheme }
            : {}),
          updatedAt: now,
        };
        await this.database.appSettings.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          operation: 'update',
          entityType: 'settings',
          entityId: 'global',
          summary: 'Actualización de preferencias globales de visualización e iconos.',
        });
      }
    );

    if (typeof window !== 'undefined' && parsed.theme) {
      try {
        window.localStorage.setItem('pspnet-theme-cache', parsed.theme);
      } catch {
        // Ignorado
      }
    }

    return updated;
  }

  async resetRoleDefaultIcons(): Promise<AppSettings> {
    return this.updatePreferences({
      roleDefaultIcons: { ...DEFAULT_ROLE_ICON_MAP },
      roleCustomLabels: {},
      roleTextColors: {},
    });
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
    const current = await this.getSettings();
    const defaultById = new Map(
      DEFAULT_SUBNET_COLOR_RULES.map((r) => [r.id, r])
    );
    const defaultByCidr = new Map(
      DEFAULT_SUBNET_COLOR_RULES.map((r) => [r.cidr, r])
    );

    const existingRules = current.subnetColorRules ?? [];
    const seenDefaultIds = new Set<string>();

    const restoredExisting = existingRules.map((rule) => {
      const def = defaultById.get(rule.id) ?? defaultByCidr.get(rule.cidr);
      if (def) {
        seenDefaultIds.add(def.id);
        return {
          ...rule,
          colorHex: def.colorHex,
        };
      }
      return { ...rule };
    });

    const missingDefaults = DEFAULT_SUBNET_COLOR_RULES.filter(
      (d) =>
        !seenDefaultIds.has(d.id) &&
        !restoredExisting.some((r) => r.cidr === d.cidr)
    ).map((d) => ({ ...d }));

    return this.updateSubnetColorRules([...missingDefaults, ...restoredExisting]);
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
