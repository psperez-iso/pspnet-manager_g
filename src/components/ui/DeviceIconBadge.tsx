import React from 'react';
import {
  Activity,
  BatteryCharging,
  Box,
  Camera,
  Cloud,
  CloudSun,
  Compass,
  Cpu,
  Database,
  Gauge,
  HardDrive,
  Laptop,
  Layers,
  Lock,
  Monitor,
  Network,
  Printer,
  Radio,
  RadioTower,
  Router,
  Server,
  Shield,
  Sliders,
  Spline,
  SunMedium,
  Terminal,
  Waves,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_INSTALLATION_TYPE_COLORS,
  DEFAULT_ROLE_ICON_MAP,
  DEVICE_ROLE_LABELS,
  BUILTIN_ICON_KEYS,
  BUILTIN_ICON_LABELS,
  INSTALLATION_TYPE_CODES,
  INSTALLATION_TYPE_LABELS,
  SELECTABLE_DEVICE_ROLES,
  type BuiltinIconKey,
  type DeviceRole,
  type InstallationType,
} from '../../domain/models/catalogs';
import type {
  CustomDeviceTypeDefinition,
  RoleIconMapping,
} from '../../domain/models/entities';

export function getRoleDisplayLabel(
  role: DeviceRole | string,
  roleCustomLabels?: Record<string, string>,
  customDeviceTypes?: CustomDeviceTypeDefinition[]
): string {
  const custom = roleCustomLabels?.[role];
  if (custom && custom.trim().length > 0) {
    return custom.trim();
  }
  const userType = customDeviceTypes?.find((t) => t.key === role);
  if (userType) return userType.label;
  return (DEVICE_ROLE_LABELS as Record<string, string>)[role] ?? role;
}

export interface SortedRoleOption {
  key: string;
  label: string;
  isCustom: boolean;
  textColor?: string;
}

/**
 * Devuelve todos los tipos/roles técnicos (base + creados manualmente) mezclados y ordenados alfabéticamente por su nombre visible,
 * sin sufijos adicionales.
 */
export function buildSortedRoleOptions(
  roleCustomLabels?: Record<string, string>,
  customDeviceTypes?: CustomDeviceTypeDefinition[],
  roleTextColors?: Record<string, string>,
  removedDefaultDeviceRoles?: string[]
): SortedRoleOption[] {
  const removedSet = new Set(removedDefaultDeviceRoles ?? []);
  const entries: SortedRoleOption[] = SELECTABLE_DEVICE_ROLES.filter(
    (r) => !removedSet.has(r)
  ).map((r) => ({
    key: r,
    label: getRoleDisplayLabel(r, roleCustomLabels, customDeviceTypes),
    isCustom: false,
    textColor: roleTextColors?.[r],
  }));

  for (const ct of customDeviceTypes ?? []) {
    entries.push({
      key: ct.key,
      label: ct.label,
      isCustom: true,
      textColor: ct.textColor,
    });
  }

  return entries.sort((a, b) =>
    a.label.localeCompare(b.label, 'es', { sensitivity: 'base', numeric: true })
  );
}

/**
 * Devuelve los 52 iconos vectoriales estándar ordenados alfabéticamente por su nombre descriptivo.
 */
export function buildSortedBuiltinIconEntries(): Array<{
  key: BuiltinIconKey;
  label: string;
}> {
  return [...BUILTIN_ICON_KEYS]
    .map((k) => ({ key: k, label: BUILTIN_ICON_LABELS[k] }))
    .sort((a, b) =>
      a.label.localeCompare(b.label, 'es', { sensitivity: 'base', numeric: true })
    );
}

export function getDeviceEffectiveTextColor(
  role: DeviceRole | string,
  textColorOverride?: string,
  roleTextColors?: Record<string, string>,
  customDeviceTypes?: CustomDeviceTypeDefinition[]
): string | undefined {
  if (textColorOverride && textColorOverride.trim().length > 0) {
    return textColorOverride.trim();
  }
  const fromRole = roleTextColors?.[role];
  if (fromRole && fromRole.trim().length > 0) {
    return fromRole.trim();
  }
  const userType = customDeviceTypes?.find((t) => t.key === role);
  return userType?.textColor;
}

export function resolveEffectiveDeviceIconSpec(
  role: DeviceRole | string,
  iconOverride?: string,
  roleDefaultIcons?: RoleIconMapping,
  customDeviceTypes?: CustomDeviceTypeDefinition[]
): string {
  if (iconOverride && iconOverride.trim().length > 0) {
    return iconOverride.trim();
  }
  const fromGlobalRole = roleDefaultIcons?.[role];
  if (fromGlobalRole && fromGlobalRole.trim().length > 0) {
    return fromGlobalRole.trim();
  }
  const userType = customDeviceTypes?.find((t) => t.key === role);
  if (userType) return userType.iconSpec;
  return (DEFAULT_ROLE_ICON_MAP as Record<string, string>)[role] ?? 'hard_drive';
}

export function renderIconBySpec(
  spec: string,
  sizeClass = 'h-4 w-4'
): React.ReactNode {
  if (spec.startsWith('data:image/')) {
    return (
      <img
        src={spec}
        alt="Icono de dispositivo"
        className={`${sizeClass} shrink-0 rounded object-contain`}
      />
    );
  }

  const key = spec as BuiltinIconKey;
  const cls = `${sizeClass} shrink-0`;

  switch (key) {
    // Red de Aeros: 3 pequeños aerogeneradores agrupados con sus 3 palas
    case 'wind_farm_net':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          {/* Aero izquierdo */}
          <path d="M6 11v9M4 20h4M6 10V6M6 10l3.2 2M6 10l-3.2 2" />
          {/* Aero central más alto */}
          <path d="M12 8v12M10 20h4M12 7V2.5M12 7l3.6 2.2M12 7L8.4 9.2" />
          {/* Aero derecho */}
          <path d="M18 11v9M16 20h4M18 10V6M18 10l3.2 2M18 10l-3.2 2" />
        </svg>
      );

    // Centro de Control (CC): edificio/sala de control con 3 pantallas panorámicas en arco, gráfica SCADA y antena superior
    case 'control_center_cc':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          {/* Señal / antena de telecontrol superior */}
          <path d="M12 2v2.5" />
          <path d="M9.2 3.2a4 4 0 0 1 5.6 0" />
          {/* Videowall de 3 monitores independientes + pupitre operador */}
          <rect x="2" y="6" width="5.5" height="6.5" rx="1" />
          <rect x="8.8" y="5.5" width="6.4" height="7" rx="1" />
          <rect x="16.5" y="6" width="5.5" height="6.5" rx="1" />
          <polyline points="10.2,10.3 11.6,8.4 12.8,9.6 14,7.6" />
          {/* Mesa / consola de operadores */}
          <path d="M3 16.5h18l-1.8 4.5H4.8L3 16.5z" />
          <line x1="9" y1="16.5" x2="9" y2="14" />
          <line x1="15" y1="16.5" x2="15" y2="14" />
        </svg>
      );

    // Avifauna: silueta limpia de ave en vuelo (estilo Twitter)
    case 'bird_avifauna':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={cls}
        >
          <path d="M22.46 6c-.77.35-1.6.58-2.46.69.88-.53 1.56-1.37 1.88-2.38-.83.5-1.75.85-2.72 1.05C18.37 4.5 17.26 4 16 4c-2.35 0-4.27 1.92-4.27 4.29 0 .34.04.67.11.98C8.28 9.09 5.11 7.38 3 4.79c-.37.63-.58 1.37-.58 2.15 0 1.49.75 2.81 1.91 3.56-.71 0-1.37-.2-1.95-.5v.03c0 2.08 1.48 3.82 3.44 4.21a4.22 4.22 0 0 1-1.93.07 4.28 4.28 0 0 0 4 2.98 8.521 8.521 0 0 1-5.33 1.84c-.34 0-.68-.02-1.02-.06C3.44 20.29 5.7 21 8.12 21 16 21 20.33 14.46 20.33 8.79c0-.19 0-.37-.01-.56.84-.6 1.56-1.36 2.14-2.23z" />
        </svg>
      );

    // Quirópteros: silueta simétrica de murciélago con alas extendidas (estilo Batman)
    case 'bat_chiroptera':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className={cls}
        >
          <path d="M12 6.5l-1.3-2.2-.7 2.4c-1.8-.3-3.7-1.2-6-2.7-.8 2.6-.7 5.2.3 7.8 1.6-.8 3.1-.5 4.2.9.9-.7 2-.5 3.5 1.8 1.5-2.3 2.6-2.5 3.5-1.8 1.1-1.4 2.6-1.7 4.2-.9 1-2.6 1.1-5.2.3-7.8-2.3 1.5-4.2 2.4-6 2.7l-.7-2.4L12 6.5z" />
        </svg>
      );

    // Subestación Eléctrica (SET): pórtico AT con aisladores + transformador de potencia con símbolo eléctrico
    case 'substation_set':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          {/* Pórtico superior y aisladores */}
          <path d="M3 6h18" />
          <path d="M6 3v3M12 3v3M18 3v3" />
          <path d="M5 6v14M19 6v14" />
          {/* Cuba del transformador central */}
          <rect x="7.5" y="10" width="9" height="10" rx="1.5" />
          <path d="M12.5 12.2l-2 2.8h2.6l-1.6 2.8" />
          <path d="M3 20h18" />
        </svg>
      );

    // Aerogenerador real: mástil vertical, base y buje con 3 palas a 120°
    case 'wind_turbine':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <path d="M12 10v11" />
          <path d="M8 21h8" />
          <circle cx="12" cy="9.5" r="1.4" fill="currentColor" />
          <path d="M12 8.1L12 2" />
          <path d="M13.2 10.3L18.8 13.8" />
          <path d="M10.8 10.3L5.2 13.8" />
        </svg>
      );

    // Placa solar fotovoltaica inclinada con rejilla de celdas y soporte inferior
    case 'solar_panel':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <polygon points="4,15 8,5 20,5 16,15" />
          <line x1="6" y1="10" x2="18" y2="10" />
          <line x1="12" y1="5" x2="8" y2="15" />
          <line x1="16" y1="5" x2="12" y2="15" />
          <path d="M11 15v5" />
          <path d="M7 20h8" />
        </svg>
      );

    // Muro de ladrillos para Firewall (cortafuegos clásico informático)
    case 'firewall_wall':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <line x1="3" y1="9.3" x2="21" y2="9.3" />
          <line x1="3" y1="14.7" x2="21" y2="14.7" />
          <line x1="9" y1="4" x2="9" y2="9.3" />
          <line x1="15" y1="4" x2="15" y2="9.3" />
          <line x1="12" y1="9.3" x2="12" y2="14.7" />
          <line x1="9" y1="14.7" x2="9" y2="20" />
          <line x1="15" y1="14.7" x2="15" y2="20" />
        </svg>
      );

    // Switch industrial multipuerto (distinto de Nodo/Malla: chasis horizontal con bocas RJ45 y flechas conmutación)
    case 'switch_net':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <rect x="2" y="7" width="20" height="10" rx="2" />
          <path d="M6 10h4l-1.5-1.5" />
          <path d="M18 14h-4l1.5 1.5" />
          <rect x="6" y="13.5" width="1.8" height="1.8" fill="currentColor" />
          <rect x="10" y="13.5" width="1.8" height="1.8" fill="currentColor" />
          <rect x="15" y="9.5" width="1.8" height="1.8" fill="currentColor" />
        </svg>
      );

    // Pequeño Switch compacto de escritorio / carril DIN con fila de bocas
    case 'switch_compact':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <rect x="3" y="8" width="18" height="8" rx="2" />
          <line x1="7" y1="12" x2="7.01" y2="12" strokeWidth="2.6" />
          <line x1="10.5" y1="12" x2="10.51" y2="12" strokeWidth="2.6" />
          <line x1="14" y1="12" x2="14.01" y2="12" strokeWidth="2.6" />
          <line x1="17.5" y1="12" x2="17.51" y2="12" strokeWidth="2.6" />
        </svg>
      );

    // Pequeño Router circular con 4 flechas de encaminamiento IP
    case 'router_mini':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 6v4m0 0l-2-2m2 2l2-2" />
          <path d="M12 18v-4m0 0l-2 2m2-2l2 2" />
          <path d="M6 12h4m0 0l-2-2m2 2l-2 2" />
          <path d="M18 12h-4m0 0l2-2m-2 2l2 2" />
        </svg>
      );

    // Patch Panel / Repartidor RJ45
    case 'patch_panel':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <rect x="2" y="8" width="20" height="8" rx="1.5" />
          <rect x="5" y="10.5" width="2.5" height="3" />
          <rect x="9.2" y="10.5" width="2.5" height="3" />
          <rect x="13.4" y="10.5" width="2.5" height="3" />
          <rect x="17.5" y="10.5" width="1.8" height="3" />
        </svg>
      );

    // Armario Rack IT vertical
    case 'rack_cabinet':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <line x1="8" y1="7" x2="16" y2="7" />
          <line x1="8" y1="11" x2="16" y2="11" />
          <line x1="8" y1="15" x2="16" y2="15" />
        </svg>
      );

    // PC Torre de sobremesa
    case 'desktop_tower':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
        >
          <rect x="7" y="3" width="10" height="18" rx="2" />
          <line x1="10" y1="7" x2="14" y2="7" />
          <circle cx="12" cy="16" r="1" fill="currentColor" />
        </svg>
      );

    case 'solar_tracker':
      return <Compass className={cls} />;
    case 'hydro_dam':
      return <Waves className={cls} />;

    // Contenedor de almacenamiento BESS (módulos de baterías en contenedor, distinto de SAI/UPS)
    case 'bess_battery':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="2" y="6" width="20" height="13" rx="2" />
          <line x1="6" y1="6" x2="6" y2="4" />
          <line x1="18" y1="6" x2="18" y2="4" />
          <line x1="9" y1="6" x2="9" y2="19" />
          <line x1="15" y1="6" x2="15" y2="19" />
          <path d="M5.5 11v3M4 12.5h3" />
          <path d="M11 12.5h2" />
          <path d="M17.5 11v3M16 12.5h3" />
        </svg>
      );

    case 'ups_power':
      return <BatteryCharging className={cls} />;

    case 'thermosolar_sun':
      return <SunMedium className={cls} />;

    // Inversor de Potencia DC (=) -> AC (~), claramente distinto del rayo eléctrico general (`zap`)
    case 'power_inverter':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="3" width="18" height="18" rx="2.5" />
          <line x1="5.5" y1="18.5" x2="18.5" y2="5.5" />
          {/* Símbolo DC arriba izquierda */}
          <line x1="6" y1="7.5" x2="10.5" y2="7.5" />
          <line x1="6" y1="10" x2="7.5" y2="10" />
          <line x1="9" y1="10" x2="10.5" y2="10" />
          {/* Símbolo onda senoidal AC abajo derecha */}
          <path d="M13 15.8c.8-1.4 1.8-1.4 2.5 0s1.7 1.4 2.5 0" />
        </svg>
      );

    case 'zap':
      return <Zap className={cls} />;

    // Torre / Estación Meteorológica con mástil, cazoletas de anemómetro y veleta (distinto de Clima `cloud_sun`)
    case 'meteo_station':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <line x1="12" y1="4" x2="12" y2="21" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="6" y1="8" x2="18" y2="8" />
          <circle cx="5" cy="8" r="1.5" />
          <circle cx="19" cy="8" r="1.5" />
          <path d="M12 13h5l-1.5-1.5M17 13l-1.5 1.5" />
        </svg>
      );

    case 'cloud_sun':
      return <CloudSun className={cls} />;
    case 'router':
      return <Router className={cls} />;
    case 'network':
      return <Network className={cls} />;
    case 'shield':
      return <Shield className={cls} />;
    case 'wifi_ap':
      return <Wifi className={cls} />;
    case 'fiber_optic':
      return <Spline className={cls} />;

    // Antena Parabólica / VSAT
    case 'radio':
      return <Radio className={cls} />;

    // Remota Telecontrol (RTU): equipo electrónico con pulso de telemetría y bornas (distinto de `radio`)
    case 'rtu_remote':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="6" width="18" height="14" rx="2" />
          <path d="M7 6V3M17 6V3" />
          <polyline points="6,13 9,13 10.8,9.8 13.2,16.2 15,13 18,13" />
        </svg>
      );

    case 'radio_tower':
      return <RadioTower className={cls} />;
    case 'cloud_wan':
      return <Cloud className={cls} />;
    case 'vpn_lock':
      return <Lock className={cls} />;
    case 'activity':
      return <Activity className={cls} />;

    case 'lon_switch':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="2.5" y="4" width="19" height="16" rx="2" />
          <line x1="2.5" y1="9" x2="21.5" y2="9" />
          <rect x="4.5" y="11" width="2.5" height="3" rx="0.4" />
          <rect x="8.5" y="11" width="2.5" height="3" rx="0.4" />
          <rect x="13" y="11" width="2.5" height="3" rx="0.4" />
          <rect x="17" y="11" width="2.5" height="3" rx="0.4" />
          <rect x="6.5" y="15.5" width="2.5" height="2.6" rx="0.4" />
          <rect x="11" y="15.5" width="2.5" height="2.6" rx="0.4" />
          <rect x="15" y="15.5" width="2.5" height="2.6" rx="0.4" />
          <circle cx="6" cy="6.5" r="0.8" fill="currentColor" />
          <circle cx="9.5" cy="6.5" r="0.8" fill="currentColor" />
          <path d="M14 6.5h4.5" />
        </svg>
      );

    case 'lon_ilon':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <path d="M7.5 3v2.5h9V3" />
          <circle cx="9" cy="9" r="0.8" fill="currentColor" />
          <circle cx="12" cy="9" r="0.8" fill="currentColor" />
          <circle cx="15" cy="9" r="0.8" fill="currentColor" />
          <rect x="8.5" y="12.5" width="7" height="5" rx="0.8" />
          <path d="M10.5 12.5v2M13.5 12.5v2" />
        </svg>
      );

    case 'lon_router':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="4" width="18" height="16" rx="2.2" />
          <path d="M7 9.5h10M14.5 7.5l2.5 2-2.5 2M9.5 11.5L7 9.5l2.5-2" />
          <circle cx="6" cy="15.8" r="1.1" />
          <circle cx="9.6" cy="15.8" r="1.1" />
          <circle cx="13.2" cy="15.8" r="1.1" />
          <circle cx="16.8" cy="15.8" r="1.1" />
          <line x1="6" y1="4" x2="6" y2="2.3" />
          <line x1="12" y1="4" x2="12" y2="2.3" />
          <line x1="18" y1="4" x2="18" y2="2.3" />
        </svg>
      );

    case 'lon_smartserver':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="2.5" y="5" width="19" height="14" rx="2.2" />
          <rect x="5" y="8" width="6" height="4" rx="0.7" />
          <circle cx="15" cy="9" r="0.8" fill="currentColor" />
          <circle cx="18" cy="9" r="0.8" fill="currentColor" />
          <rect x="4.5" y="14.2" width="2.4" height="2.6" rx="0.4" />
          <rect x="8.2" y="14.2" width="2.4" height="2.6" rx="0.4" />
          <rect x="11.9" y="14.2" width="2.4" height="2.6" rx="0.4" />
          <rect x="15.6" y="14.2" width="3.4" height="2.6" rx="0.4" />
          <line x1="6" y1="5" x2="6" y2="3.2" />
          <line x1="10" y1="5" x2="10" y2="3.2" />
        </svg>
      );

    case 'lon_u60':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="1.8" y="9.5" width="3.8" height="5" rx="0.6" />
          <line x1="5.6" y1="12" x2="8.5" y2="12" />
          <rect x="8.5" y="6.5" width="10.5" height="11" rx="2" />
          <circle cx="12" cy="10.5" r="0.8" fill="currentColor" />
          <circle cx="15.5" cy="10.5" r="0.8" fill="currentColor" />
          <path d="M11 14.2h5.5" />
          <path d="M19 10.2h3M19 13.8h3" />
        </svg>
      );

    case 'embedded_server_box':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <path d="M4 7V5m3 2V5m3 2V5m3 2V5m3 2V5m3 2V5" />
          <rect x="2.5" y="7" width="19" height="12" rx="2" />
          <rect x="5" y="10.5" width="3" height="3" rx="0.5" />
          <rect x="9.5" y="10.5" width="3" height="3" rx="0.5" />
          <rect x="14" y="10.5" width="3" height="3" rx="0.5" />
          <circle cx="19" cy="11" r="0.8" fill="currentColor" />
          <circle cx="19" cy="14" r="0.8" fill="currentColor" />
          <line x1="5" y1="16.2" x2="15" y2="16.2" />
        </svg>
      );

    case 'embedded_switch_pcb':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="2" />
          <rect x="4.5" y="8.5" width="2.6" height="2.8" rx="0.4" />
          <rect x="8.3" y="8.5" width="2.6" height="2.8" rx="0.4" />
          <rect x="12.1" y="8.5" width="2.6" height="2.8" rx="0.4" />
          <rect x="15.9" y="8.5" width="2.6" height="2.8" rx="0.4" />
          <rect x="4.5" y="13.2" width="2.6" height="2.8" rx="0.4" />
          <rect x="8.3" y="13.2" width="2.6" height="2.8" rx="0.4" />
          <rect x="12.1" y="13.2" width="2.6" height="2.8" rx="0.4" />
          <circle cx="17.5" cy="14.6" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'server':
      return <Server className={cls} />;

    // Cabina NAS / RAID multibahía vertical (distinta de `hard_drive`)
    case 'nas_storage':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <rect x="6.5" y="7.5" width="3.5" height="9" rx="0.8" />
          <rect x="14" y="7.5" width="3.5" height="9" rx="0.8" />
          <circle cx="8.25" cy="10" r="0.6" fill="currentColor" />
          <circle cx="15.75" cy="10" r="0.6" fill="currentColor" />
        </svg>
      );

    case 'db_server':
      return <Database className={cls} />;

    // Tarjeta Gestión Remota iRMC / iLO: placa electrónica con microchip y puerto RJ45 OOB (100% distinta de BBDD!)
    case 'bmc_chip':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <rect x="6.5" y="8.5" width="6" height="7" rx="1" />
          <line x1="8" y1="5" x2="8" y2="3.5" />
          <line x1="11" y1="5" x2="11" y2="3.5" />
          <line x1="8" y1="20.5" x2="8" y2="19" />
          <line x1="11" y1="20.5" x2="11" y2="19" />
          {/* Boca RJ45 dedicada de gestión derecha */}
          <rect x="15" y="9.5" width="3.5" height="5" rx="0.6" />
        </svg>
      );

    case 'layers':
      return <Layers className={cls} />;

    // Conjunto Agrupado Contraído: tarjetas apiladas desplazadas (distinto de Hipervisor `layers`)
    case 'cluster_stack':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="9" width="13" height="11" rx="2" />
          <path d="M7 9V6.5A1.5 1.5 0 0 1 8.5 5H19a2 2 0 0 1 2 2v8.5a1.5 1.5 0 0 1-1.5 1.5H16" />
          <path d="M7.5 14.5h4M9.5 12.5v4" />
        </svg>
      );

    case 'vm_box':
      return <Box className={cls} />;
    case 'monitor':
      return <Monitor className={cls} />;
    case 'laptop_pc':
      return <Laptop className={cls} />;
    case 'terminal_cli':
      return <Terminal className={cls} />;
    case 'ucs_bay':
      return <Sliders className={cls} />;

    // Autómata Programable (PLC): módulo carril DIN con regleta de bornas superior e inferior (distinto de `cpu` PPC)
    case 'plc_cpu':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="4" y="3" width="16" height="18" rx="2" />
          <line x1="4" y1="7" x2="20" y2="7" />
          <line x1="4" y1="17" x2="20" y2="17" />
          <circle cx="8" cy="5" r="0.7" fill="currentColor" />
          <circle cx="12" cy="5" r="0.7" fill="currentColor" />
          <circle cx="16" cy="5" r="0.7" fill="currentColor" />
          <circle cx="8" cy="19" r="0.7" fill="currentColor" />
          <circle cx="12" cy="19" r="0.7" fill="currentColor" />
          <circle cx="16" cy="19" r="0.7" fill="currentColor" />
          <rect x="7.5" y="10" width="9" height="4" rx="0.8" />
        </svg>
      );

    case 'cpu':
      return <Cpu className={cls} />;
    case 'gauge':
      return <Gauge className={cls} />;
    case 'cctv_cam':
      return <Camera className={cls} />;
    case 'printer_dev':
      return <Printer className={cls} />;
    case 'wrench':
      return <Wrench className={cls} />;
    case 'hard_drive':
    default:
      return <HardDrive className={cls} />;
  }
}

export async function readAndResizeIconImageFile(
  file: File,
  maxDim = 96
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido (PNG, SVG, JPG o WebP).');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('La imagen supera 2 MB. Usa un icono ligero.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/svg+xml' && rawDataUrl.length < 32000) {
    return rawDataUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(16, Math.round(img.width * scale));
        const h = Math.max(16, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

interface DeviceIconBadgeProps {
  role: DeviceRole | string;
  iconOverride?: string;
  roleDefaultIcons?: RoleIconMapping;
  customDeviceTypes?: CustomDeviceTypeDefinition[];
  accentColor?: string;
  size?: 'sm' | 'md';
}

export const DeviceIconBadge: React.FC<DeviceIconBadgeProps> = ({
  role,
  iconOverride,
  roleDefaultIcons,
  customDeviceTypes,
  accentColor = '#10b981',
  size = 'md',
}) => {
  const spec = resolveEffectiveDeviceIconSpec(
    role,
    iconOverride,
    roleDefaultIcons,
    customDeviceTypes
  );
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const padClass = size === 'sm' ? 'p-1' : 'p-1.5';

  return (
    <span
      style={{
        backgroundColor: `${accentColor}20`,
        color: accentColor,
      }}
      className={`inline-flex items-center justify-center rounded-lg ${padClass}`}
    >
      {renderIconBySpec(spec, iconSize)}
    </span>
  );
};

export function getInstallationTypeIconSpec(type: InstallationType): BuiltinIconKey {
  switch (type) {
    case 'wind':
      return 'wind_turbine';
    case 'pv':
      return 'solar_panel';
    case 'thermosolar':
      return 'thermosolar_sun';
    case 'substation':
      return 'substation_set';
    case 'control_center':
      return 'control_center_cc';
    case 'bess':
      return 'bess_battery';
    case 'hydro':
      return 'hydro_dam';
    case 'other':
    default:
      return 'network';
  }
}

export const WindTurbineIcon: React.FC<{ className?: string }> = ({
  className = 'h-4 w-4',
}) => <>{renderIconBySpec('wind_turbine', className)}</>;

export const InstallationTypeBadge: React.FC<{
  type: InstallationType;
  typeColors?: Partial<Record<InstallationType, string>>;
  showCode?: boolean;
}> = ({ type, typeColors, showCode = false }) => {
  const iconSpec = getInstallationTypeIconSpec(type);
  const code = INSTALLATION_TYPE_CODES[type];
  const colorHex =
    typeColors?.[type] ?? DEFAULT_INSTALLATION_TYPE_COLORS[type] ?? '#10b981';

  return (
    <span
      title={INSTALLATION_TYPE_LABELS[type]}
      style={{
        backgroundColor: `${colorHex}20`,
        borderColor: `${colorHex}55`,
        color: colorHex,
      }}
      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border p-2 text-xs font-bold"
    >
      {renderIconBySpec(iconSpec, 'h-4 w-4')}
      {showCode && <span className="font-mono text-[11px]">{code}</span>}
    </span>
  );
};
