import React, { memo, useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  useReactFlow,
  type EdgeProps,
} from '@xyflow/react';
import {
  formatPortBadgeLabel,
  type ConnectionMediumType,
  type ConnectionValidationState,
} from '../../domain/models/catalogs';
import type { EdgeLineDashStyle, EdgeVisualStyleOverride } from '../../domain/models/entities';
import {
  computeLowBendObstacleFreePath,
  interpolatePointAlongPolyline,
  projectPointToPolylineRatio,
  type ObstacleBox,
  type PerimeterSide,
} from '../../domain/topology/topologyEngine';

export type DraggableEdgeLabelSlot = 'center' | 'source' | 'target';

export interface TopologyEdgeData extends Record<string, unknown> {
  connectionId: string;
  sourcePortLabel?: string;
  targetPortLabel?: string;
  sourcePortState?: ConnectionValidationState;
  targetPortState?: ConnectionValidationState;
  protocolLabel?: string;
  label?: string;
  isNatLink?: boolean;
  isInterPlantLink?: boolean;
  interPlantDefaultColor?: string;
  interPlantDefaultDash?: EdgeLineDashStyle;
  interPlantDefaultLabel?: string;
  isNonNetworkElementLink?: boolean;
  segmentColorOverride?: string;
  styleOverride?: EdgeVisualStyleOverride;
  canDragLabels?: boolean;
  routeLaneOffset?: number;
  obstacles?: ObstacleBox[];
  mediumType: ConnectionMediumType;
  validationState: ConnectionValidationState;
  showInterfaces: boolean;
  showLineLabels: boolean;
  onSelectConnection?: (connectionId: string) => void;
  onConfirmSuggested?: (connectionId: string) => void;
  onUpdateLabelPosition?: (
    connectionId: string,
    slot: DraggableEdgeLabelSlot,
    ratio: number
  ) => void;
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
    const reactFlow = useReactFlow();

    const [liveRatios, setLiveRatios] = useState<
      Partial<Record<DraggableEdgeLabelSlot, number>>
    >({});
    const draggingSlotRef = useRef<DraggableEdgeLabelSlot | null>(null);
    const suppressNextClickRef = useRef<boolean>(false);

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
    } else if (d.isInterPlantLink) {
      strokeColor = d.interPlantDefaultColor || '#ec4899';
      if (d.interPlantDefaultDash === 'dashed') strokeDasharray = '8 5';
      else if (d.interPlantDefaultDash === 'dotted') strokeDasharray = '2.5 3.5';
    } else if (d.isNatLink) {
      strokeColor = '#3b82f6';
      strokeDasharray = '5 3';
    }

    // Aplicar personalización individual de esta línea en este esquema (si existe)
    const customStyle = d.styleOverride;
    if (customStyle?.strokeColor) {
      strokeColor = customStyle.strokeColor;
    }
    if (customStyle?.dashStyle === 'solid') {
      strokeDasharray = undefined;
    } else if (customStyle?.dashStyle === 'dashed') {
      strokeDasharray = '8 5';
    } else if (customStyle?.dashStyle === 'dotted') {
      strokeDasharray = '2.5 3.5';
    }
    const baseWidth = customStyle?.strokeWidth ?? 2.1;

    const srcPortFormatted = formatPortBadgeLabel(d.sourcePortLabel);
    const tgtPortFormatted = formatPortBadgeLabel(d.targetPortLabel);

    const totalSpan = Math.hypot(targetX - sourceX, targetY - sourceY);
    const tightSpan = totalSpan < 145 && d.isNatLink;
    const defaultSrcPillPos = tightSpan
      ? {
          x: sourceX + (routed.sourcePortPill.x - sourceX) * 0.68,
          y: sourceY + (routed.sourcePortPill.y - sourceY) * 0.68,
        }
      : routed.sourcePortPill;
    const defaultTgtPillPos = tightSpan
      ? {
          x: targetX + (routed.targetPortPill.x - targetX) * 0.68,
          y: targetY + (routed.targetPortPill.y - targetY) * 0.68,
        }
      : routed.targetPortPill;

    const effSourceRatio =
      liveRatios.source ?? customStyle?.sourcePillPosRatio;
    const effTargetRatio =
      liveRatios.target ?? customStyle?.targetPillPosRatio;
    const effCenterRatio =
      liveRatios.center ?? customStyle?.centerLabelPosRatio;

    const srcPillPos =
      effSourceRatio !== undefined
        ? interpolatePointAlongPolyline(routed.polylinePoints, effSourceRatio)
        : defaultSrcPillPos;
    const tgtPillPos =
      effTargetRatio !== undefined
        ? interpolatePointAlongPolyline(routed.polylinePoints, effTargetRatio)
        : defaultTgtPillPos;
    const centerPillPos =
      effCenterRatio !== undefined
        ? interpolatePointAlongPolyline(routed.polylinePoints, effCenterRatio)
        : { x: routed.centerX, y: routed.centerY };

    const startLabelDragAlongLine = (
      slot: DraggableEdgeLabelSlot,
      e: React.PointerEvent<HTMLDivElement>
    ) => {
      if (e.button !== 0) return;
      e.stopPropagation();

      if (!d.canDragLabels || !d.onUpdateLabelPosition) {
        return;
      }

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      let moved = false;
      let latestRatio: number | null = null;
      draggingSlotRef.current = slot;

      const onMove = (ev: PointerEvent) => {
        const dist = Math.hypot(
          ev.clientX - startClientX,
          ev.clientY - startClientY
        );
        if (!moved && dist < 3) return;
        moved = true;
        suppressNextClickRef.current = true;
        const flowPt = reactFlow.screenToFlowPosition({
          x: ev.clientX,
          y: ev.clientY,
        });
        const nextR = projectPointToPolylineRatio(
          routed.polylinePoints,
          flowPt.x,
          flowPt.y
        );
        latestRatio = nextR;
        setLiveRatios((prev) => ({ ...prev, [slot]: nextR }));
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        draggingSlotRef.current = null;

        if (moved) {
          if (latestRatio !== null) {
            d.onUpdateLabelPosition?.(d.connectionId, slot, latestRatio);
          }
          window.setTimeout(() => {
            suppressNextClickRef.current = false;
            setLiveRatios((prev) => {
              const copy = { ...prev };
              delete copy[slot];
              return copy;
            });
          }, 220);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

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
      if (d.isInterPlantLink || isPinkFiber) {
        return 'border-pink-400 bg-pink-950/95 text-pink-100';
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
    else if (d.isInterPlantLink) {
      centerParts.push(d.interPlantDefaultLabel || 'enlace');
    } else if (d.protocolLabel) centerParts.push(d.protocolLabel);
    if (isSuggested) centerParts.push('Sugerido');
    else if (isPending) centerParts.push('Pend. validar');

    const centerBadge = centerParts.join(' · ');
    const allowAnyTextOnLine = d.showLineLabels !== false;

    return (
      <>
        <BaseEdge
          id={id}
          path={routed.svgPath}
          className={customStyle?.animated ? 'animated' : undefined}
          style={{
            stroke: selected ? '#22c55e' : strokeColor,
            strokeWidth: selected ? Math.max(3.2, baseWidth + 1) : baseWidth,
            strokeDasharray:
              customStyle?.animated && !strokeDasharray
                ? '7 4'
                : strokeDasharray,
          }}
        />

        {allowAnyTextOnLine && (
          <EdgeLabelRenderer>
            {/* Boca extremo ORIGEN (deslizable a lo largo de la línea sin deformarla) */}
            {d.showInterfaces && srcPortFormatted && (
              <div
                style={{
                  position: 'absolute',
                  transform: `translate(-50%, -50%) translate(${srcPillPos.x}px,${srcPillPos.y}px)`,
                  pointerEvents: 'all',
                  zIndex: 12,
                }}
                title={
                  d.canDragLabels
                    ? 'Arrastra para deslizar por la línea o haz clic para editar el enlace'
                    : undefined
                }
                onPointerDown={(e) => startLabelDragAlongLine('source', e)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) {
                    e.preventDefault();
                    return;
                  }
                  d.onSelectConnection?.(d.connectionId);
                }}
                className={`nodrag nopan select-none rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold shadow-sm ${
                  d.canDragLabels ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                } ${getEndpointPillStyle(d.sourcePortState)}`}
              >
                {srcPortFormatted}
              </div>
            )}

            {/* Boca extremo DESTINO (deslizable a lo largo de la línea) */}
            {d.showInterfaces && tgtPortFormatted && (
              <div
                style={{
                  position: 'absolute',
                  transform: `translate(-50%, -50%) translate(${tgtPillPos.x}px,${tgtPillPos.y}px)`,
                  pointerEvents: 'all',
                  zIndex: 12,
                }}
                title={
                  d.canDragLabels
                    ? 'Arrastra para deslizar por la línea o haz clic para editar el enlace'
                    : undefined
                }
                onPointerDown={(e) => startLabelDragAlongLine('target', e)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) {
                    e.preventDefault();
                    return;
                  }
                  d.onSelectConnection?.(d.connectionId);
                }}
                className={`nodrag nopan select-none rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold shadow-sm ${
                  d.canDragLabels ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                } ${getEndpointPillStyle(d.targetPortState)}`}
              >
                {tgtPortFormatted}
              </div>
            )}

            {/* Etiqueta central (NAT / WAN / protocolo / confirmación — deslizable a lo largo de la línea) */}
            {centerBadge && (
              <div
                style={{
                  position: 'absolute',
                  transform: `translate(-50%, -50%) translate(${centerPillPos.x}px,${centerPillPos.y}px)`,
                  pointerEvents: 'all',
                  zIndex: 14,
                }}
                title={
                  d.canDragLabels
                    ? 'Arrastra para mover la etiqueta por la línea o haz clic para editar su estilo'
                    : undefined
                }
                onPointerDown={(e) => startLabelDragAlongLine('center', e)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) {
                    e.preventDefault();
                    return;
                  }
                  d.onSelectConnection?.(d.connectionId);
                }}
                className={`nodrag nopan inline-flex select-none items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold shadow-sm ${
                  d.canDragLabels ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                } ${
                  customStyle?.strokeColor
                    ? 'border-slate-500 bg-slate-900/95 text-white'
                    : isSuggested
                      ? 'border-amber-500/60 bg-amber-950/95 text-amber-200'
                      : isPending
                        ? 'border-purple-500/60 bg-purple-950/95 text-purple-200'
                        : d.isInterPlantLink
                          ? 'border-pink-400/80 bg-pink-950/95 text-pink-100'
                          : d.isNatLink
                            ? 'border-sky-500/60 bg-sky-950/95 text-sky-200'
                            : isPinkFiber
                            ? 'border-pink-500/60 bg-pink-950/95 text-pink-200'
                            : isGrayNonNetwork
                              ? 'border-slate-500/60 bg-slate-900/95 text-slate-200'
                              : 'border-slate-600 bg-slate-900/95 text-slate-200'
                }`}
              >
                <span
                  style={
                    customStyle?.strokeColor
                      ? { color: customStyle.strokeColor }
                      : undefined
                  }
                >
                  {centerBadge}
                </span>
                {(isSuggested || isPending) && d.onConfirmSuggested && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      d.onConfirmSuggested?.(d.connectionId);
                    }}
                    className="cursor-pointer rounded-full bg-emerald-500 px-1.5 py-0.2 text-[9px] font-extrabold text-slate-950 hover:bg-emerald-400"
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
