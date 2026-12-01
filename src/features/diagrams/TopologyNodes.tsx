import React, { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Activity,
  Box,
  ChevronDown,
  ChevronRight,
  CloudSun,
  Cpu,
  EyeOff,
  FolderTree,
  Gauge,
  HardDrive,
  Monitor,
  Network,
  Radio,
  Router,
  Server,
  Shield,
  Zap,
} from 'lucide-react';
import {
  DEVICE_ROLE_LABELS,
  GROUP_TYPE_LABELS,
  type DeviceRole,
  type GroupType,
} from '../../domain/models/catalogs';

export interface PortHandleItem {
  interfaceId: string;
  label: string;
  kind: string;
  vlanId?: number;
}

export interface DeviceNodeData extends Record<string, unknown> {
  deviceId: string;
  name: string;
  role: DeviceRole;
  vendor: string;
  groupName?: string;
  isVirtual: boolean;
  duplicateNameCount: number;
  ipLines: Array<{
    id: string;
    display: string;
    colorHex: string;
    isNat: boolean;
    vlanId?: number;
  }>;
  portHandles: PortHandleItem[];
  showInterfaces: boolean;
  showVlans: boolean;
  showNatIps: boolean;
  highlighted?: boolean;
  onSelectEdit?: (deviceId: string) => void;
  onSelectIps?: (deviceId: string) => void;
  onHideFromDiagram?: (deviceId: string) => void;
  hoverDelayMs: number;
}

export interface GroupNodeData extends Record<string, unknown> {
  groupId: string;
  name: string;
  groupType: GroupType;
  collapsed: boolean;
  memberCount: number;
  onToggleCollapse?: (groupId: string) => void;
  onHideGroup?: (groupId: string) => void;
}

export interface VlanBusNodeData extends Record<string, unknown> {
  busId: string;
  label: string;
  color: string;
  width: number;
  onDeleteBus?: (busId: string) => void;
}

function renderRoleIcon(role: DeviceRole) {
  const cls = 'h-4 w-4 shrink-0';
  switch (role) {
    case 'router':
      return <Router className={cls} />;
    case 'vsat_modem':
      return <Radio className={cls} />;
    case 'firewall':
      return <Shield className={cls} />;
    case 'switch':
      return <Network className={cls} />;
    case 'server':
    case 'hypervisor':
    case 'vm':
      return <Server className={cls} />;
    case 'scada':
    case 'hmi':
    case 'pc':
      return <Monitor className={cls} />;
    case 'plc_rtu_ucs':
    case 'ppc':
    case 'bmc_irmc':
      return <Cpu className={cls} />;
    case 'inverter':
    case 'ups':
      return <Zap className={cls} />;
    case 'meter':
      return <Gauge className={cls} />;
    case 'nport_gateway':
      return <Activity className={cls} />;
    case 'weather_station':
      return <CloudSun className={cls} />;
    case 'reserve':
    case 'other':
    default:
      return <HardDrive className={cls} />;
  }
}

export const DeviceTopologyNode: React.FC<NodeProps> = memo(({ data, selected }) => {
  const d = data as DeviceNodeData;

  const visibleIps = d.ipLines.filter((ip) => d.showNatIps || !ip.isNat);
  const topAccentColor = visibleIps[0]?.colorHex ?? '#10b981';
  const maxInlinePorts = 8;
  const shownPorts = d.showInterfaces
    ? d.portHandles.slice(0, maxInlinePorts)
    : [];

  return (
    <div
      style={{ borderTopColor: topAccentColor }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        d.onSelectEdit?.(d.deviceId);
      }}
      className={`group relative min-w-[205px] max-w-[245px] rounded-xl border border-t-4 bg-white px-3 py-2.5 shadow-md transition dark:bg-[#131d27] ${
        selected || d.highlighted
          ? 'border-emerald-500 ring-2 ring-emerald-500/40'
          : 'border-slate-300 dark:border-slate-700'
      }`}
    >
      {/* Handles troncales por defecto (superior/inferior) para conexión rápida */}
      <Handle
        type="target"
        position={Position.Top}
        id="default-in"
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-emerald-500 dark:!border-slate-900"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="default-out"
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-sky-500 dark:!border-slate-900"
      />

      {/* Cabecera homogénea con icono técnico y rol */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div
            style={{ backgroundColor: `${topAccentColor}22`, color: topAccentColor }}
            className="rounded-lg p-1.5"
          >
            {renderRoleIcon(d.role)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span
                title={d.name}
                className="truncate text-xs font-bold text-slate-900 dark:text-white"
              >
                {d.name}
              </span>
              {d.duplicateNameCount > 1 && (
                <span className="rounded bg-sky-500/15 px-1 text-[9px] font-semibold text-sky-700 dark:text-sky-300">
                  #{d.deviceId.slice(0, 4)}
                </span>
              )}
            </div>
            <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
              {DEVICE_ROLE_LABELS[d.role]}
              {d.vendor ? ` · ${d.vendor}` : ''}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            d.onHideFromDiagram?.(d.deviceId);
          }}
          title="Ocultar en el esquema sin borrar del inventario"
          className="nodrag rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <EyeOff className="h-3 w-3" />
        </button>
      </div>

      {d.groupName && (
        <div className="mt-1 truncate text-[10px] font-medium text-purple-700 dark:text-purple-300">
          Armario/Grupo: {d.groupName}
        </div>
      )}

      {/* Líneas de direccionamiento IPv4 */}
      {visibleIps.length > 0 && (
        <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-1.5 dark:border-slate-800">
          {visibleIps.slice(0, 4).map((ip) => (
            <div
              key={ip.id}
              className="flex items-center justify-between gap-1 font-mono text-[10px]"
            >
              <span className="inline-flex items-center gap-1.5 truncate text-slate-800 dark:text-slate-200">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: ip.colorHex }}
                />
                {ip.display}
              </span>
              {d.showVlans && ip.vlanId !== undefined && (
                <span className="rounded bg-emerald-500/15 px-1 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                  V{ip.vlanId}
                </span>
              )}
            </div>
          ))}
          {visibleIps.length > 4 && (
            <span className="block text-[9px] text-slate-400">
              +{visibleIps.length - 4} IPs adicionales
            </span>
          )}
        </div>
      )}

      {/* Bocas / Handles individuales por puerto Ethernet/Serie cuando showInterfaces está activo */}
      {shownPorts.length > 0 && (
        <div className="mt-2 border-t border-slate-200/80 pt-1.5 dark:border-slate-800">
          <div className="flex flex-wrap gap-1">
            {shownPorts.map((port) => (
              <div
                key={port.interfaceId}
                className="relative inline-flex items-center rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`in-${port.interfaceId}`}
                  className="!-left-1 !h-2 !w-2 !border !border-white !bg-emerald-500"
                />
                <span>{port.label}</span>
                <Handle
                  type="source"
                  position={Position.Right}
                  id={`out-${port.interfaceId}`}
                  className="!-right-1 !h-2 !w-2 !border !border-white !bg-sky-500"
                />
              </div>
            ))}
          </div>
          {d.portHandles.length > maxInlinePorts && (
            <span className="mt-0.5 block text-[9px] text-slate-400">
              +{d.portHandles.length - maxInlinePorts} puertos más en ficha
            </span>
          )}
        </div>
      )}

      {/* Acciones rápidas al seleccionar */}
      {selected && (
        <div className="nodrag mt-2 flex items-center justify-between gap-1 border-t border-slate-200 pt-1.5 text-[10px] dark:border-slate-800">
          <button
            type="button"
            onClick={() => d.onSelectEdit?.(d.deviceId)}
            className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Editar ficha
          </button>
          <button
            type="button"
            onClick={() => d.onSelectIps?.(d.deviceId)}
            className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
          >
            Interfaces / IPs
          </button>
        </div>
      )}
    </div>
  );
});

DeviceTopologyNode.displayName = 'DeviceTopologyNode';

export const GroupContainerNode: React.FC<NodeProps> = memo(({ data, selected }) => {
  const g = data as GroupNodeData;

  return (
    <div
      className={`h-full w-full rounded-2xl border-2 border-dashed p-3 transition ${
        selected
          ? 'border-purple-500 bg-purple-500/10'
          : 'border-purple-500/40 bg-purple-500/[0.04] dark:border-purple-400/35 dark:bg-purple-500/[0.06]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/90 px-3 py-1.5 shadow-sm backdrop-blur-sm dark:bg-[#111921]/90">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              g.onToggleCollapse?.(g.groupId);
            }}
            className="nodrag rounded p-0.5 text-purple-600 hover:bg-purple-500/15 dark:text-purple-300"
            title={g.collapsed ? 'Desplegar agrupación' : 'Plegar agrupación'}
          >
            {g.collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          <FolderTree className="h-3.5 w-3.5 shrink-0 text-purple-500" />
          <div className="min-w-0">
            <span className="block truncate text-xs font-bold text-slate-900 dark:text-white">
              {g.name}
            </span>
            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
              {GROUP_TYPE_LABELS[g.groupType]} · {g.memberCount} equipo(s)
              {g.collapsed ? ' (plegado)' : ''}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            g.onHideGroup?.(g.groupId);
          }}
          title="Ocultar grupo y sus nodos sin eliminarlos"
          className="nodrag rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
});

GroupContainerNode.displayName = 'GroupContainerNode';

export const VlanBusNode: React.FC<NodeProps> = memo(({ data, selected }) => {
  const b = data as VlanBusNodeData;

  return (
    <div
      style={{
        width: `${b.width}px`,
        borderColor: b.color,
        backgroundColor: `${b.color}1F`,
      }}
      className={`flex h-11 items-center justify-between rounded-xl border-2 px-4 shadow-sm ${
        selected ? 'ring-2 ring-emerald-500' : ''
      }`}
    >
      <div className="flex items-center gap-2">
        <Box className="h-4 w-4" style={{ color: b.color }} />
        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
          {b.label}
        </span>
      </div>
      {selected && b.onDeleteBus && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            b.onDeleteBus?.(b.busId);
          }}
          className="nodrag rounded bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-500/25 dark:text-red-300"
        >
          Quitar barra
        </button>
      )}
    </div>
  );
});

VlanBusNode.displayName = 'VlanBusNode';
