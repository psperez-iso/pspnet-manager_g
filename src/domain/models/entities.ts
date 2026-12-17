import type {
  BuiltinIconKey,
  ConnectionMediumType,
  ConnectionValidationState,
  DashboardWidgetId,
  DeviceRole,
  GroupType,
  InstallationColumnKey,
  InstallationType,
  InterfaceKind,
  InventoryColumnKey,
  IpCategory,
  ValidationStatus,
} from './catalogs';

export interface AvifaunaInstallationConfig {
  enabled: boolean;
  allTurbinesAuto?: boolean;
  allTurbinesManual?: boolean;
  autoTurbinesList: string;
  manualTurbinesList: string;
  autoTechnologist?: string;
}

export interface ChiropteraInstallationConfig {
  enabled: boolean;
  allTurbinesAuto?: boolean;
  autoTurbinesList: string;
  technologist?: string;
}

export interface PvInstallationConfig {
  ctCount?: number;
  invertersCount?: number;
  stringBoxesCount?: number;
  trackersCount?: number;
  solarPanelsCount?: number;
}

export interface Installation {
  id: string;
  name: string;
  code?: string;
  type: InstallationType;
  location: string;
  status: ValidationStatus;
  nominalPowerMw?: number;
  releasedPowerMw?: number;
  turbineCount?: number;
  turbineTechnologists?: string[];
  /** Asignación de qué aerogeneradores pertenecen a cada tecnólogo cuando hay varios en el mismo parque */
  turbineTechAssignments?: Record<string, string>;
  isHeaderSubstation?: boolean;
  evacuationSubstationId?: string;
  evacuationSubstationName?: string;
  pvConfig?: PvInstallationConfig;
  avifaunaConfig?: AvifaunaInstallationConfig;
  chiropteraConfig?: ChiropteraInstallationConfig;
  activeValidatedVersionId?: string;
  /** Avisos o errores del checklist de validación marcados individualmente como comprobados/normales por el usuario */
  acknowledgedValidationItems?: Record<
    string,
    { acknowledgedAt: string; note?: string }
  >;
  customFields: Record<string, string>;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface WindTurbine {
  id: string;
  installationId: string;
  turbineNumber: string;
  technologist: string;
  model: string;
  plcType: string;
  swVersion: string;
  alarmsVersion: string;
  avifaunaMode?: 'none' | 'auto' | 'manual';
  hasChiroptera?: boolean;
  /** Tecnólogo independiente para el sistema de Avifauna Automática */
  avifaunaTechnologist?: string;
  /** Tecnólogo independiente para el sistema de Quirópteros */
  chiropteraTechnologist?: string;
  faunaTechnologist?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Group {
  id: string;
  installationId: string;
  parentId?: string;
  name: string;
  type: GroupType;
  collapsed: boolean;
  hidden: boolean;
  sortOrder: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Device {
  id: string;
  installationId: string;
  groupId?: string;
  parentDeviceId?: string;
  /** ID del cuadro agrupado contraído al que pertenece (ej. Tracker 1..20 combinados dentro de «Trackers»). */
  clusterParentId?: string;
  natFirewallDeviceId?: string;
  name: string;
  role: DeviceRole | string;
  vendor: string;
  model?: string;
  serialNumber?: string;
  iconOverride?: string;
  /** Icono realista 3D individual para este dispositivo (aplicable exclusivamente en Esquema Simple) */
  realisticIconOverride?: string;
  /** Mapa opcional roleKey -> realisticIconSpec para grupos auto-combinados en Esquema Simple (sólo afecta a esta instalación) */
  textColorOverride?: string;
  isHidden: boolean;
  isVirtual: boolean;
  incomingPorts?: string;
  outgoingPorts?: string;
  externalAccess?: boolean;
  customFields: Record<string, string>;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkInterface {
  id: string;
  deviceId: string;
  installationId: string;
  name: string;
  kind: InterfaceKind;
  portNumber?: number;
  portLabel?: string;
  vlanMode?: 'access' | 'trunk' | 'hybrid';
  nativeVlanId?: number;
  allowedVlans?: number[];
  protocolLabel?: string;
  validationState?: ConnectionValidationState;
  hidden: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Network {
  id: string;
  installationId: string;
  name: string;
  subsystem?: string;
  cidr: string;
  networkInt: number;
  broadcastInt: number;
  prefixLength: number;
  defaultGateway?: string;
  rangeStart?: string;
  rangeEnd?: string;
  vlanId?: number;
  vlanTag?: string;
  zoneOrVrf?: string;
  colorOverride?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface IpAddress {
  id: string;
  installationId: string;
  deviceId: string;
  interfaceId?: string;
  linkedLocalIpId?: string;
  category: IpCategory;
  vrfScope?: string;
  address: string;
  ipInt: number;
  prefixLength: number;
  gateway?: string;
  networkId?: string;
  vlanId?: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Connection {
  id: string;
  installationId: string;
  sourceDeviceId: string;
  sourceInterfaceId?: string;
  sourcePortLabel?: string;
  sourceIpId?: string;
  /** Si este enlace une dispositivos de dos instalaciones distintas, ID de la instalación donde reside `targetDeviceId` */
  targetInstallationId?: string;
  targetDeviceId: string;
  targetInterfaceId?: string;
  targetPortLabel?: string;
  targetIpId?: string;
  associatedVlanId?: number;
  mediumType: ConnectionMediumType;
  protocolLabel?: string;
  validationState: ConnectionValidationState;
  isNatLink?: boolean;
  /** Marca que se trata de una línea de interconexión entre dos plantas que comparten red/VLAN */
  isInterPlantLink?: boolean;
  label?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface NodeLayoutEntry {
  entityId: string;
  entityKind: 'device' | 'group' | 'bus' | 'cloud' | 'plant_frame';
  x: number;
  y: number;
  width?: number;
  height?: number;
  /** Marca que el usuario ha ajustado manualmente el tamaño para que no se sobreescriba al mover nodos. */
  manualSize?: boolean;
  hidden?: boolean;
}

export interface BusSegmentVisual {
  id: string;
  networkId?: string;
  label: string;
  color: string;
  x: number;
  y: number;
  width: number;
}

export type EdgeLineDashStyle = 'solid' | 'dashed' | 'dotted';
export type CabinetBorderStyle = 'dashed' | 'solid' | 'dotted';
export type TechLogoIndividualVariant =
  | '3d_logo'
  | '3d_plaque'
  | 'official_flat'
  | 'custom_image';
export type TechLogoRenderVariant =
  | '3d_logo'
  | '3d_plaque'
  | 'official_flat'
  | 'custom';

export interface CabinetVisualStyleOverride {
  colorHex?: string;
  borderStyle?: CabinetBorderStyle;
  borderWidth?: number;
  fillOpacityPercent?: number;
}

export interface EdgeVisualStyleOverride {
  strokeColor?: string;
  strokeWidth?: number;
  dashStyle?: EdgeLineDashStyle;
  animated?: boolean;
  /** Posición (0.04..0.96) de la etiqueta central a lo largo del trazado de la línea */
  centerLabelPosRatio?: number;
  /** Posición (0.02..0.98) de la cápsula de puerto origen a lo largo de la línea */
  sourcePillPosRatio?: number;
  /** Posición (0.02..0.98) de la cápsula de puerto destino a lo largo de la línea */
  targetPillPosRatio?: number;
}

export interface EdgeLayoutEntry {
  connectionId: string;
  manualSourceHandle?: string;
  manualTargetHandle?: string;
  waypoints?: Array<{ x: number; y: number }>;
  styleOverride?: EdgeVisualStyleOverride;
}

export type DiagramCabinetViewMode = 'with_cabinets' | 'without_cabinets' | 'simple';

export interface DiagramLayerFlags {
  simpleMode?: boolean;
  showDeviceNames?: boolean;
  showDeviceIps?: boolean;
  showLineLabels?: boolean;
  showVlans: boolean;
  showInterfaces: boolean;
  showSuggestedLinks: boolean;
  showNatIps: boolean;
  showUnconnectedDevices?: boolean;
  showPlantFrames?: boolean;
}

export interface FreeRealisticNodeVisual {
  id: string;
  label: string;
  showLabel: boolean;
  iconSpec: string;
  visibleInModes: Partial<Record<DiagramCabinetViewMode, boolean>>;
  positionsByMode: Partial<
    Record<DiagramCabinetViewMode, { x: number; y: number }>
  >;
}

export interface FreeRealisticLinkVisual {
  id: string;
  sourceId: string;
  targetId: string;
  sourceHandle?: string;
  targetHandle?: string;
  mediumType: ConnectionMediumType;
  label?: string;
  /** Overrides individuales por cada modo de esquema para que editar estilo o posición de etiqueta sólo afecte a ese modo */
  styleByMode?: Partial<Record<DiagramCabinetViewMode, EdgeVisualStyleOverride>>;
}

export interface Diagram {
  id: string;
  installationId: string;
  name: string;
  isPrimary: boolean;
  viewport: { x: number; y: number; zoom: number };
  viewMode?: DiagramCabinetViewMode;
  autoAdjustRouting?: boolean;
  nodeLayouts: Record<string, NodeLayoutEntry>;
  nodeLayoutsNoCabinets?: Record<string, NodeLayoutEntry>;
  nodeLayoutsSimple?: Record<string, NodeLayoutEntry>;
  busSegments: BusSegmentVisual[];
  edgeLayouts: Record<string, EdgeLayoutEntry>;
  edgeLayoutsNoCabinets?: Record<string, EdgeLayoutEntry>;
  edgeLayoutsSimple?: Record<string, EdgeLayoutEntry>;
  auxTableConfig: {
    visible: boolean;
    x: number;
    y: number;
    width?: number;
    height?: number;
    columns: string[];
  };
  layerFlags: DiagramLayerFlags;
  layerFlagsNoCabinets?: DiagramLayerFlags;
  layerFlagsSimple?: DiagramLayerFlags;
  freeRealisticNodes?: FreeRealisticNodeVisual[];
  freeRealisticLinks?: FreeRealisticLinkVisual[];
  /** Iconos realistas 3D personalizados por cada conjunto agrupado (clusterId o autoClusterRoleKey) exclusivos de esta instalación */
  clusterRealisticIcons?: Record<string, string>;
  cabinetStyles?: Record<string, CabinetVisualStyleOverride>;
  isSharedDiagram?: boolean;
  sharedInstallationIds?: string[];
  plantFrameLabels?: Record<string, string>;
  lockedModes?: Partial<Record<DiagramCabinetViewMode, boolean>>;
  unconfiguredInLockedModes?: Partial<Record<DiagramCabinetViewMode, string[]>>;
  createdAt: string;
  updatedAt: string;
}

export interface ValidationVersion {
  id: string;
  installationId: string;
  versionNumber: number;
  status: ValidationStatus;
  createdAt: string;
  summary: string;
  snapshot: Record<string, unknown>;
}

export interface ImportTemplate {
  id: string;
  name: string;
  version: string;
  isBuiltIn: boolean;
  isActive: boolean;
  headerRowHint?: number;
  sheetRules: Record<string, unknown>;
  columnMappings: Record<string, string>;
  learnedAliases: Array<{
    columnHeader: string;
    targetField: string;
    requiresConfirmation: boolean;
  }>;
  updatedAt: string;
}

export interface DiagnosticCheckItem {
  id: string;
  order: number;
  title: string;
  rationale: string;
  status: 'pending' | 'ok' | 'failed' | 'not_applicable';
  notes: string;
}

export interface DiagnosticSession {
  id: string;
  installationId: string;
  deviceId?: string;
  symptom: string;
  sessionStatus?: 'open' | 'resolved';
  resolutionSummary?: string;
  checks: DiagnosticCheckItem[];
  createdAt: string;
  updatedAt: string;
}

export type ChangeEntityType =
  | 'installation'
  | 'group'
  | 'device'
  | 'interface'
  | 'network'
  | 'ipAddress'
  | 'connection'
  | 'diagram'
  | 'validationVersion'
  | 'windTurbine'
  | 'importTemplate'
  | 'diagnosticSession'
  | 'settings'
  | 'system';

export interface ChangeLogEntry {
  id: string;
  timestamp: string;
  installationId?: string;
  operation: 'create' | 'update' | 'delete' | 'system' | 'restore';
  entityType: ChangeEntityType;
  entityId: string;
  summary: string;
}

export interface SubnetColorRule {
  id: string;
  cidr: string;
  label: string;
  colorHex: string;
  enabled: boolean;
}

export type ThemeMode = 'dark' | 'light';

export interface RoleIconMapping {
  [role: string]: BuiltinIconKey | string;
}

export interface CustomRealisticIconDefinition {
  key: string;
  label: string;
  imageDataUrl: string;
}

export interface CustomDeviceTypeDefinition {
  key: string;
  label: string;
  iconSpec: string;
  textColor?: string;
}

export interface AppSettings {
  id: 'global';
  schemaVersion: number;
  appVersion: string;
  theme: ThemeMode;
  hoverDelayMs: number;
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
  subnetColorRules: SubnetColorRule[];
  lastBackupAt?: string;
  persistentStorageGranted?: boolean;
  initializedAt: string;
  updatedAt: string;
}

export interface MigrationHistoryEntry {
  version: number;
  description: string;
  appVersion: string;
  appliedAt: string;
}
