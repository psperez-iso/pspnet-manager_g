import React, { memo } from 'react';
import {
  Handle,
  NodeResizer,
  Position,
  type NodeProps,
} from '@xyflow/react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  EyeOff,
  FolderTree,
  Layers,
  Pencil,
  Shield,
} from 'lucide-react';
import {
  GROUP_TYPE_LABELS,
  type ConnectionValidationState,
  type DeviceRole,
  type GroupType,
} from '../../domain/models/catalogs';
import type { RoleIconMapping } from '../../domain/models/entities';
import { PERIMETER_SLOTS } from '../../domain/topology/topologyEngine';
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';

export interface PortHandleItem {
  interfaceId: string;
  label: string;
  kind: string;
  vlanId?: number;
  validationState: ConnectionValidationState;
}

export interface EmbeddedChildDeviceItem {
  deviceId: string;
  name: string;
  role: DeviceRole;
  iconOverride?: string;
  textColor?: string;
  hasLeftCable?: boolean;
  hasRightCable?: boolean;
  ipLines: Array<{
    id: string;
    display: string;
    colorHex: string;
    isNat: boolean;
  }>;
}

export interface DeviceNodeData extends Record<string, unknown> {
  deviceId: string;
  name: string;
  role: DeviceRole;
  vendor: string;
  iconOverride?: string;
  textColor?: string;
  roleDefaultIcons?: RoleIconMapping;
  roleCustomLabels?: Record<string, string>;
  groupName?: string;
  natFirewallName?: string;
  isVirtual: boolean;
  isSwitchBus: boolean;
  isClusterBox?: boolean;
  clusteredCount?: number;
  customWidth?: number;
  editMode: boolean;
  showTechnicalIds: boolean;
  duplicateNameCount: number;
  ipLines: Array<{
    id: string;
    display: string;
    colorHex: string;
    isNat: boolean;
    vlanId?: number;
  }>;
  portHandles: PortHandleItem[];
  embeddedChildren: EmbeddedChildDeviceItem[];
  showInterfaces: boolean;
  showVlans: boolean;
  showNatIps: boolean;
  highlighted?: boolean;
  onSelectEdit?: (deviceId: string) => void;
  onSelectIps?: (deviceId: string) => void;
  onOpenClusterDetail?: (deviceId: string) => void;
  onHideFromDiagram?: (deviceId: string) => void;
  onResizeEnd?: (
    entityId: string,
    kind: 'device' | 'group' | 'bus',
    width: number,
    height: number
  ) => void;
  hoverDelayMs: number;
}

export interface GroupNodeData extends Record<string, unknown> {
  groupId: string;
  name: string;
  groupType: GroupType;
  collapsed: boolean;
  editMode: boolean;
  memberCount: number;
  onToggleCollapse?: (groupId: string) => void;
  onHideGroup?: (groupId: string) => void;
  onResizeEnd?: (
    entityId: string,
    kind: 'device' | 'group' | 'bus',
    width: number,
    height: number
  ) => void;
}

export interface VlanBusNodeData extends Record<string, unknown> {
  busId: string;
  label: string;
  color: string;
  width: number;
  editMode: boolean;
  onDeleteBus?: (busId: string) => void;
  onResizeEnd?: (
    entityId: string,
    kind: 'device' | 'group' | 'bus',
    width: number,
    height: number
  ) => void;
}

const SLOT_PERCENTAGES = ['12%', '25%', '38%', '50%', '62%', '75%', '88%'];

function renderPerimeterHandles(editMode: boolean) {
  const visibilityCls = editMode
    ? '!h-2.5 !w-2.5 !border !border-white opacity-75 hover:opacity-100 hover:scale-125 transition'
    : '!h-1 !w-1 !opacity-0 !pointer-events-none !border-0';

  return (
    <>
      <Handle
        type="target"
        position={Position.Top}
        id="default-in"
        style={{ left: '50%' }}
        className={`${visibilityCls} !bg-emerald-500`}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="default-out"
        style={{ left: '50%' }}
        className={`${visibilityCls} !bg-sky-500`}
      />

      {PERIMETER_SLOTS.map((slot) => {
        const pct = SLOT_PERCENTAGES[slot];
        return (
          <React.Fragment key={slot}>
            <Handle
              type="target"
              position={Position.Top}
              id={`perim-in-top-${slot}`}
              style={{ left: pct }}
              className={`${visibilityCls} !bg-emerald-500`}
            />
            <Handle
              type="source"
              position={Position.Top}
              id={`perim-out-top-${slot}`}
              style={{ left: pct }}
              className={`${visibilityCls} !bg-sky-500`}
            />
            <Handle
              type="target"
              position={Position.Bottom}
              id={`perim-in-bottom-${slot}`}
              style={{ left: pct }}
              className={`${visibilityCls} !bg-emerald-500`}
            />
            <Handle
              type="source"
              position={Position.Bottom}
              id={`perim-out-bottom-${slot}`}
              style={{ left: pct }}
              className={`${visibilityCls} !bg-sky-500`}
            />
            <Handle
              type="target"
              position={Position.Left}
              id={`perim-in-left-${slot}`}
              style={{ top: pct }}
              className={`${visibilityCls} !bg-emerald-500`}
            />
            <Handle
              type="source"
              position={Position.Left}
              id={`perim-out-left-${slot}`}
              style={{ top: pct }}
              className={`${visibilityCls} !bg-sky-500`}
            />
            <Handle
              type="target"
              position={Position.Right}
              id={`perim-in-right-${slot}`}
              style={{ top: pct }}
              className={`${visibilityCls} !bg-emerald-500`}
            />
            <Handle
              type="source"
              position={Position.Right}
              id={`perim-out-right-${slot}`}
              style={{ top: pct }}
              className={`${visibilityCls} !bg-sky-500`}
            />
          </React.Fragment>
        );
      })}
    </>
  );
}

function getPortPillSummaryClasses(st: ConnectionValidationState): string {
  if (st === 'suggested') {
    return 'border-amber-500/50 bg-amber-500/15 text-amber-900 dark:text-amber-200';
  }
  if (st === 'pending_validation') {
    return 'border-purple-500/50 bg-purple-500/15 text-purple-900 dark:text-purple-200';
  }
  return 'border-slate-300/80 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300';
}

export const DeviceTopologyNode: React.FC<NodeProps> = memo(({ data, selected }) => {
  const d = data as DeviceNodeData;

  const visibleIps = d.ipLines.filter((ip) => d.showNatIps || !ip.isNat);
  const topAccentColor = visibleIps[0]?.colorHex ?? '#10b981';
  const roleLabel = getRoleDisplayLabel(d.role, d.roleCustomLabels);

  // MODO 1: BARRA SWITCH HORIZONTAL
  if (d.isSwitchBus) {
    const nonConfirmedPorts = d.portHandles.filter(
      (p) => p.validationState !== 'confirmed'
    );

    return (
      <div
        style={{
          width: d.customWidth ? `${d.customWidth}px` : '480px',
          minWidth: '300px',
          borderColor: topAccentColor,
          backgroundColor: `${topAccentColor}14`,
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (d.editMode) d.onSelectEdit?.(d.deviceId);
        }}
        className={`group relative h-full rounded-2xl border-2 px-4 py-2.5 shadow-md transition dark:bg-[#132026] ${
          selected || d.highlighted ? 'ring-2 ring-emerald-500' : ''
        }`}
      >
        <NodeResizer
          isVisible={Boolean(d.editMode && selected)}
          minWidth={300}
          minHeight={68}
          lineClassName="!border-emerald-500"
          handleClassName="!h-3 !w-3 !rounded !border-2 !border-white !bg-emerald-500"
          onResizeEnd={(_evt, params) => {
            d.onResizeEnd?.(d.deviceId, 'device', params.width, params.height);
          }}
        />

        {renderPerimeterHandles(d.editMode)}

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DeviceIconBadge
              role={d.role}
              iconOverride={d.iconOverride}
              roleDefaultIcons={d.roleDefaultIcons}
              accentColor={d.textColor || topAccentColor}
            />
            <div>
              <div className="flex items-center gap-1.5">
                <span
                  style={d.textColor ? { color: d.textColor } : undefined}
                  className="text-xs font-extrabold tracking-wide text-slate-900 dark:text-white"
                >
                  {d.name}
                </span>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 uppercase dark:text-emerald-300">
                  Barra Switch
                </span>
                {d.showTechnicalIds && (
                  <span className="font-mono text-[9px] text-slate-500">
                    #{d.deviceId.slice(0, 6)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-700 dark:text-slate-200">
                {visibleIps.map((ip) => (
                  <span key={ip.id} className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: ip.colorHex }}
                    />
                    {ip.display}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {d.editMode && (
            <div className="nodrag flex items-center gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => d.onSelectEdit?.(d.deviceId)}
                className="rounded border border-slate-300 bg-white/80 px-2 py-0.5 font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Ficha
              </button>
              <button
                type="button"
                onClick={() => d.onSelectIps?.(d.deviceId)}
                className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-800 dark:text-sky-300"
              >
                IPs / Bocas
              </button>
            </div>
          )}
        </div>

        {nonConfirmedPorts.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {nonConfirmedPorts.map((p) => (
              <span
                key={p.interfaceId}
                className={`rounded border px-1.5 py-0.2 font-mono text-[9px] font-bold ${getPortPillSummaryClasses(p.validationState)}`}
              >
                {p.label} (pend.)
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  // MODO 2: CUADRO CONTRAÍDO PARA SERIES MASIVAS (ej. 20 Trackers en 1 cuadro con ventana emergente)
  if (d.isClusterBox || (d.clusteredCount && d.clusteredCount > 0)) {
    const count = d.clusteredCount ?? 0;
    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          d.onOpenClusterDetail?.(d.deviceId);
        }}
        className={`group relative min-w-[235px] max-w-[285px] cursor-pointer rounded-2xl border-2 border-amber-500/60 bg-white px-3.5 py-3 shadow-lg transition hover:border-amber-400 dark:bg-[#161f29] ${
          selected || d.highlighted ? 'ring-2 ring-emerald-500' : ''
        }`}
      >
        {renderPerimeterHandles(d.editMode)}

        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <DeviceIconBadge
              role={d.role}
              iconOverride={d.iconOverride}
              roleDefaultIcons={d.roleDefaultIcons}
              accentColor={d.textColor || '#f59e0b'}
            />
            <div>
              <span
                style={d.textColor ? { color: d.textColor } : undefined}
                className="block text-xs font-extrabold text-slate-900 dark:text-white"
              >
                {d.name}
              </span>
              <span className="block text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                Conjunto contraído · {count} dispositivos
              </span>
            </div>
          </div>
          <Layers className="h-4 w-4 shrink-0 text-amber-500" />
        </div>

        <div className="nodrag mt-2.5 flex items-center justify-between rounded-lg bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold text-amber-800 dark:text-amber-200">
          <span>1 línea troncal resumida</span>
          <span className="underline">Ver {count} equipos ↗</span>
        </div>
      </div>
    );
  }

  // MODO 3: DISPOSITIVO ESTÁNDAR + TARJETAS INTEGRADAS (iRMC CON TRAZO PROFUNDO HASTA SU SUB-CAJA)
  const nonConfirmedPorts = d.portHandles.filter(
    (p) => p.validationState !== 'confirmed'
  );

  const childHandleVisibility = d.editMode
    ? '!h-2.5 !w-2.5 !border !border-white opacity-85'
    : '!h-1 !w-1 !opacity-0 !pointer-events-none !border-0';

  return (
    <div
      style={{ borderTopColor: topAccentColor }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (d.editMode) d.onSelectEdit?.(d.deviceId);
      }}
      className={`group relative min-w-[225px] max-w-[280px] rounded-xl border border-t-4 bg-white px-3 py-2.5 shadow-md transition dark:bg-[#131d27] ${
        selected || d.highlighted
          ? 'border-emerald-500 ring-2 ring-emerald-500/40'
          : 'border-slate-300 dark:border-slate-700'
      }`}
    >
      {renderPerimeterHandles(d.editMode)}

      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <DeviceIconBadge
            role={d.role}
            iconOverride={d.iconOverride}
            roleDefaultIcons={d.roleDefaultIcons}
            accentColor={d.textColor || topAccentColor}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span
                title={d.name}
                style={d.textColor ? { color: d.textColor } : undefined}
                className="truncate text-xs font-bold text-slate-900 dark:text-white"
              >
                {d.name}
              </span>
              {d.duplicateNameCount > 1 && (
                <span className="rounded bg-sky-500/15 px-1 text-[9px] font-semibold text-sky-700 dark:text-sky-300">
                  ×{d.duplicateNameCount}
                </span>
              )}
              {d.showTechnicalIds && (
                <span className="font-mono text-[9px] text-slate-400">
                  #{d.deviceId.slice(0, 4)}
                </span>
              )}
            </div>
            <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
              {roleLabel}
              {d.vendor ? ` · ${d.vendor}` : ''}
            </span>
          </div>
        </div>

        {d.editMode && (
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
        )}
      </div>

      {d.natFirewallName && (
        <div className="mt-1 inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold text-sky-800 dark:text-sky-300">
          <Shield className="h-2.5 w-2.5" />
          <span>NAT vía {d.natFirewallName}</span>
        </div>
      )}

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
        </div>
      )}

      {nonConfirmedPorts.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {nonConfirmedPorts.map((p) => (
            <span
              key={p.interfaceId}
              className={`rounded border px-1.5 py-0.2 font-mono text-[9px] font-bold ${getPortPillSummaryClasses(p.validationState)}`}
            >
              {p.label}
            </span>
          ))}
        </div>
      )}

      {/* SUB-MÓDULOS INTEGRADOS CON PUENTE DE ENTRADA PROFUNDA PARA QUE EL CABLE TOQUE EL CUADRO DE iRMC */}
      {d.embeddedChildren.length > 0 && (
        <div className="nodrag mt-2 space-y-1.5 rounded-lg border border-purple-500/30 bg-purple-500/[0.06] p-2">
          <span className="block text-[9px] font-bold tracking-wider text-purple-800 uppercase dark:text-purple-300">
            Módulos / Tarjetas integradas ({d.embeddedChildren.length})
          </span>
          {d.embeddedChildren.map((child) => {
            const childIps = child.ipLines.filter(
              (ip) => d.showNatIps || !ip.isNat
            );
            const childRoleLbl = getRoleDisplayLabel(
              child.role,
              d.roleCustomLabels
            );

            return (
              <div
                key={child.deviceId}
                className="relative rounded-md border border-slate-300 bg-white/95 px-2 py-1.5 text-[10px] dark:border-slate-600 dark:bg-slate-900/95"
              >
                {/* Trazo visual profundo desde el borde exterior de Hyper-V hasta tocar la propia sub-tarjeta iRMC! */}
                {child.hasLeftCable && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -left-[22px] h-[2.2px] w-[22px] -translate-y-1/2 bg-emerald-500"
                  />
                )}
                {child.hasRightCable && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 -right-[22px] h-[2.2px] w-[22px] -translate-y-1/2 bg-emerald-500"
                  />
                )}

                {/* Handles situados exactamente en el borde exterior de Hyper-V pero alineados con el centro de iRMC y unidos por el puente verde de arriba */}
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`child-in-left-${child.deviceId}`}
                  style={{ left: '-22px', top: '50%' }}
                  className={`${childHandleVisibility} !bg-emerald-500`}
                />
                <Handle
                  type="source"
                  position={Position.Left}
                  id={`child-out-left-${child.deviceId}`}
                  style={{ left: '-22px', top: '50%' }}
                  className={`${childHandleVisibility} !bg-sky-500`}
                />
                <Handle
                  type="target"
                  position={Position.Right}
                  id={`child-in-right-${child.deviceId}`}
                  style={{ right: '-22px', top: '50%' }}
                  className={`${childHandleVisibility} !bg-emerald-500`}
                />
                <Handle
                  type="source"
                  position={Position.Right}
                  id={`child-out-right-${child.deviceId}`}
                  style={{ right: '-22px', top: '50%' }}
                  className={`${childHandleVisibility} !bg-sky-500`}
                />

                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <DeviceIconBadge
                      role={child.role}
                      iconOverride={child.iconOverride}
                      roleDefaultIcons={d.roleDefaultIcons}
                      accentColor={child.textColor || '#10b981'}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <span
                        style={
                          child.textColor ? { color: child.textColor } : undefined
                        }
                        className="block truncate font-bold text-slate-900 dark:text-white"
                      >
                        {child.name}
                      </span>
                      <span className="block truncate text-[9px] text-slate-500">
                        {childRoleLbl}
                      </span>
                    </div>
                  </div>
                  {d.editMode && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          d.onSelectIps?.(child.deviceId);
                        }}
                        className="rounded bg-sky-500/15 px-1 text-[9px] font-semibold text-sky-700 dark:text-sky-300"
                        title={`IPs y bocas de ${child.name}`}
                      >
                        IPs
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          d.onSelectEdit?.(child.deviceId);
                        }}
                        className="rounded p-0.5 text-slate-500 hover:text-emerald-600"
                        title={`Editar ${child.name}`}
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  )}
                </div>
                {childIps.length > 0 && (
                  <div className="mt-1 space-y-0.5 font-mono text-[9px] text-slate-700 dark:text-slate-300">
                    {childIps.map((cip) => (
                      <div key={cip.id} className="flex items-center gap-1 truncate">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cip.colorHex }}
                        />
                        <span>{cip.display}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {d.editMode && selected && (
        <div className="nodrag mt-2 flex items-center justify-between gap-1 border-t border-slate-200 pt-1.5 text-[10px] dark:border-slate-800">
          <button
            type="button"
            onClick={() => d.onSelectEdit?.(d.deviceId)}
            className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Editar ficha / cables
          </button>
          <button
            type="button"
            onClick={() => d.onSelectIps?.(d.deviceId)}
            className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
          >
            Puertos / IPs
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
      className={`relative h-full w-full rounded-2xl border-2 border-dashed p-3 transition ${
        selected && g.editMode
          ? 'border-purple-500 bg-purple-500/10'
          : 'border-purple-500/40 bg-purple-500/[0.04] dark:border-purple-400/35 dark:bg-purple-500/[0.06]'
      }`}
    >
      {!g.collapsed && g.editMode && (
        <NodeResizer
          isVisible={Boolean(selected)}
          minWidth={260}
          minHeight={150}
          lineClassName="!border-purple-500"
          handleClassName="!h-3 !w-3 !rounded !border-2 !border-white !bg-purple-500"
          onResizeEnd={(_evt, params) => {
            g.onResizeEnd?.(g.groupId, 'group', params.width, params.height);
          }}
        />
      )}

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
              {GROUP_TYPE_LABELS[g.groupType]} · {g.memberCount} eq.
            </span>
          </div>
        </div>

        {g.editMode && (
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
        )}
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
      className={`relative flex h-11 items-center justify-between rounded-xl border-2 px-4 shadow-sm ${
        selected && b.editMode ? 'ring-2 ring-emerald-500' : ''
      }`}
    >
      {b.editMode && (
        <NodeResizer
          isVisible={Boolean(selected)}
          minWidth={220}
          minHeight={40}
          lineClassName="!border-emerald-500"
          handleClassName="!h-3 !w-3 !rounded !border-2 !border-white !bg-emerald-500"
          onResizeEnd={(_evt, params) => {
            b.onResizeEnd?.(b.busId, 'bus', params.width, params.height);
          }}
        />
      )}

      <div className="flex items-center gap-2">
        <Box className="h-4 w-4" style={{ color: b.color }} />
        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
          {b.label}
        </span>
      </div>
      {b.editMode && selected && b.onDeleteBus && (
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
