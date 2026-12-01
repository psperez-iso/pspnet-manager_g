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
  inverter: 'Inversor',
  meter: 'Contador / Analizador',
  nport_gateway: 'Pasarela serie / NPort',
  ups: 'SAI / UPS',
  weather_station: 'Estación meteorológica',
  vsat_modem: 'Router / Módem VSAT',
  pc: 'Estación de trabajo / PC',
  reserve: 'Reserva de direccionamiento',
  other: 'Otro dispositivo',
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

export const IP_CATEGORIES = [
  'local',
  'additional',
  'nat_corporate',
  'tso_telecontrol',
  'management',
] as const;

export type IpCategory = (typeof IP_CATEGORIES)[number];

export const CONNECTION_STATES = [
  'confirmed',
  'suggested',
  'pending_validation',
] as const;

export type ConnectionValidationState = (typeof CONNECTION_STATES)[number];

export const CONNECTION_MEDIA = [
  'ethernet',
  'fiber',
  'serial',
  'wireless_vsat',
  'logical',
  'lan_bus',
] as const;

export type ConnectionMediumType = (typeof CONNECTION_MEDIA)[number];
