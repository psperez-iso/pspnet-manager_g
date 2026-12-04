import React from 'react';
import {
  DEFAULT_REALISTIC_ROLE_ICONS,
  type DeviceRole,
  type RealisticIconKey,
} from '../../domain/models/catalogs';
import type { RoleIconMapping } from '../../domain/models/entities';

export function resolveRealisticIconSpec(
  role: DeviceRole | string,
  realisticRoleIcons?: RoleIconMapping
): string {
  const custom = realisticRoleIcons?.[role];
  if (custom) return custom;
  if (role in DEFAULT_REALISTIC_ROLE_ICONS) {
    return DEFAULT_REALISTIC_ROLE_ICONS[role as DeviceRole];
  }
  return 'real_router_box';
}

export const RealisticDeviceIllustration: React.FC<{
  spec: string;
  className?: string;
}> = ({ spec, className = 'h-14 w-16' }) => {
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
    // Muro cortafuegos 3D de ladrillo (Firewall realista)
    case 'real_firewall_brick':
      return (
        <svg viewBox="0 0 80 64" className={`${className} drop-shadow-md`}>
          <polygon points="8,18 22,8 74,8 60,18" fill="#d97706" />
          <polygon points="60,18 74,8 74,50 60,60" fill="#78350f" />
          <rect x="8" y="18" width="52" height="42" rx="2" fill="#b45309" stroke="#78350f" strokeWidth="1.2" />
          {/* Hiladas de ladrillo */}
          <path
            d="M8,28 H60 M8,38 H60 M8,48 H60 M24,18 V28 M42,18 V28 M16,28 V38 M34,28 V38 M50,28 V38 M24,38 V48 M42,38 V48 M16,48 V60 M34,48 V60 M50,48 V60"
            stroke="#fcd34d"
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
          <circle cx="52" cy="23" r="2.2" fill="#22c55e" />
        </svg>
      );

    // Switch Rack metálico azul con bocas RJ45 y LEDs
    case 'real_switch_rack':
      return (
        <svg viewBox="0 0 96 48" className={`${className} drop-shadow-md`}>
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
      );

    // Router con antenas dobles y LEDs frontales
    case 'real_wifi_router':
      return (
        <svg viewBox="0 0 84 68" className={`${className} drop-shadow-md`}>
          {/* Antenas */}
          <path d="M20,40 L17,8" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M64,40 L67,8" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="17" cy="8" r="2" fill="#0ea5e9" />
          <circle cx="67" cy="8" r="2" fill="#0ea5e9" />
          {/* Chasis 3D */}
          <polygon points="10,42 20,33 64,33 74,42" fill="#cbd5e1" />
          <rect x="10" y="42" width="64" height="17" rx="4" fill="#1e293b" stroke="#475569" strokeWidth="1.4" />
          <rect x="15" y="46" width="54" height="8" rx="2" fill="#0f172a" />
          {[21, 28, 35, 42, 49].map((cx, i) => (
            <circle key={cx} cx={cx} cy="50" r="1.7" fill={i === 0 ? '#22c55e' : '#eab308'} />
          ))}
          <rect x="57" y="48" width="8" height="4" rx="1" fill="#38bdf8" />
        </svg>
      );

    // Router chasis sobremesa blanco/azul profesional
    case 'real_router_box':
      return (
        <svg viewBox="0 0 88 52" className={`${className} drop-shadow-md`}>
          <polygon points="8,22 20,11 68,11 80,22" fill="#e2e8f0" />
          <rect x="8" y="22" width="72" height="18" rx="3.5" fill="#2563eb" stroke="#1e40af" strokeWidth="1.3" />
          <rect x="13" y="26" width="48" height="9" rx="2" fill="#0f172a" />
          {[18, 25, 32, 39, 46, 53].map((cx, idx) => (
            <circle key={cx} cx={cx} cy="30.5" r="1.6" fill={idx < 2 ? '#22c55e' : '#facc15'} />
          ))}
          <rect x="65" y="27" width="9" height="7" rx="1" fill="#94a3b8" />
        </svg>
      );

    // Torres duales de Servidor con tiras LED azules (estilo servidores datacenter)
    case 'real_server_towers':
      return (
        <svg viewBox="0 0 80 74" className={`${className} drop-shadow-md`}>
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
      );

    // Estación de Trabajo SCADA / PC + Monitor Panorámico Azul
    case 'real_workstation_pc':
      return (
        <svg viewBox="0 0 88 68" className={`${className} drop-shadow-md`}>
          {/* Torre trasera */}
          <rect x="56" y="10" width="22" height="48" rx="2.5" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />
          <rect x="66" y="17" width="8" height="2" rx="1" fill="#38bdf8" />
          <rect x="66" y="25" width="8" height="2" rx="1" fill="#38bdf8" />
          <circle cx="61" cy="50" r="2" fill="#22c55e" />
          {/* Monitor panorámico */}
          <rect x="8" y="18" width="48" height="32" rx="3" fill="#1e293b" stroke="#64748b" strokeWidth="1.4" />
          <rect x="11" y="21" width="42" height="26" rx="1.5" fill="#0284c7" />
          <polygon points="11,47 36,21 53,21 53,47" fill="#38bdf8" fillOpacity="0.35" />
          {/* Peana */}
          <rect x="29" y="50" width="6" height="6" fill="#475569" />
          <ellipse cx="32" cy="57" rx="12" ry="2.5" fill="#334155" />
        </svg>
      );

    // Autómata Industrial PLC / RTU / UCS de carril DIN
    case 'real_plc_controller':
      return (
        <svg viewBox="0 0 80 64" className={`${className} drop-shadow-md`}>
          <rect x="10" y="10" width="60" height="44" rx="4" fill="#334155" stroke="#94a3b8" strokeWidth="1.4" />
          <rect x="15" y="15" width="24" height="16" rx="2" fill="#065f46" stroke="#34d399" strokeWidth="1" />
          <path d="M18,22 H35 M18,26 H30" stroke="#6ee7b7" strokeWidth="1.5" />
          {[45, 51, 57, 63].map((x) => (
            <circle key={x} cx={x} cy="20" r="2" fill="#22c55e" />
          ))}
          {[45, 51, 57, 63].map((x) => (
            <circle key={x} cx={x} cy="27" r="2" fill="#f59e0b" />
          ))}
          {/* Bornero inferior */}
          <rect x="14" y="38" width="52" height="11" rx="1.5" fill="#0f172a" />
          {[19, 26, 33, 40, 47, 54, 61].map((x) => (
            <circle key={x} cx={x} cy="43.5" r="2" fill="#94a3b8" />
          ))}
        </svg>
      );

    // Conversor Serie/ETH NPort metálico compacto
    case 'real_nport_converter':
      return (
        <svg viewBox="0 0 84 54" className={`${className} drop-shadow-md`}>
          <polygon points="10,18 20,10 66,10 74,18" fill="#64748b" />
          <rect x="10" y="18" width="64" height="24" rx="3" fill="#0f766e" stroke="#2dd4bf" strokeWidth="1.2" />
          {/* Puerto DB9 + RJ45 */}
          <polygon points="18,25 34,25 31,34 21,34" fill="#cbd5e1" stroke="#0f172a" strokeWidth="1" />
          <rect x="42" y="24" width="12" height="11" rx="1.5" fill="#0f172a" />
          <circle cx="62" cy="26" r="2" fill="#22c55e" />
          <circle cx="62" cy="33" r="2" fill="#facc15" />
        </svg>
      );

    // Contador Fiscal Digital
    case 'real_meter_panel':
      return (
        <svg viewBox="0 0 72 68" className={`${className} drop-shadow-md`}>
          <rect x="14" y="8" width="44" height="52" rx="5" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.5" />
          <rect x="20" y="15" width="32" height="15" rx="2" fill="#bef264" />
          <text x="36" y="26" textAnchor="middle" fontSize="9" fontWeight="bold" fontFamily="monospace" fill="#1a2e05">
            0482.5
          </text>
          <circle cx="26" cy="40" r="2.2" fill="#ef4444" />
          <rect x="34" y="38" width="16" height="5" rx="1" fill="#475569" />
          <rect x="22" y="48" width="28" height="7" rx="1" fill="#0f172a" />
        </svg>
      );

    // Torre SAI / UPS
    case 'real_ups_tower':
      return (
        <svg viewBox="0 0 68 72" className={`${className} drop-shadow-md`}>
          <rect x="18" y="8" width="32" height="56" rx="4" fill="#18181b" stroke="#52525b" strokeWidth="1.5" />
          <rect x="24" y="16" width="20" height="13" rx="2" fill="#0284c7" />
          <path d="M35,18 L31,23 H35 L33,28" stroke="#fef08a" strokeWidth="1.8" fill="none" />
          <circle cx="34" cy="38" r="3" fill="#22c55e" />
          <path d="M24,48 H44 M24,53 H44 M24,58 H44" stroke="#3f3f46" strokeWidth="2" />
        </svg>
      );

    // Inversor Solar Industrial
    case 'real_solar_inverter':
      return (
        <svg viewBox="0 0 76 68" className={`${className} drop-shadow-md`}>
          <rect x="12" y="8" width="52" height="48" rx="5" fill="#eab308" stroke="#a16207" strokeWidth="1.5" />
          <rect x="17" y="14" width="42" height="22" rx="3" fill="#1e293b" />
          <rect x="24" y="19" width="28" height="10" rx="1.5" fill="#10b981" />
          <circle cx="24" cy="44" r="2.5" fill="#22c55e" />
          <circle cx="32" cy="44" r="2.5" fill="#0ea5e9" />
          <rect x="20" y="56" width="10" height="6" fill="#334155" />
          <rect x="46" y="56" width="10" height="6" fill="#334155" />
        </svg>
      );

    // Aerogenerador 3D Tri-pala
    case 'real_wind_turbine_3d':
      return (
        <svg viewBox="0 0 72 76" className={`${className} drop-shadow-md`}>
          <polygon points="33,30 39,30 42,70 30,70" fill="#cbd5e1" stroke="#64748b" strokeWidth="1" />
          <rect x="24" y="70" width="24" height="4" rx="2" fill="#475569" />
          <path d="M36,28 L34,4 L38,4 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="0.9" />
          <path d="M36,28 L57,41 L55,44 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="0.9" />
          <path d="M36,28 L15,41 L17,44 Z" fill="#f8fafc" stroke="#64748b" strokeWidth="0.9" />
          <circle cx="36" cy="28" r="4.2" fill="#0ea5e9" stroke="#1e3a8a" strokeWidth="1.2" />
        </svg>
      );

    // Estación Meteorológica
    case 'real_weather_mast':
      return (
        <svg viewBox="0 0 72 72" className={`${className} drop-shadow-md`}>
          <line x1="36" y1="12" x2="36" y2="66" stroke="#94a3b8" strokeWidth="3" />
          <line x1="20" y1="22" x2="52" y2="22" stroke="#cbd5e1" strokeWidth="2.2" />
          <circle cx="20" cy="22" r="3.5" fill="#38bdf8" />
          <circle cx="52" cy="22" r="3.5" fill="#38bdf8" />
          <rect x="29" y="34" width="14" height="16" rx="2" fill="#f8fafc" stroke="#475569" strokeWidth="1.2" />
          <rect x="24" y="65" width="24" height="4" rx="2" fill="#475569" />
        </svg>
      );

    // Nube WAN / Internet Azul 3D
    case 'real_cloud_wan':
      return (
        <svg viewBox="0 0 88 58" className={`${className} drop-shadow-md`}>
          <path
            d="M24,46 H66 C75,46 81,40 81,32 C81,25 75,19 68,19 C66,11 58,6 48,6 C37,6 28,13 26,22 C17,22 10,29 10,37 C10,42 16,46 24,46 Z"
            fill="#0284c7"
            stroke="#0369a1"
            strokeWidth="1.6"
          />
          <ellipse cx="44" cy="20" rx="18" ry="7" fill="#38bdf8" fillOpacity="0.45" />
        </svg>
      );

    // Conjunto agrupado (Cluster)
    case 'real_cluster_stack':
    default:
      return (
        <svg viewBox="0 0 84 64" className={`${className} drop-shadow-md`}>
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
      );
  }
};
