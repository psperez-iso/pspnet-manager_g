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
  wind: 'Planta eólica',
  pv: 'Planta fotovoltaica',
  thermosolar: 'Planta termosolar',
  substation: 'Subestación eléctrica',
  control_center: 'Centro de control',
  bess: 'Almacenamiento baterías',
  hydro: 'Planta hidroeléctrica',
  other: 'Otra instalación',
};

export const INSTALLATION_TYPE_CODES: Record<InstallationType, string> = {
  wind: 'PE',
  pv: 'PFV',
  thermosolar: 'PTS',
  substation: 'SET',
  control_center: 'CC',
  bess: 'BESS',
  hydro: 'CH',
  other: 'OTR',
};

export const DEFAULT_INSTALLATION_TYPE_COLORS: Record<InstallationType, string> = {
  wind: '#10b981',
  pv: '#eab308',
  thermosolar: '#f97316',
  substation: '#8b5cf6',
  control_center: '#0ea5e9',
  bess: '#06b6d4',
  hydro: '#3b82f6',
  other: '#94a3b8',
};

export const WIND_TECHNOLOGISTS = [
  'Omterra',
  'Gamesa',
  'Vestas',
  'GE',
  'Nordex',
  'Acciona',
  'Enercon',
  'Alstom',
  'Ecotecnia',
  'Suzlon',
  'Goldwind',
  'Envision',
  'Ingeteam',
  'Made',
] as const;

export const DEFAULT_AVIFAUNA_TECHNOLOGISTS = [
  'Biodiv',
  '3D Observer',
  'DTBird',
  'Bioseco',
  'Artificial Vision',
  'Isotrol',
  'Omterra',
  'Gamesa',
  'Vestas',
] as const;

export const DEFAULT_CHIROPTERA_TECHNOLOGISTS = [
  'Biodiv',
  'Bioseco',
  'DTBird',
  '3D Observer',
  'Artificial Vision',
  'Isotrol',
] as const;

export const INSTALLATION_COLUMN_KEYS = [
  'park',
  'powerTech',
  'statusInventory',
  'evacuationSubstation',
  'notes',
] as const;

export type InstallationColumnKey = (typeof INSTALLATION_COLUMN_KEYS)[number];

export const INSTALLATION_COLUMN_LABELS: Record<InstallationColumnKey, string> = {
  park: 'Tipología y Parque',
  powerTech: 'Potencia y Datos Técnicos',
  statusInventory: 'Estado e Inventario',
  evacuationSubstation: 'SET de Evacuación',
  notes: 'Observaciones',
};

export const DEFAULT_INSTALLATION_COLUMNS: InstallationColumnKey[] = [
  'park',
  'powerTech',
  'evacuationSubstation',
  'statusInventory',
];

export const REALISTIC_ICON_KEYS = [
  // Routers, Firewalls, Switches y Cableado
  'real_router_box',
  'real_router_enterprise',
  'real_wifi_router',
  'real_4g_industrial',
  'real_firewall_brick',
  'real_firewall_appliance',
  'real_switch_rack',
  'real_switch_din',
  'real_Switch_poe',
  'real_patch_panel',
  'real_fiber_panel',
  'real_nport_converter',
  'real_lon_switch',
  'real_lon_ilon',
  'real_lon_router',
  'real_lon_smartserver',
  'real_lon_u60',
  'real_embedded_server',
  'real_embedded_switch',
  'real_media_converter',
  'real_vpn_gateway',
  // Servidores Rack (Fujitsu, IBM, HP, DELL), Torres, Virtualización y PCs
  'real_server_towers',
  'real_rack_fujitsu',
  'real_rack_ibm',
  'real_rack_hp',
  'real_rack_dell',
  'real_rack_cabinet',
  'real_nas_storage',
  'real_db_historian',
  'real_hypervisor_host',
  'real_vm_instance',
  'real_irmc_card',
  'real_workstation_pc',
  'real_rtu_pc',
  'real_scada_dual',
  'real_hmi_panel',
  'real_laptop_pro',
  'real_terminal_console',
  // Control Industrial, PPC, UCS, PLC, Tecnólogo y Reserva/Otro (colores diferenciados)
  'real_plc_controller',
  'real_ppc_controller',
  'real_ucs_bay',
  'real_technologist_unit',
  'real_meter_panel',
  'real_ups_horizontal',
  'real_reserve_ip',
  'real_other_gray',
  'real_cluster_stack',
  // Energías Renovables, Subestaciones, Antenas, CCTV y Campo
  'real_solar_inverter',
  'real_solar_tracker',
  'real_wind_turbine_3d',
  'real_wind_park_3d',
  'real_weather_mast',
  'real_parabolic_dish',
  'real_radio_tower',
  'real_cctv_camera',
  'real_avifauna_cam',
  'real_chiroptera_mic',
  'real_substation_3d',
  'real_set_full_yard',
  'real_hv_transmission_tower',
  'real_solar_plant_array',
  'real_tracker_cluster_3d',
  'real_ct_cluster_3d',
  'real_inverter_cluster_3d',
  'real_scada_central_3d',
  'real_control_center_3d',
  'real_nm_abb_3d',
  'real_cloud_wan',
] as const;

export type RealisticIconKey = (typeof REALISTIC_ICON_KEYS)[number];

export const REALISTIC_ICON_LABELS: Record<RealisticIconKey, string> = {
  real_router_box: 'Router Chasis Sobremesa LED',
  real_router_enterprise: 'Router Rack Corporativo WAN',
  real_wifi_router: 'Router / Módem con Antenas',
  real_4g_industrial: 'Router Celular 4G/5G Carril DIN',
  real_firewall_brick: 'Muro Cortafuegos 3D (Firewall)',
  real_firewall_appliance: 'Appliance Firewall Rack UTM',
  real_switch_rack: 'Switch Rack RJ45 Azul Metálico',
  real_switch_din: 'Switch Industrial Carril DIN',
  real_Switch_poe: 'Switch Óptico / SFP Multipuerto',
  real_patch_panel: 'Patch Panel Cobre RJ45 (24 bocas)',
  real_fiber_panel: 'Panel / Bandeja de Fibras Ópticas (ODF)',
  real_nport_converter: 'Conversor Serie / Ethernet NPort',
  real_lon_switch: 'Switch Lonwork Multipuerto (Loytec / Echelon)',
  real_lon_ilon: 'iLON (Pasarela Lonwork Echelon i.LON)',
  real_lon_router: 'Router Lonwork Multipuerto (Carril DIN)',
  real_lon_smartserver: 'Smart Server Lonwork (IoT Multipuerto)',
  real_lon_u60: 'U60 Lonwork (Interfaz USB ↔ FT-10)',
  real_embedded_server: 'Servidor Embebido (Box PC Fanless Multipuerto)',
  real_embedded_switch: 'Switch Embebido (Compacto Multipuerto)',
  real_media_converter: 'Conversor de Medios Fibra ↔ RJ45',
  real_vpn_gateway: 'Concentrador Túneles VPN / Cifrado',
  real_server_towers: 'Torres de Servidor Duales LED',
  real_rack_fujitsu: 'Servidor Rack Fujitsu PRIMERGY (Verde/Plata)',
  real_rack_ibm: 'Servidor Rack IBM / Lenovo System x (Azul/Negro)',
  real_rack_hp: 'Servidor Rack HP ProLiant (Plata/Turquesa)',
  real_rack_dell: 'Servidor Rack DELL PowerEdge (Grafito/Azul)',
  real_rack_cabinet: 'Armario Bastidor Rack Completo',
  real_nas_storage: 'Cabina de Discos / NAS Industrial',
  real_db_historian: 'Servidor Base de Datos / Historiador',
  real_hypervisor_host: 'Nodo Hipervisor Virtualización',
  real_vm_instance: 'Máquina Virtual (VM Alojada)',
  real_irmc_card: 'Módulo Gestión Remota (iRMC / iLO)',
  real_workstation_pc: 'Estación PC + Monitor Panorámico',
  real_rtu_pc: 'PC Industrial / RTU Telecontrol',
  real_scada_dual: 'Servidor SCADA / Plant SCADA (Doble Monitor)',
  real_hmi_panel: 'Pantalla Táctil HMI de Cuadro',
  real_laptop_pro: 'Portátil de Ingeniería / Campo',
  real_terminal_console: 'Consola Serie / Terminal Diagnóstico',
  real_plc_controller: 'Autómata Programable (PLC Carril DIN)',
  real_ppc_controller: 'Controlador de Planta PPC (Índigo)',
  real_ucs_bay: 'Unidad Control Subestación UCS (Ámbar)',
  real_technologist_unit: 'Servidor / Unidad Tecnólogo (Esmeralda)',
  real_meter_panel: 'Contador Fiscal Digital de Cuadro',
  real_ups_horizontal: 'SAI / UPS',
  real_reserve_ip: 'Reserva de Direccionamiento IP (Violeta)',
  real_other_gray: 'Otro Dispositivo Genérico (Gris Neutro)',
  real_cluster_stack: 'Conjunto Agrupado de Equipos',
  real_solar_inverter: 'Inversor Fotovoltaico Industrial',
  real_solar_tracker: 'Tracker / Seguidor Solar Monoeje',
  real_wind_turbine_3d: 'Aerogenerador 3D Tri-pala',
  real_wind_park_3d: 'Conjunto Parque Eólico 3D',
  real_weather_mast: 'Torre / Estación Meteorológica',
  real_parabolic_dish: 'Antena Parabólica / Satélite VSAT',
  real_radio_tower: 'Torre Radioenlace / Telecom',
  real_cctv_camera: 'Cámara de Vigilancia / CCTV IP',
  real_avifauna_cam: 'Cámara / Radar Detección Avifauna',
  real_chiroptera_mic: 'Detector Acústico Quirópteros',
  real_substation_3d: 'Pórtico / Transformador Subestación SET',
  real_set_full_yard: 'SET (Subestación Eléctrica Completa)',
  real_hv_transmission_tower: 'Torre de Alta Tensión (Línea AT)',
  real_solar_plant_array: 'Conjunto de Placas Solares (Planta Solar)',
  real_tracker_cluster_3d: 'Conjunto de Trackers Solares',
  real_ct_cluster_3d: 'Conjunto de CTs (Centros de Transformación)',
  real_inverter_cluster_3d: 'Conjunto de Inversores Fotovoltaicos',
  real_scada_central_3d: 'SCADA Central',
  real_control_center_3d: 'CC (Centro de Control)',
  real_nm_abb_3d: 'NM (Network Manager ABB)',
  real_cloud_wan: 'Nube WAN / Operador / Red Externa',
};

/**
 * Catálogo oficial y homogéneo de iconos de Logos de Tecnólogos reales de Energías Renovables,
 * Control y Monitorización Ambiental (incluye 2-3 variantes oficiales en fabricantes con evolución histórica o co-branding).
 * Se gestionan en su propia sección de Administración y se utilizan como iconos libres en los 3 modos de esquema.
 */
export const TECH_LOGO_ICON_KEYS = [
  // Omterra (nueva identidad oficial unificada de Siemens Energy y Siemens Gamesa)
  'tlogo_omterra_official',
  'tlogo_omterra_dark',
  // Gamesa / Siemens Gamesa (3 variantes oficiales)
  'tlogo_siemens_gamesa_teal',
  'tlogo_gamesa_classic_green',
  'tlogo_sgre_dark',
  // Vestas (2 variantes oficiales)
  'tlogo_vestas_blue',
  'tlogo_vestas_navy',
  // GE / GE Vernova (3 variantes oficiales)
  'tlogo_ge_vernova_evergreen',
  'tlogo_ge_monogram_blue',
  'tlogo_ge_vernova_lime',
  // Nordex / Acciona (3 variantes oficiales)
  'tlogo_nordex_blue',
  'tlogo_nordex_acciona',
  'tlogo_acciona_red',
  // Enercon (2 variantes oficiales)
  'tlogo_enercon_teal',
  'tlogo_enercon_arches',
  // ABB (2 variantes oficiales)
  'tlogo_abb_red',
  'tlogo_abb_dark_plate',
  // Ingeteam (2 variantes oficiales)
  'tlogo_ingeteam_red',
  'tlogo_ingeteam_dark',
  // Otros tecnólogos eólicos y solares reales
  'tlogo_isotrol_blue',
  'tlogo_sma_solar',
  'tlogo_huawei_fusion',
  'tlogo_sungrow_orange',
  'tlogo_envision_cyan',
  'tlogo_goldwind_blue',
  'tlogo_suzlon_green',
  'tlogo_alstom_power',
  'tlogo_ecotecnia_wind',
  'tlogo_made_endesa',
  // Tecnólogos reales de Avifauna y Quirópteros
  'tlogo_dtbird',
  'tlogo_biodiv_wind',
  'tlogo_bioseco',
  'tlogo_3d_observer',
  'tlogo_artificial_vision',
  // Tecnólogos Lonwork y Control Embebido (Loytec, Echelon, LonMark, Renesas)
  'tlogo_loytec_official',
  'tlogo_loytec_dark',
  'tlogo_echelon_official',
  'tlogo_echelon_lonmark',
  'tlogo_renesas_lon',
] as const;

export type TechLogoIconKey = (typeof TECH_LOGO_ICON_KEYS)[number];

export const TECH_LOGO_ICON_LABELS: Record<TechLogoIconKey, string> = {
  tlogo_omterra_official: 'Omterra (Oficial Corporativo)',
  tlogo_omterra_dark: 'Omterra (Versión Oscura Violeta)',
  tlogo_siemens_gamesa_teal: 'Siemens Gamesa (Oficial Turquesa)',
  tlogo_gamesa_classic_green: 'Gamesa Corporativo (Clásico Verde)',
  tlogo_sgre_dark: 'Siemens Gamesa SGRE (Placa Oscura)',
  tlogo_vestas_blue: 'Vestas Wind Systems (Azul Oficial)',
  tlogo_vestas_navy: 'Vestas (Placa Marina Industrial)',
  tlogo_ge_vernova_evergreen: 'GE Vernova (Oficial Evergreen)',
  tlogo_ge_monogram_blue: 'GE Renewable Energy (Monograma Clásico)',
  tlogo_ge_vernova_lime: 'GE Vernova (Contraste Lima / Carbón)',
  tlogo_nordex_blue: 'Nordex Group (Azul Corporativo)',
  tlogo_nordex_acciona: 'Nordex Acciona Windpower (Conjunto)',
  tlogo_acciona_red: 'Acciona Energía (Rojo Oficial)',
  tlogo_enercon_teal: 'Enercon (Verde Esmeralda Oficial)',
  tlogo_enercon_arches: 'Enercon (Emblema Arcos Eólicos)',
  tlogo_abb_red: 'ABB (Rojo Oficial Industrial)',
  tlogo_abb_dark_plate: 'ABB Power Grids / NM (Placa Grafito)',
  tlogo_ingeteam_red: 'Ingeteam (Rojo Corporativo)',
  tlogo_ingeteam_dark: 'Ingeteam Power Plants (Placa Técnica)',
  tlogo_isotrol_blue: 'Isotrol Bluence (Azul SCADA)',
  tlogo_sma_solar: 'SMA Solar Technology (Azul/Rojo Oficial)',
  tlogo_huawei_fusion: 'Huawei FusionSolar (Rojo Oficial)',
  tlogo_sungrow_orange: 'Sungrow Power (Naranja Oficial)',
  tlogo_envision_cyan: 'Envision Energy (Azul Cian)',
  tlogo_goldwind_blue: 'Goldwind (Azul Eólico)',
  tlogo_suzlon_green: 'Suzlon Energy (Verde/Azul)',
  tlogo_alstom_power: 'Alstom Wind / Power (Azul/Rojo)',
  tlogo_ecotecnia_wind: 'Ecotècnia (Verde Eólico)',
  tlogo_made_endesa: 'MADE Tecnologías Renovables (Azul)',
  tlogo_dtbird: 'DTBird & DTBat (Avifauna / Quirópteros)',
  tlogo_biodiv_wind: 'Biodiv-Wind (Detección Ambiental)',
  tlogo_bioseco: 'Bioseco Bird Protection',
  tlogo_3d_observer: '3D Observer (Visión Avifauna)',
  tlogo_artificial_vision: 'Artificial Vision (Detección Óptica)',
  tlogo_loytec_official: 'LOYTEC electronics (Oficial Lonwork)',
  tlogo_loytec_dark: 'LOYTEC (Placa Técnica Industrial)',
  tlogo_echelon_official: 'Echelon Corporation (Oficial Lonwork)',
  tlogo_echelon_lonmark: 'LonMark / LonWorks (Estándar Control)',
  tlogo_renesas_lon: 'Renesas / EnOcean (SmartServer / U60)',
};

export const DEFAULT_REALISTIC_ROLE_ICONS: Record<DeviceRole, RealisticIconKey> = {
  router: 'real_router_box',
  firewall: 'real_firewall_brick',
  switch: 'real_switch_rack',
  server: 'real_rack_fujitsu',
  hypervisor: 'real_server_towers',
  vm: 'real_vm_instance',
  scada: 'real_scada_dual',
  hmi: 'real_hmi_panel',
  ppc: 'real_ppc_controller',
  technologist: 'real_technologist_unit',
  bmc_irmc: 'real_irmc_card',
  ucs: 'real_ucs_bay',
  rtu: 'real_rtu_pc',
  plc: 'real_plc_controller',
  plc_rtu_ucs: 'real_ucs_bay',
  nport_gateway: 'real_nport_converter',
  lonwork: 'real_lon_switch',
  embedded_server: 'real_embedded_server',
  embedded_switch: 'real_embedded_switch',
  meter: 'real_meter_panel',
  inverter: 'real_solar_inverter',
  tracker: 'real_solar_tracker',
  weather_station: 'real_weather_mast',
  ups: 'real_ups_horizontal',
  vsat_modem: 'real_parabolic_dish',
  pc: 'real_laptop_pro',
  device_cluster: 'real_cluster_stack',
  reserve: 'real_reserve_ip',
  other: 'real_other_gray',
};

export const DASHBOARD_WIDGET_IDS = [
  // KPIs numéricos (fila superior)
  'kpi_installations',
  'kpi_wind_parks',
  'kpi_pv_parks',
  'kpi_substations',
  'kpi_devices',
  'kpi_turbines',
  'kpi_avifauna',
  'kpi_chiroptera',
  'kpi_diagrams',
  'kpi_validated',
  'kpi_ips',
  // Tarjetas descriptivas y gráficas (zona central)
  'chart_installations_by_type',
  'chart_devices_by_role',
  'chart_turbines_by_tech',
  'card_installations_by_status',
  'card_pv_summary',
  // Información del sistema y consistencia (zona inferior)
  'sys_consistency_alerts',
  'sys_recent_activity',
] as const;

export type DashboardWidgetId = (typeof DASHBOARD_WIDGET_IDS)[number];

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetId[] = [
  'kpi_installations',
  'kpi_wind_parks',
  'kpi_pv_parks',
  'kpi_substations',
  'kpi_devices',
  'kpi_turbines',
  'kpi_avifauna',
  'kpi_chiroptera',
  'kpi_diagrams',
  'kpi_validated',
  'kpi_ips',
  'chart_installations_by_type',
  'chart_devices_by_role',
  'card_installations_by_status',
  'sys_consistency_alerts',
];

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

/**
 * Roles técnicos separados: UCS, RTU y PLC son 3 tipos independientes, además de Seguidor/Tracker y Grupo combinado.
 * Se mantiene `plc_rtu_ucs` únicamente por retrocompatibilidad con registros ya creados antes de v0.4.4.
 */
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
  'ucs',
  'rtu',
  'plc',
  'ppc',
  'technologist',
  'inverter',
  'tracker',
  'meter',
  'nport_gateway',
  'lonwork',
  'embedded_server',
  'embedded_switch',
  'ups',
  'weather_station',
  'vsat_modem',
  'pc',
  'device_cluster',
  'reserve',
  'other',
  'plc_rtu_ucs',
] as const;

export type DeviceRole = (typeof DEVICE_ROLES)[number];

/** Lista principal visible en selectores de alta (omite el alias heredado `plc_rtu_ucs`). */
export const SELECTABLE_DEVICE_ROLES: DeviceRole[] = DEVICE_ROLES.filter(
  (r) => r !== 'plc_rtu_ucs'
);

export const DEVICE_ROLE_LABELS: Record<DeviceRole, string> = {
  router: 'Router',
  switch: 'Switch',
  firewall: 'Firewall',
  server: 'Servidor físico',
  vm: 'Máquina virtual',
  hypervisor: 'Hipervisor',
  bmc_irmc: 'Gestión remota (iRMC/iLO)',
  scada: 'Servidor SCADA / Plant SCADA',
  hmi: 'HMI',
  ucs: 'UCS (Unidad Control Subestación)',
  rtu: 'RTU (Remota Telecontrol)',
  plc: 'PLC (Autómata Programable)',
  ppc: 'Power Plant Controller (PPC)',
  technologist: 'Tecnólogo',
  inverter: 'Inversor',
  tracker: 'Tracker / Seguidor Solar',
  meter: 'Contador / Analizador',
  nport_gateway: 'Conversor / Pasarela (NPort · ETH↔COM/Fibra)',
  lonwork: 'Lonwork',
  embedded_server: 'Servidor Embebido',
  embedded_switch: 'Switch Embebido',
  ups: 'SAI / UPS',
  weather_station: 'Estación meteorológica',
  vsat_modem: 'Router / Módem VSAT',
  pc: 'Estación de trabajo / PC',
  device_cluster: 'Conjunto agrupado de equipos',
  reserve: 'Reserva de direccionamiento',
  other: 'Otro dispositivo',
  plc_rtu_ucs: 'UCS / RTU / PLC (Heredado)',
};

/**
 * Amplia familia de 30 iconos vectoriales integrados de energías renovables, subestaciones,
 * telecomunicaciones, redes e informática industrial.
 */
export const BUILTIN_ICON_KEYS = [
  // Energías Renovables y Planta
  'wind_turbine',
  'wind_farm_net',
  'bird_avifauna',
  'bat_chiroptera',
  'control_center_cc',
  'solar_panel',
  'solar_tracker',
  'hydro_dam',
  'substation_set',
  'bess_battery',
  'thermosolar_sun',
  'power_inverter',
  'meteo_station',
  // Redes, Seguridad y Comunicaciones (todos distintos entre sí)
  'switch_net',
  'switch_compact',
  'router',
  'router_mini',
  'firewall_wall',
  'shield',
  'network',
  'patch_panel',
  'wifi_ap',
  'fiber_optic',
  'radio',
  'radio_tower',
  'cloud_wan',
  'vpn_lock',
  'activity',
  'lon_switch',
  'lon_ilon',
  'lon_router',
  'lon_smartserver',
  'lon_u60',
  'embedded_server_box',
  'embedded_switch_pcb',
  // Informática, Servidores y Control Industrial
  'server',
  'rack_cabinet',
  'nas_storage',
  'db_server',
  'layers',
  'vm_box',
  'bmc_chip',
  'monitor',
  'laptop_pc',
  'desktop_tower',
  'terminal_cli',
  'ucs_bay',
  'rtu_remote',
  'plc_cpu',
  'cpu',
  'gauge',
  'ups_power',
  'cctv_cam',
  'printer_dev',
  'wrench',
  'cluster_stack',
  'hard_drive',
  'zap',
  'cloud_sun',
] as const;

export type BuiltinIconKey = (typeof BUILTIN_ICON_KEYS)[number];

export const BUILTIN_ICON_LABELS: Record<BuiltinIconKey, string> = {
  wind_turbine: 'Aerogenerador (Mástil 3 palas)',
  wind_farm_net: 'Red de Aeros (Varios pequeños aerogeneradores)',
  bird_avifauna: 'Avifauna (Ave en vuelo)',
  bat_chiroptera: 'Quirópteros (Murciélago)',
  control_center_cc: 'Centro de Control (CC)',
  solar_panel: 'Placa Solar Fotovoltaica Inclinada',
  solar_tracker: 'Tracker / Seguidor Solar',
  hydro_dam: 'Central Hidroeléctrica',
  substation_set: 'Subestación Eléctrica (SET)',
  bess_battery: 'Almacenamiento Baterías (BESS)',
  thermosolar_sun: 'Planta Termosolar',
  power_inverter: 'Inversor de Potencia',
  meteo_station: 'Torre / Estación Meteorológica',
  switch_net: 'Switch Industrial Multipuerto',
  switch_compact: 'Pequeño Switch Escritorio / Carril DIN',
  router: 'Router WAN con Antena',
  router_mini: 'Pequeño Router / Gateway IP',
  firewall_wall: 'Muro Cortafuegos (Firewall)',
  shield: 'Escudo Ciberseguridad',
  network: 'Nodo / Topología Malla',
  patch_panel: 'Patch Panel / Repartidor RJ45',
  wifi_ap: 'Punto de Acceso WiFi / Radio',
  fiber_optic: 'Bandeja Fibra Óptica (ODF)',
  radio: 'Antena Satélite / VSAT',
  radio_tower: 'Torre Radioenlace / Telecom',
  cloud_wan: 'Nube / Red Operador',
  vpn_lock: 'Túnel VPN / Cifrado',
  activity: 'Conversor NPort (ETH ↔ Serie/FO)',
  lon_switch: 'Switch Lonwork (Multipuerto)',
  lon_ilon: 'iLON (Servidor / Pasarela Lonwork)',
  lon_router: 'Router Lonwork (Multipuerto)',
  lon_smartserver: 'Smart Server (Multipuerto Lonwork)',
  lon_u60: 'U60 (Interfaz USB ↔ Bus Lonwork)',
  embedded_server_box: 'Servidor Embebido (Box PC Industrial)',
  embedded_switch_pcb: 'Switch Embebido (Compacto Multipuerto)',
  server: 'Servidor Físico Rack',
  rack_cabinet: 'Bastidor / Armario Rack IT',
  nas_storage: 'Cabina Almacenamiento / NAS',
  db_server: 'Servidor Base de Datos / Historiador',
  layers: 'Plataforma Hipervisor',
  vm_box: 'Máquina Virtual (VM)',
  bmc_chip: 'Tarjeta Gestión iRMC / iLO',
  monitor: 'Consola SCADA / Pantalla HMI',
  laptop_pc: 'Portátil Ingeniería',
  desktop_tower: 'PC Torre / Estación Trabajo',
  terminal_cli: 'Consola Serie / Terminal',
  ucs_bay: 'Unidad Control Subestación (UCS)',
  rtu_remote: 'Remota Telecontrol (RTU)',
  plc_cpu: 'Autómata Programable (PLC)',
  cpu: 'Controlador Planta (PPC)',
  gauge: 'Contador Fiscal / Analizador',
  ups_power: 'SAI / Alimentación Ininterrumpida',
  cctv_cam: 'Cámara Seguridad / CCTV',
  printer_dev: 'Impresora de Red',
  wrench: 'Equipo Tecnólogo',
  cluster_stack: 'Conjunto Agrupado Contraído',
  hard_drive: 'Disco / Reserva IP',
  zap: 'Equipo Eléctrico General',
  cloud_sun: 'Clima / Renovable',
};

export const DEFAULT_ROLE_ICON_MAP: Record<DeviceRole, BuiltinIconKey> = {
  router: 'router',
  vsat_modem: 'radio',
  firewall: 'firewall_wall',
  switch: 'switch_net',
  server: 'server',
  hypervisor: 'layers',
  vm: 'vm_box',
  bmc_irmc: 'bmc_chip',
  scada: 'monitor',
  hmi: 'monitor',
  pc: 'laptop_pc',
  ucs: 'ucs_bay',
  rtu: 'rtu_remote',
  plc: 'plc_cpu',
  plc_rtu_ucs: 'ucs_bay',
  ppc: 'cpu',
  technologist: 'wrench',
  inverter: 'power_inverter',
  tracker: 'solar_tracker',
  ups: 'ups_power',
  meter: 'gauge',
  nport_gateway: 'activity',
  lonwork: 'lon_switch',
  embedded_server: 'embedded_server_box',
  embedded_switch: 'embedded_switch_pcb',
  weather_station: 'meteo_station',
  device_cluster: 'cluster_stack',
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
  'usb',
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
  usb: 'USB (Universal Serial Bus — ej. U60)',
  sfp: 'SFP / Uplink Óptico',
  vsat: 'Radio / VSAT',
};

export const CABLE_PORT_PREFIX: Record<CablePortType, string> = {
  eth: 'eth',
  fiber: 'fo',
  com_485: 'com',
  com_232: 'com',
  com: 'com',
  usb: 'usb',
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
    case 'usb':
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
    case 'usb':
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

export function isNonNetworkElementRole(role: DeviceRole | string): boolean {
  return role === 'meter' || role === 'weather_station' || role === 'ups' || role === 'tracker';
}
