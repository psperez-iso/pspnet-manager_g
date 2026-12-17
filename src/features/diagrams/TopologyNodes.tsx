import React, { memo, useState } from 'react';
import {
  Handle,
  NodeResizer,
  Position,
  type NodeProps,
} from '@xyflow/react';
import {
  AlignCenterHorizontal,
  Box,
  ChevronDown,
  ChevronRight,
  EyeOff,
  FolderTree,
  Layers,
  Palette,
  Check,
  Link2,
  Pencil,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  GROUP_TYPE_LABELS,
  type ConnectionValidationState,
  type DeviceRole,
  type GroupType,
} from '../../domain/models/catalogs';
import type {
  CabinetBorderStyle,
  CabinetVisualStyleOverride,
  CustomDeviceTypeDefinition,
  CustomRealisticIconDefinition,
  RoleIconMapping,
} from '../../domain/models/entities';
import {
  MULTI_VLAN_SLOTS,
  PERIMETER_SLOTS,
} from '../../domain/topology/topologyEngine';
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';
import {
  RealisticDeviceIllustration,
  resolveRealisticIconSpec,
} from '../../components/ui/RealisticNetworkIcons';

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
  role: DeviceRole | string;
  iconOverride?: string;
  realisticIconOverride?: string;
  textColor?: string;
  hasLeftCable?: boolean;
  hasRightCable?: boolean;
  hasAnyConnection?: boolean;
  ipLines: Array<{
    id: string;
    display: string;
    colorHex: string;
    isNat: boolean;
  }>;
}

export interface SwitchVlanZoneVisual {
  zoneKey: string;
  vlanTitle: string;
  switchIpDisplay?: string;
  colorHex: string;
}

export interface DeviceNodeData extends Record<string, unknown> {
  deviceId: string;
  name: string;
  role: DeviceRole | string;
  vendor: string;
  iconOverride?: string;
  realisticIconOverride?: string;
  textColor?: string;
  roleDefaultIcons?: RoleIconMapping;
  realisticRoleIcons?: RoleIconMapping;
  realisticCatalogCustomImages?: Record<string, string>;
  customRealisticIcons?: CustomRealisticIconDefinition[];
  isSimpleDiagramMode?: boolean;
  roleCustomLabels?: Record<string, string>;
  customDeviceTypes?: CustomDeviceTypeDefinition[];
  clusterBoxColorHex?: string;
  groupName?: string;
  natFirewallName?: string;
  isVirtual: boolean;
  isSwitchBus: boolean;
  switchVlanZones?: SwitchVlanZoneVisual[];
  isClusterBox?: boolean;
  clusteredCount?: number;
  customWidth?: number;
  editMode: boolean;
  showDeviceNames: boolean;
  showDeviceIps: boolean;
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
  onDeleteFromDiagram?: (deviceId: string) => void;
  onResizeEnd?: (
    entityId: string,
    kind: 'device' | 'group' | 'bus' | 'plant_frame',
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
  canStyleCabinet?: boolean;
  memberCount: number;
  defaultColorHex?: string;
  defaultBorderStyle?: CabinetBorderStyle;
  styleOverride?: CabinetVisualStyleOverride;
  onToggleCollapse?: (groupId: string) => void;
  onHideGroup?: (groupId: string) => void;
  onCompactCabinet?: (groupId: string) => void;
  onEditCabinetStyle?: (groupId: string) => void;
  onResizeEnd?: (
    entityId: string,
    kind: 'device' | 'group' | 'bus' | 'plant_frame',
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
    kind: 'device' | 'group' | 'bus' | 'plant_frame',
    width: number,
    height: number
  ) => void;
}

const SLOT_PERCENTAGES = ['12%', '25%', '38%', '50%', '62%', '75%', '88%'];
const MULTI_VLAN_8_PERCENTAGES = [
  '9%',
  '20%',
  '31%',
  '42%',
  '58%',
  '69%',
  '80%',
  '91%',
];

interface OuterBoxHandleOffsets {
  top?: string;
  bottom?: string;
  left?: string;
  right?: string;
}

interface PerimeterHandleColorOptions {
  networkColors?: string[];
  vlanZones?: SwitchVlanZoneVisual[];
  omitSides?: ReadonlySet<'top' | 'bottom' | 'left' | 'right'>;
  outerOffsets?: OuterBoxHandleOffsets;
}

function renderPerimeterHandles(
  editMode: boolean,
  useMultiVlan8Slots = false,
  colorOpts?: PerimeterHandleColorOptions
) {
  const visibilityCls = editMode
    ? '!h-2.5 !w-2.5 !border !border-white opacity-90 hover:opacity-100 hover:scale-125 transition'
    : '!h-1 !w-1 !opacity-0 !pointer-events-none !border-0';

  const hiddenCls = '!h-1 !w-1 !opacity-0 !pointer-events-none !border-0';
  const topBotSlots = useMultiVlan8Slots ? MULTI_VLAN_SLOTS : PERIMETER_SLOTS;
  const topBotPcts = useMultiVlan8Slots
    ? MULTI_VLAN_8_PERCENTAGES
    : SLOT_PERCENTAGES;

  const hasCustomNetColors = Boolean(
    (colorOpts?.vlanZones && colorOpts.vlanZones.length > 0) ||
      (colorOpts?.networkColors && colorOpts.networkColors.length > 0)
  );

  const pickTopBottomColor = (slotIndex: number): string | undefined => {
    if (colorOpts?.vlanZones && colorOpts.vlanZones.length >= 2) {
      const ratio = slotIndex / Math.max(1, topBotSlots.length);
      const zIdx = Math.min(
        colorOpts.vlanZones.length - 1,
        Math.floor(ratio * colorOpts.vlanZones.length)
      );
      return colorOpts.vlanZones[zIdx]?.colorHex;
    }
    const palette = colorOpts?.networkColors;
    if (palette && palette.length > 0) {
      const cIdx = Math.min(
        palette.length - 1,
        Math.floor((slotIndex / Math.max(1, topBotSlots.length)) * palette.length)
      );
      return palette[cIdx];
    }
    return undefined;
  };

  const pickSideColor = (
    side: 'left' | 'right',
    slotIndex: number
  ): string | undefined => {
    if (colorOpts?.vlanZones && colorOpts.vlanZones.length >= 2) {
      return side === 'left'
        ? colorOpts.vlanZones[0]?.colorHex
        : colorOpts.vlanZones[colorOpts.vlanZones.length - 1]?.colorHex;
    }
    const palette = colorOpts?.networkColors;
    if (palette && palette.length > 0) {
      if (palette.length === 1) return palette[0];
      const cIdx = Math.min(
        palette.length - 1,
        Math.floor(
          (slotIndex / Math.max(1, PERIMETER_SLOTS.length)) * palette.length
        )
      );
      return palette[cIdx];
    }
    return undefined;
  };

  const defaultColor = pickTopBottomColor(Math.floor(topBotSlots.length / 2));
  const omit = colorOpts?.omitSides;
  const off = colorOpts?.outerOffsets;

  return (
    <>
      {!omit?.has('top') && (
        <Handle
          type="target"
          position={Position.Top}
          id="default-in"
          style={{
            left: useMultiVlan8Slots ? '20%' : '50%',
            ...(off?.top ? { top: off.top } : {}),
            ...(defaultColor ? { backgroundColor: defaultColor } : {}),
          }}
          className={`${useMultiVlan8Slots ? hiddenCls : visibilityCls} ${hasCustomNetColors ? '' : '!bg-emerald-500'}`}
        />
      )}
      {!omit?.has('bottom') && (
        <Handle
          type="source"
          position={Position.Bottom}
          id="default-out"
          style={{
            left: useMultiVlan8Slots ? '20%' : '50%',
            ...(off?.bottom ? { bottom: off.bottom, top: 'auto' } : {}),
            ...(defaultColor ? { backgroundColor: defaultColor } : {}),
          }}
          className={`${useMultiVlan8Slots ? hiddenCls : visibilityCls} ${hasCustomNetColors ? '' : '!bg-sky-500'}`}
        />
      )}

      {topBotSlots.map((slot, idx) => {
        const pct = topBotPcts[slot];
        const slotColor = pickTopBottomColor(idx);
        return (
          <React.Fragment key={`tb-${slot}`}>
            {!omit?.has('top') && (
              <>
                <Handle
                  type="target"
                  position={Position.Top}
                  id={`perim-in-top-${slot}`}
                  style={{
                    left: pct,
                    ...(off?.top ? { top: off.top } : {}),
                    ...(slotColor ? { backgroundColor: slotColor } : {}),
                  }}
                  className={`${visibilityCls} ${slotColor ? '' : '!bg-emerald-500'}`}
                />
                <Handle
                  type="source"
                  position={Position.Top}
                  id={`perim-out-top-${slot}`}
                  style={{
                    left: pct,
                    ...(off?.top ? { top: off.top } : {}),
                    ...(slotColor ? { backgroundColor: slotColor } : {}),
                  }}
                  className={`${visibilityCls} ${slotColor ? '' : '!bg-sky-500'}`}
                />
              </>
            )}
            {!omit?.has('bottom') && (
              <>
                <Handle
                  type="target"
                  position={Position.Bottom}
                  id={`perim-in-bottom-${slot}`}
                  style={{
                    left: pct,
                    ...(off?.bottom ? { bottom: off.bottom, top: 'auto' } : {}),
                    ...(slotColor ? { backgroundColor: slotColor } : {}),
                  }}
                  className={`${visibilityCls} ${slotColor ? '' : '!bg-emerald-500'}`}
                />
                <Handle
                  type="source"
                  position={Position.Bottom}
                  id={`perim-out-bottom-${slot}`}
                  style={{
                    left: pct,
                    ...(off?.bottom ? { bottom: off.bottom, top: 'auto' } : {}),
                    ...(slotColor ? { backgroundColor: slotColor } : {}),
                  }}
                  className={`${visibilityCls} ${slotColor ? '' : '!bg-sky-500'}`}
                />
              </>
            )}
          </React.Fragment>
        );
      })}

      {PERIMETER_SLOTS.map((slot, idx) => {
        const pct = SLOT_PERCENTAGES[slot];
        const leftCol = pickSideColor('left', idx);
        const rightCol = pickSideColor('right', idx);
        return (
          <React.Fragment key={`lr-${slot}`}>
            {!omit?.has('left') && (
              <>
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`perim-in-left-${slot}`}
                  style={{
                    top: pct,
                    ...(off?.left ? { left: off.left } : {}),
                    ...(leftCol ? { backgroundColor: leftCol } : {}),
                  }}
                  className={`${visibilityCls} ${leftCol ? '' : '!bg-emerald-500'}`}
                />
                <Handle
                  type="source"
                  position={Position.Left}
                  id={`perim-out-left-${slot}`}
                  style={{
                    top: pct,
                    ...(off?.left ? { left: off.left } : {}),
                    ...(leftCol ? { backgroundColor: leftCol } : {}),
                  }}
                  className={`${visibilityCls} ${leftCol ? '' : '!bg-sky-500'}`}
                />
              </>
            )}
            {!omit?.has('right') && (
              <>
                <Handle
                  type="target"
                  position={Position.Right}
                  id={`perim-in-right-${slot}`}
                  style={{
                    top: pct,
                    ...(off?.right ? { right: off.right, left: 'auto' } : {}),
                    ...(rightCol ? { backgroundColor: rightCol } : {}),
                  }}
                  className={`${visibilityCls} ${rightCol ? '' : '!bg-emerald-500'}`}
                />
                <Handle
                  type="source"
                  position={Position.Right}
                  id={`perim-out-right-${slot}`}
                  style={{
                    top: pct,
                    ...(off?.right ? { right: off.right, left: 'auto' } : {}),
                    ...(rightCol ? { backgroundColor: rightCol } : {}),
                  }}
                  className={`${visibilityCls} ${rightCol ? '' : '!bg-sky-500'}`}
                />
              </>
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}


function renderSimpleFourHandles(
  editMode: boolean,
  omitSides?: ReadonlySet<'top' | 'bottom' | 'left' | 'right'>,
  outerOffsets?: OuterBoxHandleOffsets
) {
  const visibilityCls = editMode
    ? '!h-2.5 !w-2.5 !border !border-white opacity-85 hover:opacity-100 hover:scale-125 transition'
    : '!h-1 !w-1 !opacity-0 !pointer-events-none !border-0';

  return (
    <>
      {!omitSides?.has('top') && (
        <>
          <Handle
            type="target"
            position={Position.Top}
            id="perim-in-top-3"
            style={{
              left: '50%',
              ...(outerOffsets?.top ? { top: outerOffsets.top } : {}),
            }}
            className={`${visibilityCls} !bg-emerald-500`}
          />
          <Handle
            type="source"
            position={Position.Top}
            id="perim-out-top-3"
            style={{
              left: '50%',
              ...(outerOffsets?.top ? { top: outerOffsets.top } : {}),
            }}
            className={`${visibilityCls} !bg-sky-500`}
          />
        </>
      )}
      {!omitSides?.has('bottom') && (
        <>
          <Handle
            type="target"
            position={Position.Bottom}
            id="perim-in-bottom-3"
            style={{
              left: '50%',
              ...(outerOffsets?.bottom
                ? { bottom: outerOffsets.bottom, top: 'auto' }
                : {}),
            }}
            className={`${visibilityCls} !bg-emerald-500`}
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="perim-out-bottom-3"
            style={{
              left: '50%',
              ...(outerOffsets?.bottom
                ? { bottom: outerOffsets.bottom, top: 'auto' }
                : {}),
            }}
            className={`${visibilityCls} !bg-sky-500`}
          />
        </>
      )}
      {!omitSides?.has('left') && (
        <>
          <Handle
            type="target"
            position={Position.Left}
            id="perim-in-left-3"
            style={{
              top: '50%',
              ...(outerOffsets?.left ? { left: outerOffsets.left } : {}),
            }}
            className={`${visibilityCls} !bg-emerald-500`}
          />
          <Handle
            type="source"
            position={Position.Left}
            id="perim-out-left-3"
            style={{
              top: '50%',
              ...(outerOffsets?.left ? { left: outerOffsets.left } : {}),
            }}
            className={`${visibilityCls} !bg-sky-500`}
          />
        </>
      )}
      {!omitSides?.has('right') && (
        <>
          <Handle
            type="target"
            position={Position.Right}
            id="perim-in-right-3"
            style={{
              top: '50%',
              ...(outerOffsets?.right
                ? { right: outerOffsets.right, left: 'auto' }
                : {}),
            }}
            className={`${visibilityCls} !bg-emerald-500`}
          />
          <Handle
            type="source"
            position={Position.Right}
            id="perim-out-right-3"
            style={{
              top: '50%',
              ...(outerOffsets?.right
                ? { right: outerOffsets.right, left: 'auto' }
                : {}),
            }}
            className={`${visibilityCls} !bg-sky-500`}
          />
        </>
      )}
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
  return 'border-slate-300/80 bg-slate-50 text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300';
}

export const DeviceTopologyNode: React.FC<NodeProps> = memo(({ data, selected }) => {
  const d = data as DeviceNodeData;

  const visibleIps = d.showDeviceIps
    ? d.ipLines.filter((ip) => d.showNatIps || !ip.isNat)
    : [];
  const allIpsForColor = d.ipLines.filter((ip) => d.showNatIps || !ip.isNat);
  const topAccentColor = allIpsForColor[0]?.colorHex ?? '#10b981';
  const distinctDeviceNetColors = Array.from(
    new Set(allIpsForColor.map((ip) => ip.colorHex))
  );
  const effectiveNetColors =
    distinctDeviceNetColors.length > 0
      ? distinctDeviceNetColors
      : [topAccentColor];
  const roleLabel = getRoleDisplayLabel(
    d.role,
    d.roleCustomLabels,
    d.customDeviceTypes
  );
  const pureIconOnlyMode = !d.showDeviceNames && !d.showDeviceIps;

  // ESQUEMA DE RED SIMPLE:
  // - 4 puntos de unión (arriba, abajo, izq, dcha) en equipos no-Switch; Switch unificado sin VLANs
  // - Muestra TODAS las IPs del equipo al marcar «IPs»
  // - Representa los módulos alojados con conexión (ej. iRMC junto a Hyper-V) unidos como un solo bloque inseparable cada uno con su línea
  if (d.isSimpleDiagramMode) {
    const realisticSpec = resolveRealisticIconSpec(
      d.isClusterBox ? 'device_cluster' : d.role,
      d.realisticRoleIcons,
      d.realisticCatalogCustomImages,
      d.customRealisticIcons,
      d.realisticIconOverride
    );
    const simpleIps = d.showDeviceIps ? d.ipLines : [];
    const linkedHostedChildren = d.embeddedChildren.filter(
      (ch) => ch.hasAnyConnection
    );

    const hasHostedBox = linkedHostedChildren.length > 0;
    const hostOmitSides = hasHostedBox
      ? (new Set(['right']) as ReadonlySet<'top' | 'bottom' | 'left' | 'right'>)
      : undefined;
    const hostOuterOffsets: OuterBoxHandleOffsets | undefined = hasHostedBox
      ? { top: '-8px', bottom: '-6px', left: '-10px' }
      : undefined;

    const childHandleCls = d.editMode
      ? '!h-2.5 !w-2.5 !border !border-white opacity-85 hover:opacity-100 hover:scale-125 transition'
      : '!h-1 !w-1 !opacity-0 !pointer-events-none !border-0';

    return (
      <div
        onClick={(e) => {
          if (d.isClusterBox) {
            e.stopPropagation();
            d.onOpenClusterDetail?.(d.deviceId);
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (d.editMode) d.onSelectEdit?.(d.deviceId);
        }}
        className={`group relative flex gap-2 px-1 py-0.5 transition ${
          hasHostedBox ? 'items-stretch' : 'items-start'
        } ${
          selected || d.highlighted
            ? 'rounded-xl ring-2 ring-emerald-500/80'
            : ''
        } ${
          hasHostedBox
            ? 'rounded-2xl border border-dashed border-sky-500/45 bg-sky-500/[0.04] px-2.5 pt-2 pb-1.5 dark:bg-[#182230]'
            : ''
        }`}
      >
        <div className="relative flex flex-col items-center justify-center">
          {d.isSwitchBus ||
          d.role === 'switch' ||
          d.role === 'embedded_switch' ||
          d.role === 'embedded_server' ||
          d.role === 'router' ||
          d.role === 'firewall' ||
          (d.role === 'lonwork' &&
            d.realisticIconOverride !== 'real_lon_u60' &&
            d.iconOverride !== 'lon_u60')
            ? renderPerimeterHandles(d.editMode, false, {
                omitSides: hostOmitSides,
                outerOffsets: hostOuterOffsets,
              })
            : renderSimpleFourHandles(
                d.editMode,
                hostOmitSides,
                hostOuterOffsets
              )}

          <RealisticDeviceIllustration
            spec={realisticSpec}
            className={d.isSwitchBus ? 'h-14 w-28' : 'h-16 w-20'}
          />

          {d.isClusterBox && (d.clusteredCount ?? 0) > 0 && (
            <span className="mt-0.5 rounded-full bg-amber-500/90 px-1.5 py-0.2 text-[9px] font-extrabold text-slate-950 shadow">
              ×{d.clusteredCount}
            </span>
          )}

          {d.showDeviceNames && (
            <span
              style={d.textColor ? { color: d.textColor } : undefined}
              className="mt-1 max-w-[130px] truncate text-center text-[11px] font-bold text-slate-900 drop-shadow-sm dark:text-white"
            >
              {d.name}
            </span>
          )}

          {simpleIps.length > 0 && (
            <div className="mt-0.5 flex flex-col items-center font-mono text-[9px] font-semibold text-slate-700 dark:text-slate-200">
              {simpleIps.slice(0, 3).map((ip) => (
                <span key={ip.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: ip.colorHex }}
                  />
                  {ip.display}
                </span>
              ))}
            </div>
          )}
        </div>

        {linkedHostedChildren.map((ch, cIdx) => {
          const isLastHostedChild = cIdx === linkedHostedChildren.length - 1;
          const childRealisticSpec = resolveRealisticIconSpec(
            ch.role,
            d.realisticRoleIcons,
            d.realisticCatalogCustomImages,
            d.customRealisticIcons,
            ch.realisticIconOverride
          );
          const chIps = d.showDeviceIps ? ch.ipLines : [];
          return (
            <React.Fragment key={ch.deviceId}>
              <div className="flex flex-col items-center justify-center self-center">
                <div className="h-[2px] w-3.5 bg-sky-400/80" />
                <span className="mt-0.5 rounded bg-sky-500/20 px-1 py-0.2 text-[7.5px] font-bold tracking-tight text-sky-600 uppercase dark:text-sky-300">
                  Alojado
                </span>
              </div>

              <div className="relative flex flex-col items-center justify-center">
                {/* Solo puntos de unión EXTERIORES al recuadro discontinuo (nunca puntos interiores entre Hyper-V e iRMC) */}
                <Handle
                  type="target"
                  position={Position.Top}
                  id={`child-in-top-${ch.deviceId}`}
                  style={{ left: '50%', top: '-8px' }}
                  className={`${childHandleCls} !bg-emerald-500`}
                />
                <Handle
                  type="source"
                  position={Position.Top}
                  id={`child-out-top-${ch.deviceId}`}
                  style={{ left: '50%', top: '-8px' }}
                  className={`${childHandleCls} !bg-sky-500`}
                />
                <Handle
                  type="target"
                  position={Position.Bottom}
                  id={`child-in-bottom-${ch.deviceId}`}
                  style={{ left: '50%', bottom: '-6px', top: 'auto' }}
                  className={`${childHandleCls} !bg-emerald-500`}
                />
                <Handle
                  type="source"
                  position={Position.Bottom}
                  id={`child-out-bottom-${ch.deviceId}`}
                  style={{ left: '50%', bottom: '-6px', top: 'auto' }}
                  className={`${childHandleCls} !bg-sky-500`}
                />
                {isLastHostedChild && (
                  <>
                    <Handle
                      type="target"
                      position={Position.Right}
                      id={`child-in-right-${ch.deviceId}`}
                      style={{ right: '-10px', left: 'auto', top: '50%' }}
                      className={`${childHandleCls} !bg-emerald-500`}
                    />
                    <Handle
                      type="source"
                      position={Position.Right}
                      id={`child-out-right-${ch.deviceId}`}
                      style={{ right: '-10px', left: 'auto', top: '50%' }}
                      className={`${childHandleCls} !bg-sky-500`}
                    />
                  </>
                )}

                <RealisticDeviceIllustration
                  spec={childRealisticSpec}
                  className="h-12 w-14"
                />

                {d.showDeviceNames && (
                  <span
                    style={ch.textColor ? { color: ch.textColor } : undefined}
                    className="mt-1 max-w-[110px] truncate text-center text-[10.5px] font-bold text-slate-900 dark:text-white"
                  >
                    {ch.name}
                  </span>
                )}

                {chIps.length > 0 && (
                  <div className="mt-0.5 flex flex-col items-center font-mono text-[8.5px] font-semibold text-slate-700 dark:text-slate-200">
                    {chIps.slice(0, 2).map((cip) => (
                      <span key={cip.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cip.colorHex }}
                        />
                        {cip.display}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </React.Fragment>
          );
        })}

        {d.editMode && selected && d.onDeleteFromDiagram && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              d.onDeleteFromDiagram?.(d.deviceId);
            }}
            title="Eliminar dispositivo"
            className="nodrag absolute -top-2 -right-2 rounded-full bg-red-600 p-1 text-white shadow"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    );
  }

  // MODO COMPACTO EN CON/SIN ARMARIOS SI SE DESMARCAN NOMBRES E IPs
  if (pureIconOnlyMode && !d.isSwitchBus) {
    const badgeAccent = d.isClusterBox
      ? d.clusterBoxColorHex || '#f59e0b'
      : d.textColor || topAccentColor;

    return (
      <div
        onClick={(e) => {
          if (d.isClusterBox) {
            e.stopPropagation();
            d.onOpenClusterDetail?.(d.deviceId);
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (d.editMode) d.onSelectEdit?.(d.deviceId);
        }}
        style={{ borderColor: badgeAccent }}
        className={`group relative flex h-16 w-16 items-center justify-center rounded-2xl border-2 bg-white shadow-md transition dark:bg-[#182230] ${
          selected || d.highlighted ? 'ring-2 ring-emerald-500' : ''
        }`}
      >
        {renderPerimeterHandles(d.editMode)}
        <DeviceIconBadge
          role={d.role}
          iconOverride={d.iconOverride}
          roleDefaultIcons={d.roleDefaultIcons}
          customDeviceTypes={d.customDeviceTypes}
          accentColor={badgeAccent}
        />
      </div>
    );
  }

  // MODO 1: BARRA SWITCH HORIZONTAL (CON SOPORTE MULTI-VLAN BICOLOR / MULTICOLOR!)
  if (d.isSwitchBus) {
    const multiZones =
      d.switchVlanZones && d.switchVlanZones.length >= 2
        ? d.switchVlanZones
        : null;

    if (multiZones) {
      return (
        <div
          style={{ minWidth: '360px' }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (d.editMode) d.onSelectEdit?.(d.deviceId);
          }}
          className={`group relative h-full w-full overflow-visible rounded-2xl bg-white shadow-md transition dark:bg-[#121a24] ${
            selected || d.highlighted ? 'ring-2 ring-emerald-500' : ''
          }`}
        >
          <NodeResizer
            isVisible={Boolean(d.editMode && selected)}
            minWidth={360}
            minHeight={64}
            lineClassName="!border-emerald-500"
            handleClassName="!h-3 !w-3 !rounded !border-2 !border-white !bg-emerald-500"
            onResizeEnd={(_evt, params) => {
              d.onResizeEnd?.(d.deviceId, 'device', params.width, params.height);
            }}
          />

          {renderPerimeterHandles(d.editMode, true, { vlanZones: multiZones })}

          {/* Barra dividida por tramos coloreados según cada VLAN configurada en el Switch (ej. VLAN ENEL verde a la izq. | VLAN ISOTROL naranja a la dcha.) */}
          <div className="flex h-full w-full items-stretch overflow-hidden rounded-2xl">
            {multiZones.map((zone, zIdx) => (
              <div
                key={zone.zoneKey}
                style={{
                  borderColor: zone.colorHex,
                  backgroundColor: `${zone.colorHex}1C`,
                }}
                className={`flex flex-1 flex-col justify-center border-2 px-3.5 py-2 ${
                  zIdx === 0
                    ? 'rounded-l-2xl border-r'
                    : zIdx === multiZones.length - 1
                      ? 'rounded-r-2xl border-l'
                      : 'border-x'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {zIdx === 0 && (
                      <DeviceIconBadge
                        role={d.role}
                        iconOverride={d.iconOverride}
                        roleDefaultIcons={d.roleDefaultIcons}
                        customDeviceTypes={d.customDeviceTypes}
                        accentColor={d.textColor || zone.colorHex}
                        size="sm"
                      />
                    )}
                    {d.showDeviceNames ? (
                      <span className="text-[11px] font-extrabold tracking-wide text-slate-900 dark:text-white">
                        {zIdx === 0 && (
                          <span
                            style={
                              d.textColor ? { color: d.textColor } : undefined
                            }
                          >
                            {d.name}{' '}
                          </span>
                        )}
                        {d.showVlans && (
                          <span style={{ color: zone.colorHex }}>
                            {zIdx === 0 ? `· ${zone.vlanTitle}` : zone.vlanTitle}
                          </span>
                        )}
                      </span>
                    ) : (
                      d.showVlans && (
                        <span
                          style={{ color: zone.colorHex }}
                          className="text-[11px] font-extrabold tracking-wide"
                        >
                          {zone.vlanTitle}
                        </span>
                      )
                    )}
                  </div>
                </div>

                {d.showDeviceIps && zone.switchIpDisplay && (
                  <span className="mt-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:text-slate-200">
                    {zone.switchIpDisplay}
                  </span>
                )}
              </div>
            ))}
          </div>

          {d.editMode && (
            <div className="nodrag absolute -top-3 right-2 flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-[9px] shadow dark:border-[#2a3a4e] dark:bg-[#182230]">
              <button
                type="button"
                title="Editar dispositivo y bocas"
                onClick={() => d.onSelectEdit?.(d.deviceId)}
                className="inline-flex items-center gap-0.5 font-semibold text-slate-700 hover:text-emerald-600 hover:underline dark:text-slate-200 dark:hover:text-emerald-400"
              >
                <Pencil className="h-2.5 w-2.5" />
                <span>Ficha</span>
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => d.onSelectIps?.(d.deviceId)}
                className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
              >
                VLANs/IPs
              </button>
              {selected && d.onDeleteFromDiagram && (
                <>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => d.onDeleteFromDiagram?.(d.deviceId)}
                    className="font-semibold text-red-600 hover:underline dark:text-red-400"
                  >
                    Borrar
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      );
    }

    const nonConfirmedPorts = d.portHandles.filter(
      (p) => p.validationState !== 'confirmed'
    );

    return (
      <div
        style={{
          minWidth: '300px',
          borderColor: topAccentColor,
          backgroundColor: `${topAccentColor}14`,
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (d.editMode) d.onSelectEdit?.(d.deviceId);
        }}
        className={`group relative h-full w-full rounded-2xl border-2 px-4 py-2.5 shadow-md transition dark:bg-[#182230] ${
          selected || d.highlighted ? 'ring-2 ring-emerald-500' : ''
        }`}
      >
        <NodeResizer
          isVisible={Boolean(d.editMode && selected)}
          minWidth={300}
          minHeight={64}
          lineClassName="!border-emerald-500"
          handleClassName="!h-3 !w-3 !rounded !border-2 !border-white !bg-emerald-500"
          onResizeEnd={(_evt, params) => {
            d.onResizeEnd?.(d.deviceId, 'device', params.width, params.height);
          }}
        />

        {renderPerimeterHandles(d.editMode, false, {
          networkColors: effectiveNetColors,
        })}

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <DeviceIconBadge
              role={d.role}
              iconOverride={d.iconOverride}
              roleDefaultIcons={d.roleDefaultIcons}
              customDeviceTypes={d.customDeviceTypes}
              accentColor={d.textColor || topAccentColor}
            />
            <div>
              {d.showDeviceNames && (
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
                </div>
              )}
              {visibleIps.length > 0 && (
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
              )}
            </div>
          </div>

          {d.editMode && (
            <div className="nodrag flex items-center gap-1.5 text-[10px]">
              <button
                type="button"
                title="Editar Switch y bocas"
                onClick={() => d.onSelectEdit?.(d.deviceId)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white/80 px-2 py-0.5 font-semibold text-slate-700 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200 dark:hover:text-emerald-400"
              >
                <Pencil className="h-2.5 w-2.5" />
                <span>Ficha</span>
              </button>
              <button
                type="button"
                onClick={() => d.onSelectIps?.(d.deviceId)}
                className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-800 dark:text-sky-300"
              >
                IPs
              </button>
              {selected && d.onDeleteFromDiagram && (
                <button
                  type="button"
                  onClick={() => d.onDeleteFromDiagram?.(d.deviceId)}
                  title="Eliminar Switch"
                  className="rounded border border-red-500/40 bg-red-500/10 p-1 text-red-600 dark:text-red-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {d.showInterfaces && nonConfirmedPorts.length > 0 && (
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

  // MODO 2: CUADRO CONTRAÍDO CON COLOR EDITABLE DESDE ADMINISTRACIÓN (`clusterBoxColorHex`)
  if (d.isClusterBox || (d.clusteredCount && d.clusteredCount > 0)) {
    const count = d.clusteredCount ?? 0;
    const clusterColor = d.clusterBoxColorHex || '#f59e0b';

    return (
      <div
        style={{
          borderColor: `${clusterColor}B0`,
        }}
        onClick={(e) => {
          e.stopPropagation();
          d.onOpenClusterDetail?.(d.deviceId);
        }}
        className={`group relative min-w-[235px] max-w-[285px] cursor-pointer rounded-2xl border-2 bg-white px-3.5 py-3 shadow-lg transition dark:bg-[#182230] ${
          selected || d.highlighted ? 'ring-2 ring-emerald-500' : ''
        }`}
      >
        {renderPerimeterHandles(d.editMode, false, {
          networkColors: [clusterColor],
        })}

        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <DeviceIconBadge
              role={d.role}
              iconOverride={d.iconOverride}
              roleDefaultIcons={d.roleDefaultIcons}
              customDeviceTypes={d.customDeviceTypes}
              accentColor={d.textColor || clusterColor}
            />
            <div>
              {d.showDeviceNames && (
                <span
                  style={d.textColor ? { color: d.textColor } : undefined}
                  className="block text-xs font-extrabold text-slate-900 dark:text-white"
                >
                  {d.name}
                </span>
              )}
              <span
                style={{ color: clusterColor }}
                className="block text-[10px] font-semibold"
              >
                Conjunto contraído · {count} dispositivos
              </span>
            </div>
          </div>
          <Layers className="h-4 w-4 shrink-0" style={{ color: clusterColor }} />
        </div>

        <div
          style={{
            backgroundColor: `${clusterColor}1A`,
            color: clusterColor,
          }}
          className="nodrag mt-2.5 flex items-center justify-between rounded-lg px-2.5 py-1 text-[10px] font-bold"
        >
          <span>Ver {count} equipos ↗</span>
          {d.editMode && selected && d.onDeleteFromDiagram && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                d.onDeleteFromDiagram?.(d.deviceId);
              }}
              className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] text-white"
            >
              Eliminar
            </button>
          )}
        </div>
      </div>
    );
  }

  // MODO 3: DISPOSITIVO ESTÁNDAR + TARJETAS INTEGRADAS + BOTÓN ELIMINAR EN MODO EDICIÓN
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
      className={`group relative min-w-[225px] max-w-[280px] rounded-xl border border-t-4 bg-white px-3 py-2.5 shadow-md transition dark:bg-[#182230] ${
        selected || d.highlighted
          ? 'border-emerald-500 ring-2 ring-emerald-500/40'
          : 'border-slate-300 dark:border-[#2a3a4e]'
      }`}
    >
      {renderPerimeterHandles(d.editMode, false, {
        networkColors: effectiveNetColors,
      })}

      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <DeviceIconBadge
            role={d.role}
            iconOverride={d.iconOverride}
            roleDefaultIcons={d.roleDefaultIcons}
            customDeviceTypes={d.customDeviceTypes}
            accentColor={d.textColor || topAccentColor}
          />
          {d.showDeviceNames && (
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
              </div>
              <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                {roleLabel}
                {d.vendor ? ` · ${d.vendor}` : ''}
              </span>
            </div>
          )}
        </div>

        {d.editMode && (
          <div className="nodrag flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectIps?.(d.deviceId);
              }}
              title="Gestionar IPs, VLANs e interfaces de este dispositivo"
              className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
            >
              IPs
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectEdit?.(d.deviceId);
              }}
              title="Editar ficha y conexiones por boca / IP / VLAN de este dispositivo"
              className="rounded p-1 text-slate-500 transition hover:bg-emerald-500/15 hover:text-emerald-600 dark:text-slate-300 dark:hover:text-emerald-400"
            >
              <Pencil className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                d.onHideFromDiagram?.(d.deviceId);
              }}
              title="Ocultar en el esquema sin borrar del inventario"
              className="rounded p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <EyeOff className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {d.showDeviceNames && d.natFirewallName && (
        <div className="mt-1 inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold text-sky-800 dark:text-sky-300">
          <Shield className="h-2.5 w-2.5" />
          <span>NAT vía {d.natFirewallName}</span>
        </div>
      )}

      {visibleIps.length > 0 && (
        <div className="mt-2 space-y-1 border-t border-slate-200/80 pt-1.5 dark:border-[#223042]">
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

      {d.showInterfaces && nonConfirmedPorts.length > 0 && (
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

      {/* SUB-MÓDULOS INTEGRADOS */}
      {d.embeddedChildren.length > 0 && (
        <div className="nodrag mt-2 space-y-1.5 rounded-lg border border-purple-500/30 bg-purple-500/[0.06] dark:bg-[#182230] p-2">
          {d.showDeviceNames && (
            <span className="block text-[9px] font-bold tracking-wider text-purple-800 uppercase dark:text-purple-300">
              Módulos integrados ({d.embeddedChildren.length})
            </span>
          )}
          {d.embeddedChildren.map((child) => {
            const childIps = d.showDeviceIps
              ? child.ipLines.filter((ip) => d.showNatIps || !ip.isNat)
              : [];
            const childRoleLbl = getRoleDisplayLabel(
              child.role,
              d.roleCustomLabels,
              d.customDeviceTypes
            );

            const childDistinctColors = Array.from(
              new Set(
                child.ipLines
                  .filter((ip) => d.showNatIps || !ip.isNat)
                  .map((ip) => ip.colorHex)
              )
            );
            const childLeftColor =
              childDistinctColors[0] ?? topAccentColor;
            const childRightColor =
              childDistinctColors[1] ?? childLeftColor;

            return (
              <div
                key={child.deviceId}
                className="relative rounded-md border border-slate-300 bg-white/95 px-2 py-1.5 text-[10px] dark:border-slate-600 dark:bg-[#182230]"
              >
                {child.hasLeftCable && (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: childLeftColor }}
                    className="pointer-events-none absolute top-1/2 -left-[22px] h-[2.2px] w-[22px] -translate-y-1/2"
                  />
                )}
                {child.hasRightCable && (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: childRightColor }}
                    className="pointer-events-none absolute top-1/2 -right-[22px] h-[2.2px] w-[22px] -translate-y-1/2"
                  />
                )}

                <Handle
                  type="target"
                  position={Position.Left}
                  id={`child-in-left-${child.deviceId}`}
                  style={{
                    left: '-22px',
                    top: '50%',
                    backgroundColor: childLeftColor,
                  }}
                  className={childHandleVisibility}
                />
                <Handle
                  type="source"
                  position={Position.Left}
                  id={`child-out-left-${child.deviceId}`}
                  style={{
                    left: '-22px',
                    top: '50%',
                    backgroundColor: childLeftColor,
                  }}
                  className={childHandleVisibility}
                />
                <Handle
                  type="target"
                  position={Position.Right}
                  id={`child-in-right-${child.deviceId}`}
                  style={{
                    right: '-22px',
                    top: '50%',
                    backgroundColor: childRightColor,
                  }}
                  className={childHandleVisibility}
                />
                <Handle
                  type="source"
                  position={Position.Right}
                  id={`child-out-right-${child.deviceId}`}
                  style={{
                    right: '-22px',
                    top: '50%',
                    backgroundColor: childRightColor,
                  }}
                  className={childHandleVisibility}
                />

                <div className="flex items-center justify-between gap-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <DeviceIconBadge
                      role={child.role}
                      iconOverride={child.iconOverride}
                      roleDefaultIcons={d.roleDefaultIcons}
                      customDeviceTypes={d.customDeviceTypes}
                      accentColor={child.textColor || '#10b981'}
                      size="sm"
                    />
                    {d.showDeviceNames && (
                      <div className="min-w-0">
                        <span
                          style={
                            child.textColor ? { color: child.textColor } : undefined
                          }
                          className="block truncate font-bold text-slate-900 dark:text-white"
                        >
                          {child.name}
                        </span>
                        <span className="block truncate text-[9px] text-slate-500 dark:text-slate-400">
                          {childRoleLbl}
                        </span>
                      </div>
                    )}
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
                      >
                        IPs
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          d.onSelectEdit?.(child.deviceId);
                        }}
                        className="rounded p-0.5 text-slate-500 dark:text-slate-400 hover:text-emerald-600"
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

      {/* Barra inferior al seleccionar el nodo en Modo Edición: incluye Editar, Puertos/IPs y ELIMINAR dispositivo */}
      {d.editMode && selected && (
        <div className="nodrag mt-2 flex items-center justify-between gap-1 border-t border-slate-200 pt-1.5 text-[10px] dark:border-[#223042]">
          <button
            type="button"
            onClick={() => d.onSelectEdit?.(d.deviceId)}
            className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Ficha
          </button>
          <button
            type="button"
            onClick={() => d.onSelectIps?.(d.deviceId)}
            className="font-semibold text-sky-600 hover:underline dark:text-sky-400"
          >
            Puertos / IPs
          </button>
          {d.onDeleteFromDiagram && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                d.onDeleteFromDiagram?.(d.deviceId);
              }}
              className="inline-flex items-center gap-0.5 font-semibold text-red-600 hover:underline dark:text-red-400"
            >
              <Trash2 className="h-3 w-3" />
              <span>Eliminar</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
});

DeviceTopologyNode.displayName = 'DeviceTopologyNode';

function hexToRgbaSafe(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `rgba(168, 85, 247, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const GroupContainerNode: React.FC<NodeProps> = memo(({ data, selected }) => {
  const g = data as GroupNodeData;
  const effColor =
    g.styleOverride?.colorHex || g.defaultColorHex || '#a855f7';
  const effBorderStyle =
    g.styleOverride?.borderStyle || g.defaultBorderStyle || 'dashed';
  const effBorderWidth = g.styleOverride?.borderWidth ?? 2;
  const effFillAlpha =
    g.styleOverride?.fillOpacityPercent !== undefined
      ? Math.max(0, Math.min(0.45, g.styleOverride.fillOpacityPercent / 100))
      : selected && g.editMode
        ? 0.12
        : 0.055;

  return (
    <div
      style={{
        borderColor:
          selected && g.editMode ? effColor : hexToRgbaSafe(effColor, 0.55),
        borderStyle: effBorderStyle,
        borderWidth: `${effBorderWidth}px`,
        backgroundColor: hexToRgbaSafe(effColor, effFillAlpha),
      }}
      className="relative h-full w-full rounded-2xl p-3 transition"
    >
      {!g.collapsed && g.editMode && (
        <NodeResizer
          isVisible={Boolean(selected)}
          minWidth={260}
          minHeight={160}
          lineStyle={{ borderColor: effColor }}
          handleStyle={{ backgroundColor: effColor, borderColor: '#ffffff' }}
          handleClassName="!h-3 !w-3 !rounded !border-2"
          onResizeEnd={(_evt, params) => {
            g.onResizeEnd?.(g.groupId, 'group', params.width, params.height);
          }}
        />
      )}

      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/90 px-3 py-1.5 shadow-sm dark:bg-[#121a24]">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              g.onToggleCollapse?.(g.groupId);
            }}
            style={{ color: effColor }}
            className="nodrag rounded p-0.5 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            title={g.collapsed ? 'Desplegar agrupación' : 'Plegar agrupación'}
          >
            {g.collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
          <FolderTree
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: effColor }}
          />
          <div className="min-w-0">
            <span className="block truncate text-xs font-bold text-slate-900 dark:text-white">
              {g.name}
            </span>
            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
              {GROUP_TYPE_LABELS[g.groupType]} · {g.memberCount} eq.
            </span>
          </div>
        </div>

        <div className="nodrag flex items-center gap-1">
          {g.canStyleCabinet && g.onEditCabinetStyle && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                g.onEditCabinetStyle?.(g.groupId);
              }}
              title="Cambiar color y estilo de este recuadro de armario (o replicarlo a todos los armarios de este esquema)"
              style={{
                borderColor: hexToRgbaSafe(effColor, 0.45),
                backgroundColor: hexToRgbaSafe(effColor, 0.14),
                color: effColor,
              }}
              className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition hover:opacity-85"
            >
              <Palette className="h-3 w-3" />
              <span>Estilo</span>
            </button>
          )}

          {g.editMode && (
            <>
              {!g.collapsed && g.onCompactCabinet && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    g.onCompactCabinet?.(g.groupId);
                  }}
                  title="Acercar, centrar proporcionalmente los dispositivos de este armario y ceñir su recuadro"
                  style={{
                    borderColor: hexToRgbaSafe(effColor, 0.45),
                    backgroundColor: hexToRgbaSafe(effColor, 0.14),
                    color: effColor,
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold hover:opacity-85"
                >
                  <AlignCenterHorizontal className="h-3 w-3" />
                  <span>Ceñir</span>
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  g.onHideGroup?.(g.groupId);
                }}
                title="Ocultar grupo y sus nodos sin eliminarlos"
                className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <EyeOff className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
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

export interface FreeRealisticNodeData extends Record<string, unknown> {
  freeNodeId: string;
  label: string;
  showLabel: boolean;
  resolvedIconSpec: string;
  editMode: boolean;
  onDeleteFreeNode?: (freeNodeId: string) => void;
}

export const FreeRealisticNode: React.FC<NodeProps> = memo(
  ({ data, selected }) => {
    const f = data as FreeRealisticNodeData;

    return (
      <div
        className={`group relative flex flex-col items-center justify-center px-2 py-1 transition ${
          selected && f.editMode
            ? 'rounded-xl ring-2 ring-sky-500/80'
            : ''
        }`}
      >
        {renderSimpleFourHandles(f.editMode)}

        <RealisticDeviceIllustration
          spec={f.resolvedIconSpec}
          className="h-16 w-22"
        />

        {f.showLabel && f.label && (
          <span className="mt-1 max-w-[150px] truncate text-center text-[11px] font-bold text-slate-900 drop-shadow-sm dark:text-white">
            {f.label}
          </span>
        )}

        {f.editMode && selected && f.onDeleteFreeNode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              f.onDeleteFreeNode?.(f.freeNodeId);
            }}
            title="Quitar icono libre del esquema"
            className="nodrag absolute -top-2 -right-2 rounded-full bg-red-600 p-1 text-white shadow"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    );
  }
);

FreeRealisticNode.displayName = 'FreeRealisticNode';


export interface PlantFrameNodeData extends Record<string, unknown> {
  installationId: string;
  title: string;
  deviceCount: number;
  editMode: boolean;
  canStyleFrame?: boolean;
  defaultColorHex?: string;
  defaultBorderStyle?: CabinetBorderStyle;
  styleOverride?: CabinetVisualStyleOverride;
  onRenameFrame?: (installationId: string, nextTitle: string) => void;
  onEditFrameStyle?: (installationId: string) => void;
  onCompactFrame?: (installationId: string) => void;
  onResizeEnd?: (
    entityId: string,
    kind: 'device' | 'group' | 'bus' | 'plant_frame',
    width: number,
    height: number
  ) => void;
}

export const PlantContainerFrameNode: React.FC<NodeProps> = memo(
  ({ data, selected }) => {
    const pf = data as PlantFrameNodeData;
    const [editingTitle, setEditingTitle] = useState(false);
    const [draftTitle, setDraftTitle] = useState(pf.title);

    const effColor =
      pf.styleOverride?.colorHex || pf.defaultColorHex || '#ec4899';
    const effBorderStyle: CabinetBorderStyle =
      pf.styleOverride?.borderStyle || pf.defaultBorderStyle || 'dashed';
    const effBorderWidth = pf.styleOverride?.borderWidth ?? 2;
    const effFillAlpha =
      pf.styleOverride?.fillOpacityPercent !== undefined
        ? Math.max(0, Math.min(0.35, pf.styleOverride.fillOpacityPercent / 100))
        : 0.035;

    const commitTitle = () => {
      const clean = draftTitle.trim();
      if (clean && clean !== pf.title) {
        pf.onRenameFrame?.(pf.installationId, clean);
      } else {
        setDraftTitle(pf.title);
      }
      setEditingTitle(false);
    };

    return (
      <div
        style={{
          borderColor:
            selected && pf.editMode
              ? effColor
              : `${effColor}99`,
          borderStyle: effBorderStyle,
          borderWidth: `${effBorderWidth}px`,
          backgroundColor: `${effColor}${Math.round(effFillAlpha * 255)
            .toString(16)
            .padStart(2, '0')}`,
        }}
        className="relative h-full w-full rounded-3xl p-4 transition"
      >
        {pf.editMode && (
          <NodeResizer
            isVisible={Boolean(selected)}
            minWidth={380}
            minHeight={260}
            lineStyle={{ borderColor: effColor }}
            handleStyle={{ backgroundColor: effColor, borderColor: '#ffffff' }}
            handleClassName="!h-3.5 !w-3.5 !rounded !border-2"
            onResizeEnd={(_evt, params) => {
              pf.onResizeEnd?.(
                `plant::${pf.installationId}`,
                'plant_frame',
                params.width,
                params.height
              );
            }}
          />
        )}

        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white/95 px-3.5 py-2 shadow-sm dark:border-[#223042] dark:bg-[#121a24]/95">
          <div className="flex min-w-0 items-center gap-2">
            <span
              style={{
                backgroundColor: `${effColor}22`,
                color: effColor,
              }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
            >
              <Link2 className="h-3.5 w-3.5" />
            </span>

            {editingTitle ? (
              <div className="nodrag flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTitle();
                    if (e.key === 'Escape') {
                      setDraftTitle(pf.title);
                      setEditingTitle(false);
                    }
                  }}
                  className="w-48 rounded-lg border border-pink-500 bg-white px-2 py-0.5 text-xs font-bold text-slate-900 dark:bg-[#182230] dark:text-white"
                />
                <button
                  type="button"
                  onClick={commitTitle}
                  className="rounded-lg bg-emerald-500 p-1 text-slate-950 hover:bg-emerald-400"
                >
                  <Check className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <div className="min-w-0">
                <span className="block truncate text-xs font-extrabold tracking-wide text-slate-900 dark:text-white">
                  {pf.title}
                </span>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                  Instalación interconectada · {pf.deviceCount} equipos
                </span>
              </div>
            )}
          </div>

          <div className="nodrag flex items-center gap-1.5">
            {pf.canStyleFrame && !editingTitle && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDraftTitle(pf.title);
                  setEditingTitle(true);
                }}
                title="Editar título del marco de esta instalación"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
              >
                <Pencil className="h-2.5 w-2.5" />
                <span>Título</span>
              </button>
            )}

            {pf.canStyleFrame && pf.onEditFrameStyle && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  pf.onEditFrameStyle?.(pf.installationId);
                }}
                title="Personalizar color, opacidad y tipo de línea del marco de esta instalación"
                style={{
                  borderColor: `${effColor}70`,
                  backgroundColor: `${effColor}18`,
                  color: effColor,
                }}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition hover:opacity-85"
              >
                <Palette className="h-3 w-3" />
                <span>Estilo</span>
              </button>
            )}

            {pf.editMode && pf.onCompactFrame && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  pf.onCompactFrame?.(pf.installationId);
                }}
                title="Ceñir este recuadro de instalación alrededor de los dispositivos y armarios que alberga"
                style={{
                  borderColor: `${effColor}70`,
                  backgroundColor: `${effColor}18`,
                  color: effColor,
                }}
                className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition hover:opacity-85"
              >
                <AlignCenterHorizontal className="h-3 w-3" />
                <span>Ceñir</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
);

PlantContainerFrameNode.displayName = 'PlantContainerFrameNode';
