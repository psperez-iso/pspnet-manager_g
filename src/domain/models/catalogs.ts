export const INSTALLATION_TYPES = [
  'wind',
  'pv',
  'thermosolar',
  'substation',
  'control_center',
  'bess',
  'hydro',
  'other',
] as const;

export type InstallationType = (typeof INSTALLATION_TYPES)[number];

export const INSTALLATION_TYPE_LABELS: Record<InstallationType, string> = {
  wind: 'Parque eólico',
  pv: 'Planta fotovoltaica',
  thermosolar: 'Termosolar',
  substation: 'Subestación',
  control_center: 'Centro de control',
  bess: 'Almacenamiento BESS',
  hydro: 'Hidroeléctrica',
  other: 'Otra instalación',
};

export const VALIDATION_STATUSES = [
  'in_preparation',
  'pending_review',
  'in_review',
  'pending_validation',
  'validated',
  'obsolete',
] as const;

export type ValidationStatus = (typeof VALIDATION_STATUSES)[number];

export const VALIDATION_STATUS_LABELS: Record<ValidationStatus, string> = {
  in_preparation: 'En preparación',
  pending_review: 'Pendiente de revisión',
  in_review: 'En revisión',
  pending_validation: 'Pendiente de validación',
  validated: 'Validado',
  obsolete: 'Obsoleto',
};

export const GROUP_TYPES = [
  'cabinet',
  'substation',
  'power_station',
  'ct',
  'tracker_pb',
  'building',
  'cloud',
  'other',
] as const;

export type GroupType = (typeof GROUP_TYPES)[number];

export const GROUP_TYPE_LABELS: Record<GroupType, string> = {
  cabinet: 'Armario / Bastidor',
  substation: 'Subestación (SET)',
  power_station: 'Power Station (ITS)',
  ct: 'Centro de transformación (CT)',
  tracker_pb: 'Cuadro de trackers / String (PB)',
  building: 'Edificio / Sala de control',
  cloud: 'Nube / Red externa',
  other: 'Otra ubicación o grupo',
};

export const DEVICE_ROLES = [
  'router',
  'switch',
  'firewall',
  'server',
  'vm',
  'hypervisor',
  'bmc_irmc',
  'scada',
  'hmi',
  'plc_rtu_ucs',
  'ppc',
  'technologist',
  'inverter',
  'meter',
  'nport_gateway',
  'ups',
  'weather_station',
  'vsat_modem',
  'pc',
  'reserve',
  'other',
] as const;

export type DeviceRole = (typeof DEVICE_ROLES)[number];

export const DEVICE_ROLE_LABELS: Record<DeviceRole, string> = {
  router: 'Router',
  switch: 'Switch',
  firewall: 'Firewall',
  server: 'Servidor físico',
  vm: 'Máquina virtual',
  hypervisor: 'Hipervisor',
  bmc_irmc: 'Gestión remota (iRMC/iLO)',
  scada: 'Servidor SCADA',
  hmi: 'HMI',
  plc_rtu_ucs: 'UCS / RTU / PLC',
  ppc: 'Power Plant Controller (PPC)',
  technologist: 'Tecnólogo',
  inverter: 'Inversor',
  meter: 'Contador / Analizador',
  nport_gateway: 'Conversor / Pasarela (NPort · ETH↔COM/Fibra)',
  ups: 'SAI / UPS',
  weather_station: 'Estación meteorológica',
  vsat_modem: 'Router / Módem VSAT',
  pc: 'Estación de trabajo / PC',
  reserve: 'Reserva de direccionamiento',
  other: 'Otro dispositivo',
};

export const BUILTIN_ICON_KEYS = [
  'router',
  'radio',
  'shield',
  'network',
  'server',
  'layers',
  'monitor',
  'cpu',
  'wrench',
  'zap',
  'gauge',
  'activity',
  'cloud_sun',
  'hard_drive',
] as const;

export type BuiltinIconKey = (typeof BUILTIN_ICON_KEYS)[number];

export const BUILTIN_ICON_LABELS: Record<BuiltinIconKey, string> = {
  router: 'Router WAN',
  radio: 'Antena / VSAT',
  shield: 'Escudo Firewall',
  network: 'Conmutador Switch',
  server: 'Bastidor Servidor / VM',
  layers: 'Plataforma / Hipervisor',
  monitor: 'Pantalla SCADA / HMI / PC',
  cpu: 'Controlador PLC / UCS / iRMC',
  wrench: 'Equipo Tecnólogo',
  zap: 'Potencia / Inversor / SAI',
  gauge: 'Contador / Medida',
  activity: 'Pasarela Serie / NPort',
  cloud_sun: 'Meteo / Renovable',
  hard_drive: 'Unidad / Reserva',
};

export const DEFAULT_ROLE_ICON_MAP: Record<DeviceRole, BuiltinIconKey> = {
  router: 'router',
  vsat_modem: 'radio',
  firewall: 'shield',
  switch: 'network',
  server: 'server',
  hypervisor: 'layers',
  vm: 'server',
  bmc_irmc: 'cpu',
  scada: 'monitor',
  hmi: 'monitor',
  pc: 'monitor',
  plc_rtu_ucs: 'cpu',
  ppc: 'cpu',
  technologist: 'wrench',
  inverter: 'zap',
  ups: 'zap',
  meter: 'gauge',
  nport_gateway: 'activity',
  weather_station: 'cloud_sun',
  reserve: 'hard_drive',
  other: 'hard_drive',
};

export const INTERFACE_KINDS = [
  'physical',
  'virtual_svi',
  'subinterface',
  'management',
  'serial',
  'wireless_vsat',
] as const;

export type InterfaceKind = (typeof INTERFACE_KINDS)[number];

export const INTERFACE_KIND_LABELS: Record<InterfaceKind, string> = {
  physical: 'Física (Ethernet / Fibra)',
  virtual_svi: 'Virtual / VLAN (SVI / Loopback)',
  subinterface: 'Subinterfaz (802.1Q)',
  management: 'Puerto dedicado de gestión (iRMC/MGMT)',
  serial: 'Serie (RS-485 / RS-232 / DLMS)',
  wireless_vsat: 'Inalámbrica / Satélite VSAT',
};

export const VLAN_MODES = ['access', 'trunk', 'hybrid'] as const;
export type VlanMode = (typeof VLAN_MODES)[number];

export const VLAN_MODE_LABELS: Record<VlanMode, string> = {
  access: 'Access (sin etiquetar)',
  trunk: 'Trunk (etiquetado 802.1Q)',
  hybrid: 'Híbrido (nativa + etiquetadas)',
};

export const IP_CATEGORIES = [
  'nat_corporate',
  'local',
  'tso_telecontrol',
  'management',
  'additional',
] as const;

export type IpCategory = (typeof IP_CATEGORIES)[number];

export const IP_CATEGORY_LABELS: Record<IpCategory, string> = {
  nat_corporate: 'IP corporativa / NAT (EXP)',
  local: 'IP local de planta',
  tso_telecontrol: 'IP Telecontrol (TSO / LCR)',
  management: 'IP de gestión (OOB / iRMC)',
  additional: 'IP secundaria / adicional',
};

export const CONNECTION_STATES = [
  'confirmed',
  'suggested',
  'pending_validation',
] as const;

export type ConnectionValidationState = (typeof CONNECTION_STATES)[number];

export const CONNECTION_STATE_LABELS: Record<ConnectionValidationState, string> = {
  confirmed: 'Confirmado',
  suggested: 'Sugerido (requiere confirmación)',
  pending_validation: 'Pendiente de validar',
};

export const CONNECTION_MEDIA = [
  'ethernet',
  'fiber',
  'serial',
  'wireless_vsat',
  'logical',
  'lan_bus',
] as const;

export type ConnectionMediumType = (typeof CONNECTION_MEDIA)[number];

export const CONNECTION_MEDIUM_LABELS: Record<ConnectionMediumType, string> = {
  ethernet: 'Cobre Ethernet (RJ45)',
  fiber: 'Fibra óptica',
  serial: 'Enlace serie (RS-485 / RS-232 / DLMS)',
  wireless_vsat: 'Radio / Satélite VSAT',
  logical: 'Enlace lógico / NAT / Virtual',
  lan_bus: 'Conexión a segmento / Bus VLAN',
};

export const INVENTORY_COLUMN_KEYS = [
  'device',
  'roleVendor',
  'location',
  'addressing',
  'serial',
  'customNotes',
] as const;

export type InventoryColumnKey = (typeof INVENTORY_COLUMN_KEYS)[number];

export const INVENTORY_COLUMN_LABELS: Record<InventoryColumnKey, string> = {
  device: 'Dispositivo',
  roleVendor: 'Tipo y Proveedor',
  location: 'Instalación / Ubicación',
  addressing: 'Interfaces y Direccionamiento IPv4',
  serial: 'Modelo / Nº Serie',
  customNotes: 'Atributos y Observaciones',
};

export const DEFAULT_INVENTORY_COLUMNS: InventoryColumnKey[] = [
  'device',
  'roleVendor',
  'location',
  'addressing',
];

export const DEFAULT_AUX_TABLE_COLUMNS: string[] = [
  'name',
  'natIp',
  'gateway',
  'localIp',
];

export const CABLE_PORT_TYPES = [
  'eth',
  'fiber',
  'com_485',
  'com_232',
  'com',
  'sfp',
  'vsat',
] as const;

export type CablePortType = (typeof CABLE_PORT_TYPES)[number];

export const CABLE_PORT_TYPE_LABELS: Record<CablePortType, string> = {
  eth: 'ETH (Cobre RJ45)',
  fiber: 'Fibra óptica (FO)',
  com_485: 'COM RS-485 (Serie)',
  com_232: 'COM RS-232 (Serie)',
  com: 'COM Genérico / DLMS',
  sfp: 'SFP / Uplink Óptico',
  vsat: 'Radio / VSAT',
};

export const CABLE_PORT_PREFIX: Record<CablePortType, string> = {
  eth: 'eth',
  fiber: 'fo',
  com_485: 'com',
  com_232: 'com',
  com: 'com',
  sfp: 'sfp',
  vsat: 'rf',
};

export function mapPortTypeToMedium(
  portType: CablePortType
): ConnectionMediumType {
  switch (portType) {
    case 'fiber':
    case 'sfp':
      return 'fiber';
    case 'com_485':
    case 'com_232':
    case 'com':
      return 'serial';
    case 'vsat':
      return 'wireless_vsat';
    case 'eth':
    default:
      return 'ethernet';
  }
}

export function mapPortTypeToInterfaceKind(
  portType: CablePortType
): InterfaceKind {
  switch (portType) {
    case 'com_485':
    case 'com_232':
    case 'com':
      return 'serial';
    case 'vsat':
      return 'wireless_vsat';
    case 'eth':
    case 'fiber':
    case 'sfp':
    default:
      return 'physical';
  }
}

/**
 * Formatea de manera homogénea la etiqueta de boca para mostrar en la cápsula de línea (`eth 1`, `com 2`, `fo 1`).
 */
export function formatPortBadgeLabel(raw?: string): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim();
  if (!clean) return undefined;
  const m = /^([a-zA-Z]+)[\s_-]*(\d+)$/.exec(clean);
  if (m) {
    return `${m[1].toLowerCase()} ${m[2]}`;
  }
  return clean.toLowerCase();
}

/**
 * Indica si un rol corresponde a un elemento final que NO es electrónica de conmutación/red IP
 * (p. ej. contadores, sensores meteo) o si el medio no es de red IP (serie RS-485/232/DLMS).
 */
export function isNonNetworkElementRole(role: DeviceRole): boolean {
  return role === 'meter' || role === 'weather_station' || role === 'ups';
}
