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
  segmentColorOverride?: string;
  routeLaneOffset?: number;
  obstacles?: ObstacleBox[];
  mediumType: ConnectionMediumType;
  validationState: ConnectionValidationState;
  showInterfaces: boolean;
  showLineLabels: boolean;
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

    let strokeColor = d.segmentColorOverride || '#10b981';
    let strokeDasharray: string | undefined;

    if (isSuggested) {
      strokeColor = '#f59e0b';
      strokeDasharray = '7 4';
    } else if (isPending) {
      strokeColor = '#a855f7';
      strokeDasharray = '3 3';
    } else if (isGrayNonNetwork) {
      strokeColor = '#94a3b8';
    } else if (isPinkFiber) {
      strokeColor = '#ec4899';
    } else if (d.isNatLink) {
      strokeColor = '#3b82f6';
      strokeDasharray = '5 3';
    }

    const srcPortFormatted = formatPortBadgeLabel(d.sourcePortLabel);
    const tgtPortFormatted = formatPortBadgeLabel(d.targetPortLabel);

    // Si la línea es muy corta y tiene NAT + ambos eth, acercar ligeramente los eth a sus equipos (16px) para que jamás pisen la cápsula central NAT
    const totalSpan = Math.hypot(targetX - sourceX, targetY - sourceY);
    const tightSpan = totalSpan < 145 && d.isNatLink;
    const srcPillPos = tightSpan
      ? {
          x: sourceX + (routed.sourcePortPill.x - sourceX) * 0.68,
          y: sourceY + (routed.sourcePortPill.y - sourceY) * 0.68,
        }
      : routed.sourcePortPill;
    const tgtPillPos = tightSpan
      ? {
          x: targetX + (routed.targetPortPill.x - targetX) * 0.68,
          y: targetY + (routed.targetPortPill.y - targetY) * 0.68,
        }
      : routed.targetPortPill;

    const getEndpointPillStyle = (portState?: ConnectionValidationState) => {
      const st = portState ?? d.validationState;
      if (st === 'suggested') {
        return 'border-amber-500 bg-amber-950/95 text-amber-200';
      }
      if (st === 'pending_validation') {
        return 'border-purple-500 bg-purple-950/95 text-purple-200';
      }
      if (isGrayNonNetwork) {
        return 'border-slate-500 bg-slate-900/95 text-slate-200';
      }
      if (isPinkFiber) {
        return 'border-pink-500 bg-pink-950/95 text-pink-200';
      }
      if (d.isNatLink) {
        return 'border-sky-400/80 bg-sky-950/95 text-sky-100';
      }
      return 'border-emerald-500/75 bg-[#0d1f1c]/95 text-emerald-200';
    };

    const centerParts: string[] = [];
    if (d.isNatLink && !d.protocolLabel?.toUpperCase().includes('NAT')) {
      centerParts.push('NAT');
    }
    if (d.label) centerParts.push(d.label);
    else if (d.protocolLabel) centerParts.push(d.protocolLabel);
    if (isSuggested) centerParts.push('Sugerido');
    else if (isPending) centerParts.push('Pend. validar');

    const centerBadge = centerParts.join(' · ');
    const allowAnyTextOnLine = d.showLineLabels !== false;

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

        {allowAnyTextOnLine && (
          <EdgeLabelRenderer>
            {/* Boca extremo ORIGEN (coexiste siempre con NAT y con el otro extremo!) */}
            {d.showInterfaces && srcPortFormatted && (
              <div
                style={{
                  position: 'absolute',
                  transform: `translate(-50%, -50%) translate(${srcPillPos.x}px,${srcPillPos.y}px)`,
                  pointerEvents: 'all',
                  zIndex: 12,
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

            {/* Boca extremo DESTINO */}
            {d.showInterfaces && tgtPortFormatted && (
              <div
                style={{
                  position: 'absolute',
                  transform: `translate(-50%, -50%) translate(${tgtPillPos.x}px,${tgtPillPos.y}px)`,
                  pointerEvents: 'all',
                  zIndex: 12,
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

            {/* Etiqueta central (NAT / protocolo / confirmación) */}
            {centerBadge && (
              <div
                style={{
                  position: 'absolute',
                  transform: `translate(-50%, -50%) translate(${routed.centerX}px,${routed.centerY}px)`,
                  pointerEvents: 'all',
                  zIndex: 14,
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  d.onSelectConnection?.(d.connectionId);
                }}
                className={`nodrag nopan inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold shadow-sm ${
                  isSuggested
                    ? 'border-amber-500/60 bg-amber-950/95 text-amber-200'
                    : isPending
                      ? 'border-purple-500/60 bg-purple-950/95 text-purple-200'
                      : d.isNatLink
                        ? 'border-sky-500/60 bg-sky-950/95 text-sky-200'
                        : isPinkFiber
                          ? 'border-pink-500/60 bg-pink-950/95 text-pink-200'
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
        )}
      </>
    );
  }
);

PortLabeledEdge.displayName = 'PortLabeledEdge';
