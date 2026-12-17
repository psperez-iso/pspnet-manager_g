import React from 'react';
import {
  DEFAULT_REALISTIC_ROLE_ICONS,
  REALISTIC_ICON_KEYS,
  REALISTIC_ICON_LABELS,
  type DeviceRole,
  type RealisticIconKey,
} from '../../domain/models/catalogs';
import type {
  CustomRealisticIconDefinition,
  RoleIconMapping,
} from '../../domain/models/entities';
import { TechnologistLogoIllustration } from './TechnologistLogoIcons';

export function mapStandardIconToDefaultRealisticKey(
  standardSpec: string
): RealisticIconKey {
  const map: Record<string, RealisticIconKey> = {
    wind_turbine: 'real_wind_turbine_3d',
    wind_farm_net: 'real_wind_park_3d',
    bird_avifauna: 'real_avifauna_cam',
    bat_chiroptera: 'real_chiroptera_mic',
    solar_panel: 'real_solar_tracker',
    solar_tracker: 'real_solar_tracker',
    substation_set: 'real_substation_3d',
    power_inverter: 'real_solar_inverter',
    meteo_station: 'real_weather_mast',
    switch_net: 'real_switch_rack',
    switch_compact: 'real_switch_din',
    router: 'real_wifi_router',
    router_mini: 'real_router_box',
    firewall_wall: 'real_firewall_brick',
    shield: 'real_firewall_appliance',
    patch_panel: 'real_patch_panel',
    wifi_ap: 'real_wifi_router',
    fiber_optic: 'real_fiber_panel',
    radio: 'real_parabolic_dish',
    radio_tower: 'real_radio_tower',
    cloud_wan: 'real_cloud_wan',
    vpn_lock: 'real_vpn_gateway',
    activity: 'real_nport_converter',
    server: 'real_rack_fujitsu',
    rack_cabinet: 'real_rack_cabinet',
    nas_storage: 'real_nas_storage',
    db_server: 'real_db_historian',
    layers: 'real_hypervisor_host',
    vm_box: 'real_vm_instance',
    bmc_chip: 'real_irmc_card',
    monitor: 'real_scada_dual',
    laptop_pc: 'real_laptop_pro',
    desktop_tower: 'real_workstation_pc',
    terminal_cli: 'real_terminal_console',
    ucs_bay: 'real_ucs_bay',
    rtu_remote: 'real_rtu_pc',
    plc_cpu: 'real_plc_controller',
    cpu: 'real_ppc_controller',
    gauge: 'real_meter_panel',
    ups_power: 'real_ups_horizontal',
    cctv_cam: 'real_cctv_camera',
    wrench: 'real_technologist_unit',
    cluster_stack: 'real_cluster_stack',
  };
  return map[standardSpec] ?? 'real_other_gray';
}

export function resolveRealisticIconSpec(
  role: DeviceRole | string,
  realisticRoleIcons?: RoleIconMapping,
  realisticCatalogCustomImages?: Record<string, string>,
  customRealisticIcons?: CustomRealisticIconDefinition[],
  deviceRealisticOverride?: string
): string {
  const rawSpec =
    (deviceRealisticOverride && deviceRealisticOverride.trim()) ||
    realisticRoleIcons?.[role] ||
    (role in DEFAULT_REALISTIC_ROLE_ICONS
      ? DEFAULT_REALISTIC_ROLE_ICONS[role as DeviceRole]
      : 'real_other_gray');

  if (rawSpec.startsWith('data:image/')) {
    return rawSpec;
  }
  if (realisticCatalogCustomImages?.[rawSpec]) {
    return realisticCatalogCustomImages[rawSpec];
  }
  const customDef = customRealisticIcons?.find((c) => c.key === rawSpec);
  if (customDef) {
    return customDef.imageDataUrl;
  }
  return rawSpec;
}

export interface SortedRealisticCatalogItem {
  key: string;
  label: string;
  previewSpec: string;
  isCustom: boolean;
}

/**
 * Devuelve todos los iconos realistas del sistema (52 integrados + añadidos manualmente)
 * ordenados alfabéticamente por su nombre visible actual.
 */
export function buildSortedRealisticCatalogEntries(
  customLabels?: Record<string, string>,
  customImages?: Record<string, string>,
  customRealisticIcons?: CustomRealisticIconDefinition[],
  removedDefaultRealisticIconKeys?: string[]
): SortedRealisticCatalogItem[] {
  const removedSet = new Set(removedDefaultRealisticIconKeys ?? []);
  const list: SortedRealisticCatalogItem[] = REALISTIC_ICON_KEYS.filter(
    (rKey) => !removedSet.has(rKey)
  ).map((rKey) => ({
    key: rKey,
    label: getRealisticCatalogDisplayLabel(rKey, customLabels, customRealisticIcons),
    previewSpec: customImages?.[rKey] ?? rKey,
    isCustom: false,
  }));

  for (const cIcon of customRealisticIcons ?? []) {
    list.push({
      key: cIcon.key,
      label: cIcon.label,
      previewSpec: cIcon.imageDataUrl,
      isCustom: true,
    });
  }

  return list.sort((a, b) =>
    a.label.localeCompare(b.label, 'es', { sensitivity: 'base', numeric: true })
  );
}

export function getRealisticCatalogDisplayLabel(
  iconKey: string,
  customLabels?: Record<string, string>,
  customRealisticIcons?: CustomRealisticIconDefinition[]
): string {
  if (customLabels?.[iconKey]) return customLabels[iconKey];
  const foundCustom = customRealisticIcons?.find((c) => c.key === iconKey);
  if (foundCustom) return foundCustom.label;
  if (iconKey in REALISTIC_ICON_LABELS) {
    return REALISTIC_ICON_LABELS[iconKey as RealisticIconKey];
  }
  return iconKey;
}

function renderRackChassis(
  topColor: string,
  frontColor: string,
  accentColor: string,
  brandTag: string
) {
  return (
    <svg viewBox="0 0 92 46" className="h-full w-full drop-shadow-md">
      <polygon points="8,14 20,6 84,6 76,14" fill={topColor} />
      <rect x="6" y="14" width="76" height="24" rx="2.5" fill={frontColor} stroke="#0f172a" strokeWidth="1.2" />
      <polygon points="82,14 88,6 88,29 82,38" fill="#0f172a" />
      <rect x="2" y="15" width="4" height="22" rx="1" fill="#94a3b8" />
      <rect x="82" y="15" width="4" height="22" rx="1" fill="#64748b" />
      {[11, 24, 37, 50].map((bx) => (
        <g key={bx}>
          <rect x={bx} y="18" width="11" height="15" rx="1" fill="#090e15" stroke="#334155" strokeWidth="0.8" />
          <rect x={bx + 1.5} y="20" width="8" height="2" rx="0.6" fill={accentColor} />
          <circle cx={bx + 9} cy="30" r="1.1" fill="#22c55e" />
        </g>
      ))}
      <rect x="64" y="18" width="15" height="7" rx="1.2" fill={accentColor} />
      <text x="71.5" y="23.3" textAnchor="middle" fontSize="4.6" fontWeight="bold" fontFamily="sans-serif" fill="#ffffff">
        {brandTag}
      </text>
      <circle cx="67" cy="30" r="1.6" fill="#22c55e" />
      <circle cx="73" cy="30" r="1.6" fill="#38bdf8" />
    </svg>
  );
}

export const RealisticDeviceIllustration: React.FC<{
  spec: string;
  className?: string;
}> = ({ spec, className = 'h-14 w-16' }) => {
  if (spec.startsWith('tlogo_') || spec.startsWith('custom_tlogo_') || spec.startsWith('plaque::') || spec.startsWith('logo3d::') || spec.startsWith('official::')) {
    return <TechnologistLogoIllustration spec={spec} className={className} />;
  }
  if (spec.startsWith('data:image/')) {
    return (
      <img
        src={spec}
        alt=""
        className={`${className} object-contain select-none drop-shadow-md`}
        draggable={false}
      />
    );
  }

  const key = spec as RealisticIconKey;

  switch (key) {
    case 'real_router_box':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 52" className="h-full w-full drop-shadow-md">
            <polygon points="8,22 20,11 68,11 80,22" fill="#e2e8f0" />
            <rect x="8" y="22" width="72" height="18" rx="3.5" fill="#2563eb" stroke="#1e40af" strokeWidth="1.3" />
            <rect x="13" y="26" width="48" height="9" rx="2" fill="#0f172a" />
            {[18, 25, 32, 39, 46, 53].map((cx, idx) => (
              <circle key={cx} cx={cx} cy="30.5" r="1.6" fill={idx < 2 ? '#22c55e' : '#facc15'} />
            ))}
            <rect x="65" y="27" width="9" height="7" rx="1" fill="#94a3b8" />
          </svg>
        </div>
      );

    case 'real_router_enterprise':
      return (
        <div className={className}>
          <svg viewBox="0 0 92 50" className="h-full w-full drop-shadow-md">
            <polygon points="8,16 18,7 84,7 78,16" fill="#475569" />
            <rect x="6" y="16" width="76" height="24" rx="3" fill="#0f172a" stroke="#0284c7" strokeWidth="1.4" />
            <path d="M16,28 H34 M25,21 V35 M19,23 L31,33 M31,23 L19,33" stroke="#38bdf8" strokeWidth="1.6" />
            {[42, 50, 58, 66].map((x) => (
              <rect key={x} x={x} y="22" width="6" height="11" rx="1" fill="#1e293b" stroke="#38bdf8" strokeWidth="0.8" />
            ))}
            <circle cx="76" cy="24" r="2" fill="#22c55e" />
            <circle cx="76" cy="31" r="2" fill="#eab308" />
          </svg>
        </div>
      );

    case 'real_wifi_router':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 68" className="h-full w-full drop-shadow-md">
            <path d="M20,40 L17,8" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M64,40 L67,8" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="17" cy="8" r="2" fill="#0ea5e9" />
            <circle cx="67" cy="8" r="2" fill="#0ea5e9" />
            <polygon points="10,42 20,33 64,33 74,42" fill="#cbd5e1" />
            <rect x="10" y="42" width="64" height="17" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="1.4" />
            <rect x="15" y="46" width="54" height="8" rx="2" fill="#0f172a" />
            {[21, 28, 35, 42, 49].map((cx, i) => (
              <circle key={cx} cx={cx} cy="50" r="1.7" fill={i === 0 ? '#22c55e' : '#eab308'} />
            ))}
            <rect x="57" y="48" width="8" height="4" rx="1" fill="#38bdf8" />
          </svg>
        </div>
      );

    case 'real_4g_industrial':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 72" className="h-full w-full drop-shadow-md">
            <path d="M28,18 V5 M44,18 V5" stroke="#1e293b" strokeWidth="3.2" strokeLinecap="round" />
            <rect x="20" y="18" width="32" height="46" rx="3" fill="#1e3a8a" stroke="#60a5fa" strokeWidth="1.4" />
            <text x="36" y="30" textAnchor="middle" fontSize="7" fontWeight="bold" fill="#93c5fd">4G/5G</text>
            <rect x="26" y="36" width="8" height="10" rx="1" fill="#0f172a" />
            <rect x="38" y="36" width="8" height="10" rx="1" fill="#0f172a" />
            <circle cx="28" cy="54" r="2" fill="#22c55e" />
            <circle cx="36" cy="54" r="2" fill="#22c55e" />
            <circle cx="44" cy="54" r="2" fill="#facc15" />
          </svg>
        </div>
      );

    case 'real_firewall_brick':
      return (
        <div className={className}>
          <svg viewBox="0 0 80 64" className="h-full w-full drop-shadow-md">
            <polygon points="8,18 22,8 74,8 60,18" fill="#d97706" />
            <polygon points="60,18 74,8 74,50 60,60" fill="#78350f" />
            <rect x="8" y="18" width="52" height="42" rx="2" fill="#b45309" stroke="#78350f" strokeWidth="1.2" />
            <path
              d="M8,28 H60 M8,38 H60 M8,48 H60 M24,18 V28 M42,18 V28 M16,28 V38 M34,28 V38 M50,28 V38 M24,38 V48 M42,38 V48 M16,48 V60 M34,48 V60 M50,48 V60"
              stroke="#fcd34d"
              strokeOpacity="0.45"
              strokeWidth="1.2"
            />
            <circle cx="52" cy="23" r="2.2" fill="#22c55e" />
          </svg>
        </div>
      );

    case 'real_firewall_appliance':
      return (
        <div className={className}>
          <svg viewBox="0 0 92 48" className="h-full w-full drop-shadow-md">
            <polygon points="8,15 18,7 84,7 78,15" fill="#f87171" />
            <rect x="6" y="15" width="76" height="23" rx="3" fill="#b91c1c" stroke="#7f1d1d" strokeWidth="1.4" />
            <rect x="12" y="20" width="18" height="12" rx="1.5" fill="#fef2f2" />
            <path d="M21,22 L26,24 V28 C26,30 21,31 21,31 C21,31 16,30 16,28 V24 Z" fill="#dc2626" />
            {[36, 44, 52, 60, 68].map((x) => (
              <rect key={x} x={x} y="22" width="5.5" height="9" rx="0.8" fill="#0f172a" />
            ))}
          </svg>
        </div>
      );

    case 'real_switch_rack':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 48" className="h-full w-full drop-shadow-md">
            <polygon points="6,16 18,7 90,7 82,16" fill="#3b82f6" />
            <rect x="6" y="16" width="78" height="22" rx="3" fill="#1d4ed8" stroke="#1e3a8a" strokeWidth="1.4" />
            <polygon points="84,16 90,7 90,28 84,38" fill="#1e3a8a" />
            <rect x="12" y="21" width="54" height="11" rx="1.5" fill="#0f172a" />
            {[16, 23, 30, 37, 44, 51, 58].map((x) => (
              <g key={x}>
                <rect x={x} y="23.5" width="5" height="6" rx="0.8" fill="#475569" />
                <circle cx={x + 2.5} cy="19" r="1.2" fill="#22c55e" />
              </g>
            ))}
            <rect x="71" y="22" width="8" height="9" rx="1" fill="#0284c7" stroke="#bae6fd" strokeWidth="0.9" />
          </svg>
        </div>
      );

    case 'real_switch_din':
      return (
        <div className={className}>
          <svg viewBox="0 0 68 72" className="h-full w-full drop-shadow-md">
            <polygon points="18,12 27,6 55,6 48,12" fill="#64748b" />
            <rect x="18" y="12" width="32" height="52" rx="3" fill="#1e293b" stroke="#0ea5e9" strokeWidth="1.4" />
            {[20, 30, 40, 50].map((y) => (
              <g key={y}>
                <rect x="24" y={y} width="10" height="7" rx="1" fill="#090e15" stroke="#475569" strokeWidth="0.8" />
                <circle cx="41" cy={y + 3.5} r="1.8" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_Switch_poe':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 48" className="h-full w-full drop-shadow-md">
            <polygon points="6,16 16,8 88,8 82,16" fill="#0d9488" />
            <rect x="6" y="16" width="78" height="22" rx="3" fill="#115e59" stroke="#2dd4bf" strokeWidth="1.3" />
            {[14, 24, 34, 44, 54, 64].map((x) => (
              <rect key={x} x={x} y="22" width="7" height="10" rx="1" fill="#042f2e" stroke="#5eead4" strokeWidth="0.9" />
            ))}
            <circle cx="77" cy="27" r="2.5" fill="#22c55e" />
          </svg>
        </div>
      );

    case 'real_patch_panel':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 44" className="h-full w-full drop-shadow-md">
            <rect x="4" y="12" width="88" height="20" rx="2" fill="#1e293b" stroke="#64748b" strokeWidth="1.3" />
            {[12, 19, 26, 33, 40, 47, 54, 61, 68, 75, 82].map((x, idx) => (
              <g key={x}>
                <rect x={x} y="15" width="4.5" height="3" fill="#e2e8f0" />
                <rect x={x} y="20" width="4.5" height="8" rx="0.6" fill={idx % 3 === 0 ? '#2563eb' : '#0f172a'} />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_fiber_panel':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 52" className="h-full w-full drop-shadow-md">
            <polygon points="6,14 16,7 88,7 82,14" fill="#475569" />
            <rect x="6" y="14" width="78" height="22" rx="2.5" fill="#0f172a" stroke="#ec4899" strokeWidth="1.3" />
            {[14, 23, 32, 41, 50, 59, 68].map((x, i) => (
              <g key={x}>
                <rect x={x} y="20" width="6" height="8" rx="1" fill={i < 4 ? '#06b6d4' : '#22c55e'} />
                <path
                  d={`M ${x + 3},28 Q ${x + 3},44 ${x + 10},46`}
                  stroke={i % 2 === 0 ? '#facc15' : '#ec4899'}
                  strokeWidth="2"
                  fill="none"
                />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_nport_converter':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 54" className="h-full w-full drop-shadow-md">
            <polygon points="10,18 20,10 66,10 74,18" fill="#64748b" />
            <rect x="10" y="18" width="64" height="24" rx="3" fill="#0f766e" stroke="#2dd4bf" strokeWidth="1.2" />
            <polygon points="18,25 34,25 31,34 21,34" fill="#cbd5e1" stroke="#0f172a" strokeWidth="1" />
            <rect x="42" y="24" width="12" height="11" rx="1.5" fill="#0f172a" />
            <circle cx="62" cy="26" r="2" fill="#22c55e" />
            <circle cx="62" cy="33" r="2" fill="#facc15" />
          </svg>
        </div>
      );

    case 'real_media_converter':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 54" className="h-full w-full drop-shadow-md">
            <polygon points="12,18 22,10 64,10 72,18" fill="#94a3b8" />
            <rect x="12" y="18" width="60" height="24" rx="3" fill="#334155" stroke="#f472b6" strokeWidth="1.3" />
            <rect x="19" y="24" width="11" height="11" rx="1" fill="#ec4899" />
            <rect x="36" y="24" width="12" height="11" rx="1" fill="#0f172a" />
            <circle cx="58" cy="26" r="2" fill="#22c55e" />
            <circle cx="58" cy="34" r="2" fill="#ec4899" />
          </svg>
        </div>
      );

    case 'real_vpn_gateway':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 56" className="h-full w-full drop-shadow-md">
            <rect x="10" y="18" width="64" height="26" rx="4" fill="#1e1b4b" stroke="#818cf8" strokeWidth="1.4" />
            <rect x="35" y="26" width="14" height="11" rx="2" fill="#f59e0b" />
            <path d="M38,26 V22 C38,19 46,19 46,22 V26" stroke="#fbbf24" strokeWidth="2.2" fill="none" />
            <circle cx="20" cy="31" r="2.2" fill="#22c55e" />
            <circle cx="64" cy="31" r="2.2" fill="#38bdf8" />
          </svg>
        </div>
      );

    case 'real_server_towers':
      return (
        <div className={className}>
          <svg viewBox="0 0 80 74" className="h-full w-full drop-shadow-md">
            {[10, 42].map((x) => (
              <g key={x}>
                <polygon points={`${x},14 ${x + 7},7 ${x + 31},7 ${x + 26},14`} fill="#334155" />
                <rect x={x} y="14" width="26" height="52" rx="2.5" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />
                {[22, 33, 44, 55].map((y) => (
                  <g key={y}>
                    <line x1={x + 3} y1={y} x2={x + 23} y2={y} stroke="#1e293b" strokeWidth="2" />
                    <rect x={x + 15} y={y - 2.5} width="7" height="2" rx="1" fill="#38bdf8" />
                  </g>
                ))}
                <circle cx={x + 6} cy="19" r="1.8" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_rack_fujitsu':
      return <div className={className}>{renderRackChassis('#cbd5e1', '#334155', '#10b981', 'FJ')}</div>;
    case 'real_rack_ibm':
      return <div className={className}>{renderRackChassis('#475569', '#0f172a', '#2563eb', 'IBM')}</div>;
    case 'real_rack_hp':
      return <div className={className}>{renderRackChassis('#e2e8f0', '#475569', '#06b6d4', 'HPE')}</div>;
    case 'real_rack_dell':
      return <div className={className}>{renderRackChassis('#64748b', '#1e293b', '#0284c7', 'DELL')}</div>;

    case 'real_rack_cabinet':
      return (
        <div className={className}>
          <svg viewBox="0 0 68 76" className="h-full w-full drop-shadow-md">
            <rect x="14" y="6" width="40" height="64" rx="3" fill="#0f172a" stroke="#64748b" strokeWidth="1.6" />
            {[13, 24, 35, 46, 57].map((y, idx) => (
              <g key={y}>
                <rect x="19" y={y} width="30" height="8" rx="1" fill="#1e293b" stroke="#334155" strokeWidth="0.8" />
                <circle cx="23" cy={y + 4} r="1.4" fill={idx === 0 ? '#38bdf8' : '#22c55e'} />
                <rect x="38" y={y + 2.5} width="8" height="3" rx="0.8" fill="#0284c7" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_nas_storage':
      return (
        <div className={className}>
          <svg viewBox="0 0 76 64" className="h-full w-full drop-shadow-md">
            <polygon points="12,16 22,8 64,8 66,16" fill="#475569" />
            <rect x="12" y="16" width="52" height="40" rx="4" fill="#1e293b" stroke="#64748b" strokeWidth="1.4" />
            {[18, 29, 40, 51].map((x) => (
              <g key={x}>
                <rect x={x} y="22" width="8" height="28" rx="1.2" fill="#090e15" stroke="#334155" strokeWidth="0.9" />
                <circle cx={x + 4} cy="26" r="1.4" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_db_historian':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 72" className="h-full w-full drop-shadow-md">
            {[44, 29, 14].map((y) => (
              <g key={y}>
                <path d={`M16,${y} V${y + 12} C16,${y + 17} 56,${y + 17} 56,${y + 12} V${y}`} fill="#0369a1" stroke="#7dd3fc" strokeWidth="1.1" />
                <ellipse cx="36" cy={y} rx="20" ry="5.5" fill="#0284c7" stroke="#bae6fd" strokeWidth="1.1" />
                <circle cx="48" cy={y + 8} r="1.7" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_hypervisor_host':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 66" className="h-full w-full drop-shadow-md">
            <rect x="10" y="38" width="64" height="20" rx="3" fill="#0f172a" stroke="#6366f1" strokeWidth="1.5" />
            <circle cx="18" cy="48" r="2.2" fill="#22c55e" />
            <rect x="26" y="45" width="32" height="6" rx="1" fill="#1e1b4b" />
            {[14, 34, 54].map((x) => (
              <rect key={x} x={x} y="12" width="16" height="20" rx="2.5" fill="#312e81" stroke="#a5b4fc" strokeWidth="1.2" />
            ))}
          </svg>
        </div>
      );

    case 'real_vm_instance':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 68" className="h-full w-full drop-shadow-md">
            <polygon points="36,8 60,20 36,32 12,20" fill="#60a5fa" />
            <polygon points="12,20 36,32 36,58 12,46" fill="#2563eb" />
            <polygon points="60,20 36,32 36,58 60,46" fill="#1e40af" />
            <text x="36" y="23" textAnchor="middle" fontSize="8" fontWeight="bold" fill="#0f172a">VM</text>
          </svg>
        </div>
      );

    case 'real_irmc_card':
      return (
        <div className={className}>
          <svg viewBox="0 0 76 58" className="h-full w-full drop-shadow-md">
            <rect x="10" y="12" width="56" height="34" rx="3.5" fill="#065f46" stroke="#34d399" strokeWidth="1.4" />
            <rect x="18" y="19" width="18" height="18" rx="2" fill="#0f172a" stroke="#6ee7b7" strokeWidth="1" />
            <text x="27" y="30.5" textAnchor="middle" fontSize="6" fontWeight="bold" fill="#a7f3d0">iRMC</text>
            <rect x="44" y="21" width="14" height="13" rx="1.5" fill="#cbd5e1" stroke="#0f172a" strokeWidth="1" />
            <rect x="47" y="24" width="8" height="7" fill="#0f172a" />
            <circle cx="46" cy="17" r="1.8" fill="#22c55e" />
            <circle cx="53" cy="17" r="1.8" fill="#facc15" />
          </svg>
        </div>
      );

    case 'real_workstation_pc':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 68" className="h-full w-full drop-shadow-md">
            <rect x="56" y="10" width="22" height="48" rx="2.5" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />
            <rect x="66" y="17" width="8" height="2" rx="1" fill="#38bdf8" />
            <rect x="66" y="25" width="8" height="2" rx="1" fill="#38bdf8" />
            <circle cx="61" cy="50" r="2" fill="#22c55e" />
            <rect x="8" y="18" width="48" height="32" rx="3" fill="#1e293b" stroke="#64748b" strokeWidth="1.4" />
            <rect x="11" y="21" width="42" height="26" rx="1.5" fill="#0284c7" />
            <polygon points="11,47 36,21 53,21 53,47" fill="#38bdf8" fillOpacity="0.35" />
            <rect x="29" y="50" width="6" height="6" fill="#475569" />
            <ellipse cx="32" cy="57" rx="12" ry="2.5" fill="#334155" />
          </svg>
        </div>
      );

    case 'real_rtu_pc':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 68" className="h-full w-full drop-shadow-md">
            <rect x="55" y="12" width="24" height="46" rx="3" fill="#1e293b" stroke="#0ea5e9" strokeWidth="1.4" />
            <text x="67" y="23" textAnchor="middle" fontSize="6.5" fontWeight="bold" fill="#7dd3fc">RTU</text>
            <rect x="60" y="28" width="14" height="3" rx="1" fill="#0284c7" />
            <circle cx="62" cy="50" r="2" fill="#22c55e" />
            <circle cx="70" cy="50" r="2" fill="#facc15" />
            <rect x="7" y="17" width="46" height="31" rx="3" fill="#0f172a" stroke="#94a3b8" strokeWidth="1.4" />
            <rect x="10" y="20" width="40" height="25" rx="1.5" fill="#0f766e" />
            <polyline points="13,37 21,37 25,27 30,41 35,31 46,31" fill="none" stroke="#5eead4" strokeWidth="1.8" />
            <rect x="27" y="48" width="6" height="6" fill="#64748b" />
            <rect x="18" y="54" width="24" height="3.5" rx="1.5" fill="#475569" />
          </svg>
        </div>
      );

    case 'real_scada_dual':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 66" className="h-full w-full drop-shadow-md">
            <rect x="6" y="14" width="40" height="28" rx="2.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.3" />
            <rect x="9" y="17" width="34" height="22" fill="#0f172a" />
            <path d="M12,34 L20,25 L28,30 L39,20" stroke="#22c55e" strokeWidth="2" fill="none" />
            <rect x="50" y="14" width="40" height="28" rx="2.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.3" />
            <rect x="53" y="17" width="34" height="22" fill="#0f172a" />
            <rect x="57" y="22" width="10" height="12" fill="#0284c7" />
            <rect x="71" y="26" width="10" height="8" fill="#f59e0b" />
            <rect x="28" y="47" width="40" height="11" rx="2" fill="#0f172a" stroke="#64748b" strokeWidth="1.2" />
            <circle cx="34" cy="52.5" r="1.8" fill="#22c55e" />
          </svg>
        </div>
      );

    case 'real_hmi_panel':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 62" className="h-full w-full drop-shadow-md">
            <rect x="8" y="10" width="68" height="44" rx="4" fill="#334155" stroke="#94a3b8" strokeWidth="1.6" />
            <rect x="14" y="15" width="56" height="34" rx="2" fill="#0f172a" />
            <circle cx="28" cy="32" r="8" fill="none" stroke="#10b981" strokeWidth="2.5" />
            <rect x="42" y="22" width="22" height="5" rx="1" fill="#38bdf8" />
            <rect x="42" y="31" width="16" height="5" rx="1" fill="#f59e0b" />
            <rect x="42" y="40" width="20" height="4" rx="1" fill="#64748b" />
          </svg>
        </div>
      );

    case 'real_laptop_pro':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 62" className="h-full w-full drop-shadow-md">
            <rect x="18" y="10" width="52" height="34" rx="3" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.4" />
            <rect x="21" y="13" width="46" height="28" rx="1.5" fill="#0284c7" />
            <polygon points="21,41 46,13 67,13 67,41" fill="#7dd3fc" fillOpacity="0.3" />
            <polygon points="18,44 70,44 80,54 8,54" fill="#cbd5e1" stroke="#64748b" strokeWidth="1.2" />
            <rect x="36" y="49" width="16" height="3" rx="1" fill="#94a3b8" />
          </svg>
        </div>
      );

    case 'real_terminal_console':
      return (
        <div className={className}>
          <svg viewBox="0 0 80 60" className="h-full w-full drop-shadow-md">
            <rect x="10" y="10" width="60" height="40" rx="4" fill="#090e15" stroke="#22c55e" strokeWidth="1.5" />
            <text x="17" y="26" fontSize="9" fontWeight="bold" fontFamily="monospace" fill="#4ade80">&gt;_ CLI</text>
            <rect x="17" y="33" width="32" height="3" fill="#22c55e" fillOpacity="0.6" />
          </svg>
        </div>
      );

    case 'real_plc_controller':
      return (
        <div className={className}>
          <svg viewBox="0 0 80 64" className="h-full w-full drop-shadow-md">
            <rect x="10" y="10" width="60" height="44" rx="4" fill="#334155" stroke="#94a3b8" strokeWidth="1.4" />
            <rect x="15" y="15" width="24" height="16" rx="2" fill="#065f46" stroke="#34d399" strokeWidth="1" />
            <path d="M18,22 H35 M18,26 H30" stroke="#6ee7b7" strokeWidth="1.5" />
            {[45, 51, 57, 63].map((x) => (
              <circle key={x} cx={x} cy="20" r="2" fill="#22c55e" />
            ))}
            {[45, 51, 57, 63].map((x) => (
              <circle key={x} cx={x} cy="27" r="2" fill="#f59e0b" />
            ))}
            <rect x="14" y="38" width="52" height="11" rx="1.5" fill="#0f172a" />
            {[19, 26, 33, 40, 47, 54, 61].map((x) => (
              <circle key={x} cx={x} cy="43.5" r="2" fill="#94a3b8" />
            ))}
          </svg>
        </div>
      );

    case 'real_ppc_controller':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 58" className="h-full w-full drop-shadow-md">
            <polygon points="10,16 20,8 76,8 78,16" fill="#6366f1" />
            <rect x="10" y="16" width="68" height="32" rx="3.5" fill="#312e81" stroke="#a5b4fc" strokeWidth="1.4" />
            <rect x="16" y="22" width="26" height="14" rx="2" fill="#0f172a" stroke="#818cf8" strokeWidth="1" />
            <text x="29" y="31.5" textAnchor="middle" fontSize="7.5" fontWeight="bold" fill="#c7d2fe">PPC</text>
            {[49, 57, 65].map((x) => (
              <rect key={x} x={x} y="23" width="5.5" height="11" rx="1" fill="#1e1b4b" stroke="#818cf8" strokeWidth="0.9" />
            ))}
            <circle cx="20" cy="42" r="2" fill="#22c55e" />
            <circle cx="28" cy="42" r="2" fill="#38bdf8" />
          </svg>
        </div>
      );

    case 'real_ucs_bay':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 58" className="h-full w-full drop-shadow-md">
            <polygon points="10,16 18,8 76,8 78,16" fill="#f59e0b" />
            <rect x="10" y="16" width="68" height="32" rx="3.5" fill="#78350f" stroke="#fbbf24" strokeWidth="1.4" />
            <rect x="16" y="21" width="28" height="15" rx="2" fill="#090e15" stroke="#fcd34d" strokeWidth="1" />
            <text x="30" y="31" textAnchor="middle" fontSize="7.5" fontWeight="bold" fill="#fde68a">UCS</text>
            {[50, 58, 66].map((x) => (
              <circle key={x} cx={x} cy="25" r="2.2" fill="#22c55e" />
            ))}
            {[50, 58, 66].map((x) => (
              <circle key={x} cx={x} cy="34" r="2.2" fill="#fbbf24" />
            ))}
          </svg>
        </div>
      );

    case 'real_technologist_unit':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 68" className="h-full w-full drop-shadow-md">
            <polygon points="14,14 22,7 68,7 70,14" fill="#14b8a6" />
            <rect x="14" y="14" width="56" height="46" rx="4" fill="#064e3b" stroke="#2dd4bf" strokeWidth="1.4" />
            <rect x="20" y="21" width="44" height="10" rx="1.5" fill="#022c22" />
            <text x="42" y="28.5" textAnchor="middle" fontSize="6.5" fontWeight="bold" fill="#5eead4">OEM / TECH</text>
            {[37, 47].map((y) => (
              <g key={y}>
                <rect x="20" y={y} width="32" height="5" rx="1" fill="#0f766e" />
                <circle cx="59" cy={y + 2.5} r="2" fill="#34d399" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_meter_panel':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 68" className="h-full w-full drop-shadow-md">
            <rect x="14" y="8" width="44" height="52" rx="5" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.5" />
            <rect x="20" y="15" width="32" height="15" rx="2" fill="#bef264" />
            <text x="36" y="26" textAnchor="middle" fontSize="9" fontWeight="bold" fontFamily="monospace" fill="#1a2e05">
              0482.5
            </text>
            <circle cx="26" cy="40" r="2.2" fill="#ef4444" />
            <rect x="34" y="38" width="16" height="5" rx="1" fill="#475569" />
            <rect x="22" y="48" width="28" height="7" rx="1" fill="#0f172a" />
          </svg>
        </div>
      );

    case 'real_ups_horizontal':
      return (
        <div className={className}>
          <svg viewBox="0 0 94 50" className="h-full w-full drop-shadow-md">
            <polygon points="8,16 18,7 84,7 86,16" fill="#3f3f46" />
            <rect x="6" y="16" width="80" height="25" rx="3" fill="#18181b" stroke="#71717a" strokeWidth="1.4" />
            {[12, 17, 22, 27].map((x) => (
              <line key={x} x1={x} y1="21" x2={x} y2="36" stroke="#52525b" strokeWidth="2" />
            ))}
            <rect x="34" y="20" width="26" height="16" rx="2" fill="#0284c7" stroke="#7dd3fc" strokeWidth="1" />
            <path d="M43,22 L39,28 H43 L41,34" stroke="#fef08a" strokeWidth="1.8" fill="none" />
            <rect x="48" y="24" width="8" height="3" fill="#4ade80" />
            <rect x="48" y="29" width="8" height="3" fill="#4ade80" />
            <circle cx="69" cy="25" r="2.5" fill="#22c55e" />
            <circle cx="77" cy="25" r="2" fill="#38bdf8" />
            <text x="73" y="35" textAnchor="middle" fontSize="5.5" fontWeight="bold" fill="#e4e4e7">UPS</text>
          </svg>
        </div>
      );

    case 'real_reserve_ip':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 56" className="h-full w-full drop-shadow-md">
            <polygon points="10,18 20,10 68,10 74,18" fill="#c084fc" />
            <rect x="10" y="18" width="64" height="25" rx="4" fill="#581c87" stroke="#e9d5ff" strokeWidth="1.4" />
            <text x="42" y="33.5" textAnchor="middle" fontSize="8.5" fontWeight="bold" fontFamily="monospace" fill="#f3e8ff">
              IP RSV
            </text>
            <circle cx="19" cy="30.5" r="2.2" fill="#e879f9" />
          </svg>
        </div>
      );

    case 'real_other_gray':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 54" className="h-full w-full drop-shadow-md">
            <polygon points="10,20 20,11 66,11 74,20" fill="#cbd5e1" />
            <rect x="10" y="20" width="64" height="20" rx="3.5" fill="#64748b" stroke="#94a3b8" strokeWidth="1.4" />
            <rect x="16" y="25" width="38" height="9" rx="2" fill="#334155" />
            {[22, 30, 38, 46].map((cx) => (
              <circle key={cx} cx={cx} cy="29.5" r="1.7" fill="#e2e8f0" />
            ))}
            <rect x="60" y="26" width="8" height="7" rx="1" fill="#cbd5e1" />
          </svg>
        </div>
      );

    case 'real_cluster_stack':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 64" className="h-full w-full drop-shadow-md">
            {[36, 24, 12].map((y, idx) => (
              <g key={y}>
                <rect
                  x={12 + idx * 3}
                  y={y}
                  width="54"
                  height="14"
                  rx="3"
                  fill={idx === 2 ? '#f59e0b' : '#b45309'}
                  stroke="#78350f"
                  strokeWidth="1.2"
                />
                <circle cx={20 + idx * 3} cy={y + 7} r="2" fill="#fef08a" />
                <circle cx={27 + idx * 3} cy={y + 7} r="2" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_solar_inverter':
      return (
        <div className={className}>
          <svg viewBox="0 0 76 68" className="h-full w-full drop-shadow-md">
            <rect x="12" y="8" width="52" height="48" rx="5" fill="#eab308" stroke="#a16207" strokeWidth="1.5" />
            <rect x="17" y="14" width="42" height="22" rx="3" fill="#1e293b" />
            <rect x="24" y="19" width="28" height="10" rx="1.5" fill="#10b981" />
            <circle cx="24" cy="44" r="2.5" fill="#22c55e" />
            <circle cx="32" cy="44" r="2.5" fill="#0ea5e9" />
            <rect x="20" y="56" width="10" height="6" fill="#334155" />
            <rect x="46" y="56" width="10" height="6" fill="#334155" />
          </svg>
        </div>
      );

    case 'real_solar_tracker':
      return (
        <div className={className}>
          <svg viewBox="0 0 90 68" className="h-full w-full drop-shadow-md">
            <rect x="28" y="59" width="34" height="4" rx="2" fill="#64748b" />
            <rect x="42" y="34" width="6" height="26" fill="#94a3b8" stroke="#475569" strokeWidth="1" />
            <path d="M31,45 A15,15 0 0,1 59,45" fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeDasharray="2.5 2" />
            <line x1="42" y1="48" x2="31" y2="34" stroke="#f59e0b" strokeWidth="2.5" />
            <polygon points="10,33 66,9 80,21 24,45" fill="#0284c7" stroke="#e2e8f0" strokeWidth="1.6" />
            <line x1="28" y1="25" x2="42" y2="37" stroke="#bae6fd" strokeOpacity="0.65" strokeWidth="1" />
            <line x1="47" y1="17" x2="61" y2="29" stroke="#bae6fd" strokeOpacity="0.65" strokeWidth="1" />
            <line x1="17" y1="39" x2="73" y2="15" stroke="#bae6fd" strokeOpacity="0.65" strokeWidth="1" />
            <circle cx="45" cy="34" r="4" fill="#f59e0b" stroke="#0f172a" strokeWidth="1.2" />
          </svg>
        </div>
      );

    case 'real_wind_turbine_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 76" className="h-full w-full drop-shadow-md">
            <polygon points="33,30 39,30 42,70 30,70" fill="#cbd5e1" stroke="#64748b" strokeWidth="1" />
            <rect x="24" y="70" width="24" height="4" rx="2" fill="#475569" />
            <path d="M36,28 L34,4 L38,4 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="0.9" />
            <path d="M36,28 L57,41 L55,44 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="0.9" />
            <path d="M36,28 L15,41 L17,44 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="0.9" />
            <circle cx="36" cy="28" r="4.2" fill="#0ea5e9" stroke="#1e3a8a" strokeWidth="1.2" />
          </svg>
        </div>
      );

    case 'real_wind_park_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 70" className="h-full w-full drop-shadow-md">
            {[22, 46, 68].map((cx, i) => {
              const topY = i === 1 ? 22 : 30;
              return (
                <g key={cx}>
                  <line x1={cx} y1={topY} x2={cx} y2="62" stroke="#cbd5e1" strokeWidth="3" />
                  <line x1={cx} y1={topY} x2={cx} y2={topY - 14} stroke="#f8fafc" strokeWidth="2.2" />
                  <line x1={cx} y1={topY} x2={cx + 12} y2={topY + 8} stroke="#f8fafc" strokeWidth="2.2" />
                  <line x1={cx} y1={topY} x2={cx - 12} y2={topY + 8} stroke="#f8fafc" strokeWidth="2.2" />
                  <circle cx={cx} cy={topY} r="2.8" fill="#10b981" />
                </g>
              );
            })}
            <rect x="10" y="61" width="68" height="3.5" rx="1.5" fill="#10b981" />
          </svg>
        </div>
      );

    case 'real_weather_mast':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 72" className="h-full w-full drop-shadow-md">
            <line x1="36" y1="12" x2="36" y2="66" stroke="#94a3b8" strokeWidth="3" />
            <line x1="20" y1="22" x2="52" y2="22" stroke="#cbd5e1" strokeWidth="2.2" />
            <circle cx="20" cy="22" r="3.5" fill="#38bdf8" />
            <circle cx="52" cy="22" r="3.5" fill="#38bdf8" />
            <rect x="29" y="34" width="14" height="16" rx="2" fill="#f8fafc" stroke="#475569" strokeWidth="1.2" />
            <rect x="24" y="65" width="24" height="4" rx="2" fill="#475569" />
          </svg>
        </div>
      );

    case 'real_parabolic_dish':
      return (
        <div className={className}>
          <svg viewBox="0 0 80 72" className="h-full w-full drop-shadow-md">
            <rect x="26" y="62" width="26" height="4" rx="2" fill="#475569" />
            <polygon points="36,42 42,42 45,62 33,62" fill="#64748b" />
            <path d="M22,16 C14,30 26,48 48,46 C40,34 32,24 22,16 Z" fill="#e2e8f0" stroke="#64748b" strokeWidth="1.5" />
            <line x1="34" y1="32" x2="52" y2="18" stroke="#334155" strokeWidth="2" />
            <circle cx="53" cy="17" r="3" fill="#0284c7" />
            <path d="M58,12 A10,10 0 0,1 63,21" fill="none" stroke="#38bdf8" strokeWidth="1.8" />
          </svg>
        </div>
      );

    case 'real_radio_tower':
      return (
        <div className={className}>
          <svg viewBox="0 0 72 74" className="h-full w-full drop-shadow-md">
            <polygon points="36,12 20,66 52,66" fill="none" stroke="#94a3b8" strokeWidth="2.4" />
            <line x1="27" y1="42" x2="45" y2="42" stroke="#94a3b8" strokeWidth="1.8" />
            <line x1="23" y1="55" x2="49" y2="55" stroke="#94a3b8" strokeWidth="1.8" />
            <circle cx="36" cy="11" r="3.5" fill="#ef4444" />
            <path d="M24,18 A16,16 0 0,1 24,6 M48,6 A16,16 0 0,1 48,18" fill="none" stroke="#38bdf8" strokeWidth="1.8" />
          </svg>
        </div>
      );

    case 'real_cctv_camera':
      return (
        <div className={className}>
          <svg viewBox="0 0 84 62" className="h-full w-full drop-shadow-md">
            <rect x="10" y="34" width="6" height="18" rx="1.5" fill="#475569" />
            <path d="M16,43 H28 L34,32" stroke="#64748b" strokeWidth="3.5" fill="none" />
            <g transform="rotate(14 46 26)">
              <rect x="26" y="16" width="40" height="18" rx="4" fill="#f8fafc" stroke="#475569" strokeWidth="1.4" />
              <polygon points="24,14 68,14 72,20 26,20" fill="#cbd5e1" />
              <rect x="65" y="19" width="6" height="12" rx="1.5" fill="#0f172a" />
              <circle cx="69" cy="25" r="2.5" fill="#38bdf8" />
              <circle cx="34" cy="25" r="1.8" fill="#ef4444" />
            </g>
          </svg>
        </div>
      );

    case 'real_avifauna_cam':
      return (
        <div className={className}>
          <svg viewBox="0 0 76 70" className="h-full w-full drop-shadow-md">
            <rect x="33" y="36" width="10" height="28" fill="#64748b" />
            <circle cx="38" cy="26" r="14" fill="#e2e8f0" stroke="#0284c7" strokeWidth="1.8" />
            <circle cx="38" cy="26" r="6" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
            <path d="M14,12 Q20,7 24,13 Q28,7 34,12" fill="none" stroke="#38bdf8" strokeWidth="1.8" />
          </svg>
        </div>
      );

    case 'real_chiroptera_mic':
      return (
        <div className={className}>
          <svg viewBox="0 0 76 68" className="h-full w-full drop-shadow-md">
            <rect x="22" y="24" width="32" height="34" rx="4" fill="#3b0764" stroke="#c084fc" strokeWidth="1.5" />
            <rect x="34" y="10" width="8" height="14" rx="3" fill="#94a3b8" />
            <path d="M22,12 A18,18 0 0,1 54,12" fill="none" stroke="#d8b4fe" strokeWidth="1.8" strokeDasharray="3 2" />
            <circle cx="38" cy="40" r="6" fill="#a855f7" />
          </svg>
        </div>
      );

    case 'real_substation_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 68" className="h-full w-full drop-shadow-md">
            <rect x="18" y="28" width="52" height="30" rx="3" fill="#475569" stroke="#a855f7" strokeWidth="1.5" />
            {[26, 44, 62].map((x) => (
              <g key={x}>
                <rect x={x - 3} y="12" width="6" height="16" rx="1.5" fill="#cbd5e1" stroke="#64748b" strokeWidth="1" />
                <circle cx={x} cy="10" r="2.5" fill="#a855f7" />
              </g>
            ))}
            <path d="M44,34 L39,43 H45 L41,52" stroke="#facc15" strokeWidth="2.2" fill="none" />
          </svg>
        </div>
      );


    // NUEVOS ICONOS REALISTAS 3D (Planta Solar, Conjuntos Trackers/CTs/Inversores, Torre AT, SET Completa, SCADA Central, CC y NM ABB)
    case 'real_solar_plant_array':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 68" className="h-full w-full drop-shadow-md">
            {/* Sol de referencia + 3 filas escalonadas de mesas fotovoltaicas representando una Planta Solar completa */}
            <circle cx="80" cy="13" r="6" fill="#facc15" />
            {[
              { y: 18, xOff: 8, w: 62 },
              { y: 33, xOff: 6, w: 72 },
              { y: 49, xOff: 4, w: 82 },
            ].map((row, idx) => (
              <g key={idx}>
                <polygon
                  points={`${row.xOff + 6},${row.y} ${row.xOff + row.w},${row.y} ${row.xOff + row.w + 5},${row.y + 11} ${row.xOff},${row.y + 11}`}
                  fill="#0284c7"
                  stroke="#e2e8f0"
                  strokeWidth="1.2"
                />
                <line
                  x1={row.xOff + row.w * 0.35}
                  y1={row.y}
                  x2={row.xOff + row.w * 0.35 - 2}
                  y2={row.y + 11}
                  stroke="#bae6fd"
                  strokeWidth="0.9"
                />
                <line
                  x1={row.xOff + row.w * 0.68}
                  y1={row.y}
                  x2={row.xOff + row.w * 0.68 + 1}
                  y2={row.y + 11}
                  stroke="#bae6fd"
                  strokeWidth="0.9"
                />
              </g>
            ))}
            <rect x="6" y="62" width="84" height="3" rx="1.5" fill="#eab308" />
          </svg>
        </div>
      );

    case 'real_tracker_cluster_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 68" className="h-full w-full drop-shadow-md">
            {[10, 38, 66].map((baseX) => (
              <g key={baseX}>
                <rect x={baseX + 8} y="36" width="4" height="24" fill="#94a3b8" />
                <polygon
                  points={`${baseX - 4},37 ${baseX + 20},19 ${baseX + 26},26 ${baseX + 2},44`}
                  fill="#0369a1"
                  stroke="#e2e8f0"
                  strokeWidth="1.2"
                />
                <circle cx={baseX + 10} cy="34" r="2.8" fill="#f59e0b" />
              </g>
            ))}
            <rect x="6" y="60" width="84" height="3.5" rx="1.5" fill="#f59e0b" />
          </svg>
        </div>
      );

    case 'real_ct_cluster_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 66" className="h-full w-full drop-shadow-md">
            {[8, 36, 64].map((x, idx) => (
              <g key={x}>
                <polygon
                  points={`${x},22 ${x + 6},16 ${x + 26},16 ${x + 22},22`}
                  fill="#cbd5e1"
                />
                <rect
                  x={x}
                  y="22"
                  width="22"
                  height="32"
                  rx="2"
                  fill={idx === 1 ? '#334155' : '#475569'}
                  stroke="#94a3b8"
                  strokeWidth="1.2"
                />
                <rect x={x + 3} y="27" width="8" height="18" fill="#1e293b" />
                <path
                  d={`M ${x + 16},28 L ${x + 13},35 H ${x + 17} L ${x + 14},42`}
                  stroke="#facc15"
                  strokeWidth="1.6"
                  fill="none"
                />
                <text
                  x={x + 11}
                  y="51"
                  textAnchor="middle"
                  fontSize="5.5"
                  fontWeight="bold"
                  fill="#e2e8f0"
                >
                  CT
                </text>
              </g>
            ))}
            <rect x="6" y="57" width="84" height="3" rx="1.5" fill="#eab308" />
          </svg>
        </div>
      );

    case 'real_inverter_cluster_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 94 66" className="h-full w-full drop-shadow-md">
            {[10, 36, 62].map((x) => (
              <g key={x}>
                <rect
                  x={x}
                  y="14"
                  width="22"
                  height="40"
                  rx="3"
                  fill="#eab308"
                  stroke="#a16207"
                  strokeWidth="1.3"
                />
                <rect x={x + 3} y="19" width="16" height="12" rx="1.5" fill="#0f172a" />
                <rect x={x + 5} y="22" width="12" height="5" rx="1" fill="#10b981" />
                <circle cx={x + 7} cy="40" r="1.8" fill="#22c55e" />
                <circle cx={x + 14} cy="40" r="1.8" fill="#0284c7" />
              </g>
            ))}
            <rect x="8" y="57" width="78" height="3" rx="1.5" fill="#10b981" />
          </svg>
        </div>
      );

    case 'real_hv_transmission_tower':
      return (
        <div className={className}>
          <svg viewBox="0 0 80 76" className="h-full w-full drop-shadow-md">
            {/* Celosía metálica de Torre de Alta Tensión */}
            <polygon
              points="40,6 24,70 56,70"
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="2.3"
            />
            {/* Crucetas dobles de alta tensión + aisladores */}
            <line x1="14" y1="22" x2="66" y2="22" stroke="#e2e8f0" strokeWidth="2.4" />
            <line x1="10" y1="36" x2="70" y2="36" stroke="#e2e8f0" strokeWidth="2.4" />
            <path d="M40,6 L14,22 M40,6 L66,22 M33,22 L10,36 M47,22 L70,36" stroke="#94a3b8" strokeWidth="1.4" />
            {/* Celosía cruzada central */}
            <path d="M32,36 L52,54 M48,36 L28,54 M28,54 L56,70 M52,54 L24,70" stroke="#94a3b8" strokeWidth="1.3" />
            {/* Aisladores colgantes */}
            {[14, 66].map((ix) => (
              <line key={`u-${ix}`} x1={ix} y1="22" x2={ix} y2="28" stroke="#38bdf8" strokeWidth="2.4" />
            ))}
            {[10, 70].map((ix) => (
              <line key={`l-${ix}`} x1={ix} y1="36" x2={ix} y2="43" stroke="#38bdf8" strokeWidth="2.4" />
            ))}
            <rect x="18" y="70" width="44" height="3.5" rx="1.5" fill="#64748b" />
          </svg>
        </div>
      );

    case 'real_set_full_yard':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 68" className="h-full w-full drop-shadow-md">
            {/* Pórtico embarrado AT + Trafo de potencia con radiadores + Edificio de control SET */}
            <line x1="10" y1="14" x2="60" y2="14" stroke="#cbd5e1" strokeWidth="2.4" />
            <line x1="14" y1="14" x2="14" y2="58" stroke="#94a3b8" strokeWidth="2.4" />
            <line x1="56" y1="14" x2="56" y2="58" stroke="#94a3b8" strokeWidth="2.4" />
            {/* Bornas AT */}
            {[24, 35, 46].map((bx) => (
              <g key={bx}>
                <rect x={bx - 2} y="20" width="4" height="12" rx="1" fill="#e2e8f0" />
                <circle cx={bx} cy="19" r="2" fill="#a855f7" />
              </g>
            ))}
            {/* Transformador principal */}
            <rect x="20" y="32" width="30" height="24" rx="2.5" fill="#475569" stroke="#a855f7" strokeWidth="1.5" />
            <path d="M36,36 L32,44 H37 L34,52" stroke="#facc15" strokeWidth="2" fill="none" />
            {/* Caseta / Sala de celdas SET */}
            <rect x="62" y="28" width="26" height="28" rx="2" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.3" />
            <text x="75" y="44" textAnchor="middle" fontSize="7.5" fontWeight="bold" fill="#e9d5ff">
              SET
            </text>
            <rect x="6" y="58" width="86" height="3.5" rx="1.5" fill="#8b5cf6" />
          </svg>
        </div>
      );

    case 'real_scada_central_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 68" className="h-full w-full drop-shadow-md">
            {/* Videowall central SCADA + 2 servidores redundantes debajo */}
            <rect x="8" y="8" width="80" height="34" rx="3" fill="#0f172a" stroke="#0ea5e9" strokeWidth="1.6" />
            <line x1="35" y1="8" x2="35" y2="42" stroke="#1e293b" strokeWidth="1.4" />
            <line x1="62" y1="8" x2="62" y2="42" stroke="#1e293b" strokeWidth="1.4" />
            <polyline points="12,32 19,22 25,27 32,16" fill="none" stroke="#22c55e" strokeWidth="2" />
            <circle cx="48.5" cy="25" r="8" fill="none" stroke="#38bdf8" strokeWidth="2.2" />
            <rect x="67" y="16" width="15" height="6" rx="1" fill="#10b981" />
            <rect x="67" y="26" width="11" height="6" rx="1" fill="#f59e0b" />
            {/* Chasis rack redundante inferior */}
            <rect x="16" y="46" width="64" height="14" rx="2.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.2" />
            <text x="48" y="55.5" textAnchor="middle" fontSize="6.8" fontWeight="bold" fill="#bae6fd">
              SCADA CENTRAL
            </text>
            <circle cx="23" cy="53" r="1.8" fill="#22c55e" />
            <circle cx="73" cy="53" r="1.8" fill="#22c55e" />
          </svg>
        </div>
      );

    case 'real_control_center_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 68" className="h-full w-full drop-shadow-md">
            {/* Centro de Control (CC): gran videowall curvo de 4 pantallas + pupitre de operación con consolas */}
            <polygon points="8,12 30,8 66,8 88,12 88,36 66,33 30,33 8,36" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
            <line x1="30" y1="8" x2="30" y2="33" stroke="#1e293b" strokeWidth="1.3" />
            <line x1="48" y1="8" x2="48" y2="33" stroke="#1e293b" strokeWidth="1.3" />
            <line x1="66" y1="8" x2="66" y2="33" stroke="#1e293b" strokeWidth="1.3" />
            <polyline points="12,26 19,19 26,22" fill="none" stroke="#10b981" strokeWidth="1.8" />
            <text x="48" y="23" textAnchor="middle" fontSize="8" fontWeight="900" fill="#7dd3fc">
              CC 24/7
            </text>
            <polyline points="70,25 77,17 84,21" fill="none" stroke="#f59e0b" strokeWidth="1.8" />
            {/* Pupitre de operadores en perspectiva */}
            <polygon points="18,45 78,45 88,59 8,59" fill="#334155" stroke="#94a3b8" strokeWidth="1.3" />
            <rect x="28" y="38" width="14" height="8" rx="1" fill="#0284c7" stroke="#e2e8f0" strokeWidth="0.9" />
            <rect x="54" y="38" width="14" height="8" rx="1" fill="#0284c7" stroke="#e2e8f0" strokeWidth="0.9" />
          </svg>
        </div>
      );

    case 'real_nm_abb_3d':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 62" className="h-full w-full drop-shadow-md">
            {/* Servidor/Sistema NM (Network Manager ABB) con franja corporativa roja ABB y topología EMS/DMS */}
            <polygon points="8,14 18,7 86,7 82,14" fill="#475569" />
            <rect x="6" y="14" width="78" height="38" rx="3.5" fill="#0f172a" stroke="#ef4444" strokeWidth="1.5" />
            <rect x="11" y="19" width="22" height="10" rx="1.5" fill="#FF000F" />
            <text x="22" y="26.5" textAnchor="middle" fontSize="7.5" fontWeight="900" fontFamily="sans-serif" fill="#ffffff">
              ABB
            </text>
            <text x="58" y="26.5" textAnchor="middle" fontSize="8.5" fontWeight="900" fontFamily="sans-serif" fill="#f8fafc">
              NM SCADA
            </text>
            {/* Diagrama unifilar/red en pantalla integrada */}
            <rect x="11" y="33" width="68" height="13" rx="1.5" fill="#1e293b" />
            <line x1="17" y1="39.5" x2="73" y2="39.5" stroke="#38bdf8" strokeWidth="1.5" />
            {[23, 40, 57, 70].map((cx, i) => (
              <circle key={cx} cx={cx} cy="39.5" r="2.4" fill={i === 0 ? '#ef4444' : '#22c55e'} />
            ))}
          </svg>
        </div>
      );

    case 'real_lon_switch':
      return (
        <div className={className}>
          <svg viewBox="0 0 92 64" className="h-full w-full drop-shadow-md">
            <polygon points="12,10 20,5 80,5 76,10" fill="#0284c7" />
            <rect x="10" y="10" width="68" height="48" rx="3.5" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
            <rect x="14" y="14" width="60" height="9" rx="1.5" fill="#0369a1" />
            <text x="44" y="20.6" textAnchor="middle" fontSize="6.4" fontWeight="900" fontFamily="sans-serif" fill="#ffffff">
              LONWORK SWITCH
            </text>
            {[16, 30, 44, 58].map((px) => (
              <g key={`top-${px}`}>
                <rect x={px} y="27" width="10" height="8.5" rx="1.2" fill="#1e293b" stroke="#7dd3fc" strokeWidth="1" />
                <circle cx={px + 2.5} cy="25.2" r="1.1" fill="#22c55e" />
                <rect x={px} y="41" width="10" height="8.5" rx="1.2" fill="#1e293b" stroke="#f59e0b" strokeWidth="1" />
                <circle cx={px + 7.5} cy="39.2" r="1.1" fill="#f59e0b" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_lon_ilon':
      return (
        <div className={className}>
          <svg viewBox="0 0 88 66" className="h-full w-full drop-shadow-md">
            <rect x="24" y="4" width="40" height="7" rx="1.5" fill="#16a34a" stroke="#bbf7d0" strokeWidth="1" />
            {[29, 36, 43, 50, 57].map((tx) => (
              <circle key={tx} cx={tx} cy="7.5" r="1.3" fill="#052e16" />
            ))}
            <rect x="18" y="11" width="52" height="49" rx="4" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.5" />
            <rect x="23" y="16" width="42" height="11" rx="2" fill="#0f172a" stroke="#38bdf8" strokeWidth="1" />
            <text x="44" y="23.8" textAnchor="middle" fontSize="7.4" fontWeight="900" fontFamily="sans-serif" fill="#38bdf8">
              i.LON
            </text>
            {[27, 35, 43, 51, 59].map((lx, idx) => (
              <circle key={lx} cx={lx} cy="33" r="1.8" fill={idx < 3 ? '#22c55e' : '#f59e0b'} />
            ))}
            <rect x="27" y="40" width="14" height="12" rx="1.5" fill="#0f172a" stroke="#cbd5e1" strokeWidth="1.1" />
            <rect x="47" y="40" width="14" height="12" rx="1.5" fill="#0f172a" stroke="#22c55e" strokeWidth="1.1" />
          </svg>
        </div>
      );

    case 'real_lon_router':
      return (
        <div className={className}>
          <svg viewBox="0 0 92 64" className="h-full w-full drop-shadow-md">
            <polygon points="10,12 18,6 82,6 78,12" fill="#475569" />
            <rect x="8" y="12" width="72" height="45" rx="3.5" fill="#1e293b" stroke="#f59e0b" strokeWidth="1.5" />
            <rect x="13" y="16" width="62" height="10" rx="1.5" fill="#78350f" />
            <text x="44" y="23.2" textAnchor="middle" fontSize="6.6" fontWeight="900" fontFamily="sans-serif" fill="#fde68a">
              LONWORK ROUTER
            </text>
            {[14, 25, 36, 47, 58, 68].map((bx, i) => (
              <g key={bx}>
                <rect x={bx} y="34" width="8.5" height="11" rx="1.2" fill="#0f172a" stroke={i < 2 ? '#38bdf8' : '#22c55e'} strokeWidth="1.1" />
                <circle cx={bx + 4.2} cy="30.5" r="1.3" fill={i < 2 ? '#38bdf8' : '#22c55e'} />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_lon_smartserver':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 62" className="h-full w-full drop-shadow-md">
            <polygon points="8,14 16,8 88,8 84,14" fill="#0f766e" />
            <rect x="6" y="14" width="80" height="40" rx="4" fill="#0f172a" stroke="#2dd4bf" strokeWidth="1.6" />
            <rect x="12" y="19" width="68" height="10" rx="1.8" fill="#134e4a" />
            <text x="46" y="26.2" textAnchor="middle" fontSize="7" fontWeight="900" fontFamily="sans-serif" fill="#5eead4">
              SMART SERVER
            </text>
            {[12, 24, 36, 48, 60, 72].map((cx, idx) => (
              <g key={cx}>
                <rect
                  x={cx}
                  y="35"
                  width="9"
                  height="11"
                  rx="1.3"
                  fill="#1e293b"
                  stroke={idx < 2 ? '#38bdf8' : idx === 2 ? '#a855f7' : '#10b981'}
                  strokeWidth="1.1"
                />
                <circle cx={cx + 4.5} cy="32.2" r="1.2" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_lon_u60':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 60" className="h-full w-full drop-shadow-md">
            <rect x="4" y="23" width="12" height="14" rx="1.8" fill="#cbd5e1" stroke="#475569" strokeWidth="1.2" />
            <rect x="6.5" y="26" width="3" height="2.6" fill="#0f172a" />
            <rect x="6.5" y="31.4" width="3" height="2.6" fill="#0f172a" />
            <rect x="16" y="25.5" width="7" height="9" rx="1.2" fill="#334155" />
            <text x="10" y="20" textAnchor="middle" fontSize="5.8" fontWeight="900" fontFamily="monospace" fill="#38bdf8">
              USB
            </text>
            <path d="M23,30 C28,30 28,30 33,30" stroke="#38bdf8" strokeWidth="3.2" strokeLinecap="round" />
            <rect x="33" y="13" width="44" height="34" rx="5" fill="#1e293b" stroke="#10b981" strokeWidth="1.6" />
            <text x="55" y="27.5" textAnchor="middle" fontSize="8.8" fontWeight="900" fontFamily="sans-serif" fill="#f8fafc">
              U60
            </text>
            <text x="55" y="36" textAnchor="middle" fontSize="5.8" fontWeight="bold" fontFamily="sans-serif" fill="#34d399">
              USB ↔ LON FT
            </text>
            <circle cx="41" cy="20" r="1.8" fill="#22c55e" />
            <circle cx="69" cy="20" r="1.8" fill="#f59e0b" />
            <rect x="77" y="22" width="11" height="16" rx="1.8" fill="#16a34a" stroke="#bbf7d0" strokeWidth="1.1" />
            <line x1="88" y1="26.5" x2="94" y2="26.5" stroke="#f59e0b" strokeWidth="2" />
            <line x1="88" y1="33.5" x2="94" y2="33.5" stroke="#f59e0b" strokeWidth="2" />
          </svg>
        </div>
      );

    case 'real_embedded_server':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 62" className="h-full w-full drop-shadow-md">
            {[14, 21, 28, 35, 42, 49, 56, 63, 70, 77].map((fx) => (
              <rect key={fx} x={fx} y="7" width="3.6" height="7" rx="0.8" fill="#64748b" />
            ))}
            <rect x="8" y="14" width="80" height="38" rx="3.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.6" />
            <rect x="13" y="19" width="34" height="8.5" rx="1.5" fill="#0f172a" />
            <text x="30" y="25.3" textAnchor="middle" fontSize="5.9" fontWeight="900" fontFamily="sans-serif" fill="#7dd3fc">
              EMBEDDED SRV
            </text>
            <circle cx="76" cy="23" r="2.2" fill="#22c55e" />
            <circle cx="82" cy="23" r="2.2" fill="#38bdf8" />
            {[14, 28, 42, 56, 70].map((px, i) => (
              <rect
                key={px}
                x={px}
                y="33"
                width="10.5"
                height="12"
                rx="1.3"
                fill="#0f172a"
                stroke={i < 3 ? '#38bdf8' : i === 3 ? '#a855f7' : '#f59e0b'}
                strokeWidth="1.1"
              />
            ))}
          </svg>
        </div>
      );

    case 'real_embedded_switch':
      return (
        <div className={className}>
          <svg viewBox="0 0 96 60" className="h-full w-full drop-shadow-md">
            <polygon points="10,14 18,8 86,8 82,14" fill="#334155" />
            <rect x="8" y="14" width="80" height="38" rx="3.5" fill="#0f172a" stroke="#10b981" strokeWidth="1.6" />
            <text x="40" y="23.5" fontSize="6.4" fontWeight="900" fontFamily="sans-serif" fill="#6ee7b7">
              EMBEDDED SWITCH
            </text>
            <circle cx="75" cy="21" r="1.9" fill="#22c55e" />
            <circle cx="81" cy="21" r="1.9" fill="#f59e0b" />
            {[13, 22, 31, 40, 49, 58, 67, 76].map((px, i) => (
              <g key={px}>
                <rect
                  x={px}
                  y="30"
                  width="7"
                  height="14"
                  rx="1"
                  fill="#1e293b"
                  stroke={i >= 6 ? '#38bdf8' : '#34d399'}
                  strokeWidth="1"
                />
                <circle cx={px + 3.5} cy="27.5" r="1" fill="#22c55e" />
              </g>
            ))}
          </svg>
        </div>
      );

    case 'real_cloud_wan':
    default:
      return (
        <div className={className}>
          <svg viewBox="0 0 88 58" className="h-full w-full drop-shadow-md">
            <path
              d="M24,46 H66 C75,46 81,40 81,32 C81,25 75,19 68,19 C66,11 58,6 48,6 C37,6 28,13 26,22 C17,22 10,29 10,37 C10,42 16,46 24,46 Z"
              fill="#0284c7"
              stroke="#0369a1"
              strokeWidth="1.6"
            />
            <ellipse cx="44" cy="20" rx="18" ry="7" fill="#38bdf8" fillOpacity="0.45" />
          </svg>
        </div>
      );
  }
};
