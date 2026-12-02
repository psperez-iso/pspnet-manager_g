import React, { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  type EdgeProps,
} from '@xyflow/react';
import {
  formatPortBadgeLabel,
  type ConnectionMediumType,
  type ConnectionValidationState,
} from '../../domain/models/catalogs';
import {
  computeLowBendObstacleFreePath,
  type ObstacleBox,
  type PerimeterSide,
} from '../../domain/topology/topologyEngine';

export interface TopologyEdgeData extends Record<string, unknown> {
  connectionId: string;
  sourcePortLabel?: string;
  targetPortLabel?: string;
  sourcePortState?: ConnectionValidationState;
  targetPortState?: ConnectionValidationState;
  protocolLabel?: string;
  label?: string;
  isNatLink?: boolean;
  isNonNetworkElementLink?: boolean;
  routeLaneOffset?: number;
  obstacles?: ObstacleBox[];
  mediumType: ConnectionMediumType;
  validationState: ConnectionValidationState;
  showInterfaces: boolean;
  onSelectConnection?: (connectionId: string) => void;
  onConfirmSuggested?: (connectionId: string) => void;
}

function positionToSide(pos: Position): PerimeterSide {
  switch (pos) {
    case Position.Top:
      return 'top';
    case Position.Bottom:
      return 'bottom';
    case Position.Left:
      return 'left';
    case Position.Right:
    default:
      return 'right';
  }
}

export const PortLabeledEdge: React.FC<EdgeProps> = memo(
  ({
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    data,
    selected,
  }) => {
    const d = (data ?? {}) as TopologyEdgeData;

    const routed = computeLowBendObstacleFreePath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourceSide: positionToSide(sourcePosition),
      targetSide: positionToSide(targetPosition),
      laneOffset: d.routeLaneOffset ?? 0,
      obstacles: d.obstacles ?? [],
    });

    const isSuggested = d.validationState === 'suggested';
    const isPending = d.validationState === 'pending_validation';
    const isGrayNonNetwork =
      Boolean(d.isNonNetworkElementLink) || d.mediumType === 'serial';
    const isPinkFiber = d.mediumType === 'fiber';

    let strokeColor = '#10b981'; // Cobre Ethernet red IP (verde)
    let strokeDasharray: string | undefined;

    if (isSuggested) {
      strokeColor = '#f59e0b';
      strokeDasharray = '7 4';
    } else if (isPending) {
      strokeColor = '#a855f7';
      strokeDasharray = '3 3';
    } else if (isGrayNonNetwork) {
      strokeColor = '#94a3b8'; // Gris para elementos que NO son de red / serie COM / DLMS
    } else if (isPinkFiber) {
      strokeColor = '#ec4899'; // Rosa para Fibra óptica
    } else if (d.isNatLink) {
      strokeColor = '#3b82f6'; // Azul para enlace NAT al Firewall
      strokeDasharray = '5 3';
    }

    const srcPortFormatted = formatPortBadgeLabel(d.sourcePortLabel);
    const tgtPortFormatted = formatPortBadgeLabel(d.targetPortLabel);

    const getEndpointPillStyle = (portState?: ConnectionValidationState) => {
      const st = portState ?? d.validationState;
      if (st === 'suggested') {
        return 'border-amber-500 bg-amber-950/90 text-amber-200';
      }
      if (st === 'pending_validation') {
        return 'border-purple-500 bg-purple-950/90 text-purple-200';
      }
      if (isGrayNonNetwork) {
        return 'border-slate-500 bg-slate-900/95 text-slate-200';
      }
      if (isPinkFiber) {
        return 'border-pink-500 bg-pink-950/95 text-pink-200';
      }
      return 'border-emerald-500/70 bg-[#0d1f1c]/95 text-emerald-200';
    };

    const centerParts: string[] = [];
    if (d.isNatLink && !d.protocolLabel?.includes('NAT')) {
      centerParts.push('NAT');
    }
    if (d.label) centerParts.push(d.label);
    else if (d.protocolLabel) centerParts.push(d.protocolLabel);
    if (isSuggested) centerParts.push('Sugerido');
    else if (isPending) centerParts.push('Pend. validar');

    const centerBadge = centerParts.join(' · ');

    return (
      <>
        <BaseEdge
          id={id}
          path={routed.svgPath}
          style={{
            stroke: selected ? '#22c55e' : strokeColor,
            strokeWidth: selected ? 3.2 : 2.1,
            strokeDasharray,
          }}
        />

        <EdgeLabelRenderer>
          {/* Cápsula integrada en la propia línea justo antes del equipo ORIGEN (ej. eth 1, com 1, fo 2) */}
          {d.showInterfaces && srcPortFormatted && (
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${routed.sourcePortPill.x}px,${routed.sourcePortPill.y}px)`,
                pointerEvents: 'all',
              }}
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectConnection?.(d.connectionId);
              }}
              className={`nodrag nopan cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold shadow-sm ${getEndpointPillStyle(d.sourcePortState)}`}
            >
              {srcPortFormatted}
            </div>
          )}

          {/* Cápsula integrada en la propia línea justo antes del equipo DESTINO (ej. eth 15, com 2) */}
          {d.showInterfaces && tgtPortFormatted && (
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${routed.targetPortPill.x}px,${routed.targetPortPill.y}px)`,
                pointerEvents: 'all',
              }}
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectConnection?.(d.connectionId);
              }}
              className={`nodrag nopan cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold shadow-sm ${getEndpointPillStyle(d.targetPortState)}`}
            >
              {tgtPortFormatted}
            </div>
          )}

          {/* Cápsula central (NAT, RS-485, DLMS, Sugerido + botón Confirmar) */}
          {centerBadge && (
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${routed.centerX}px,${routed.centerY}px)`,
                pointerEvents: 'all',
              }}
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectConnection?.(d.connectionId);
              }}
              className={`nodrag nopan inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold shadow-sm ${
                isSuggested
                  ? 'border-amber-500/60 bg-amber-950/90 text-amber-200'
                  : isPending
                    ? 'border-purple-500/60 bg-purple-950/90 text-purple-200'
                    : d.isNatLink
                      ? 'border-sky-500/60 bg-sky-950/90 text-sky-200'
                      : isPinkFiber
                        ? 'border-pink-500/60 bg-pink-950/90 text-pink-200'
                        : isGrayNonNetwork
                          ? 'border-slate-500/60 bg-slate-900/95 text-slate-200'
                          : 'border-slate-600 bg-slate-900/95 text-slate-200'
              }`}
            >
              <span>{centerBadge}</span>
              {(isSuggested || isPending) && d.onConfirmSuggested && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    d.onConfirmSuggested?.(d.connectionId);
                  }}
                  className="rounded-full bg-emerald-500 px-1.5 py-0.2 text-[9px] font-extrabold text-slate-950 hover:bg-emerald-400"
                  title="Confirmar manualmente este enlace"
                >
                  Confirmar
                </button>
              )}
            </div>
          )}
        </EdgeLabelRenderer>
      </>
    );
  }
);

PortLabeledEdge.displayName = 'PortLabeledEdge';
