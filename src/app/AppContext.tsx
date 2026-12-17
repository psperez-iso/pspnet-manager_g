import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AppSettings, CabinetBorderStyle, EdgeLineDashStyle, CustomDeviceTypeDefinition, CustomRealisticIconDefinition, RoleIconMapping, TechLogoIndividualVariant, TechLogoRenderVariant, ThemeMode } from '../domain/models/entities';
import type {
  DashboardWidgetId,
  InstallationColumnKey,
  InstallationType,
  InventoryColumnKey,
} from '../domain/models/catalogs';
import { db, initializeDatabase } from '../storage/db';
import { settingsRepository } from '../storage/repositories/settingsRepository';

interface AppContextValue {
  ready: boolean;
  initError: string | null;
  readOnly: boolean;
  readOnlyReason: string | null;
  settings: AppSettings | null;
  setTheme: (theme: ThemeMode) => Promise<void>;
  updateHoverDelay: (hoverDelayMs: number) => Promise<void>;
  updateVisualPreferences: (patch: {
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
  }) => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function applyThemeClass(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    window.localStorage.setItem('pspnet-theme-cache', theme);
  } catch {
    // Ignorado si localStorage está restringido
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [readOnlyReason, setReadOnlyReason] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const result = await initializeDatabase(db);
        if (cancelled) return;
        applyThemeClass(result.settings.theme);
        setSettings(result.settings);
        setReadOnly(result.readOnly);
        setReadOnlyReason(result.readOnlyReason);
        setReady(true);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : 'No se pudo abrir IndexedDB en este navegador.';
        setInitError(message);
        setReady(true);
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  const refreshSettings = useCallback(async () => {
    const latest = await settingsRepository.getSettings();
    applyThemeClass(latest.theme);
    setSettings(latest);
  }, []);

  const setTheme = useCallback(async (theme: ThemeMode) => {
    const updated = await settingsRepository.setTheme(theme);
    applyThemeClass(updated.theme);
    setSettings(updated);
  }, []);

  const updateHoverDelay = useCallback(async (hoverDelayMs: number) => {
    const updated = await settingsRepository.updatePreferences({ hoverDelayMs });
    setSettings(updated);
  }, []);

  const updateVisualPreferences = useCallback(
    async (patch: {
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
    }) => {
      const updated = await settingsRepository.updatePreferences(patch);
      setSettings(updated);
    },
    []
  );

  return (
    <AppContext.Provider
      value={{
        ready,
        initError,
        readOnly,
        readOnlyReason,
        settings,
        setTheme,
        updateHoverDelay,
        updateVisualPreferences,
        refreshSettings,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext debe usarse dentro de AppProvider.');
  }
  return ctx;
}
