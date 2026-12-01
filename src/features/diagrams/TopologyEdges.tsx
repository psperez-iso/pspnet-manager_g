import React, { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import type {
  ConnectionMediumType,
  ConnectionValidationState,
} from '../../domain/models/catalogs';

export interface TopologyEdgeData extends Record<string, unknown> {
  connectionId: string;
  sourcePortLabel?: string;
  targetPortLabel?: string;
  protocolLabel?: string;
  label?: string;
  mediumType: ConnectionMediumType;
  validationState: ConnectionValidationState;
  showInterfaces: boolean;
  onSelectConnection?: (connectionId: string) => void;
  onConfirmSuggested?: (connectionId: string) => void;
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

    const [edgePath, labelX, labelY] = getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 10,
    });

    const isSuggested = d.validationState === 'suggested';
    const isPending = d.validationState === 'pending_validation';

    let strokeColor = '#10b981'; // Confirmado (verde esmeralda)
    let strokeDasharray: string | undefined;

    if (isSuggested) {
      strokeColor = '#f59e0b'; // Ámbar discontinuo para sugeridos
      strokeDasharray = '6 4';
    } else if (isPending) {
      strokeColor = '#a855f7'; // Púrpura punteado para pendientes de validar
      strokeDasharray = '3 3';
    } else if (d.mediumType === 'fiber') {
      strokeColor = '#0ea5e9';
    } else if (d.mediumType === 'serial') {
      strokeColor = '#eab308';
    } else if (d.mediumType === 'logical') {
      strokeColor = '#64748b';
      strokeDasharray = '4 4';
    }

    // Posiciones cercanas a ambos extremos para etiquetas de boca (ej. Eth 1 / Eth 3)
    const srcLabelX = sourceX + (targetX - sourceX) * 0.16;
    const srcLabelY = sourceY + (targetY - sourceY) * 0.16;
    const tgtLabelX = sourceX + (targetX - sourceX) * 0.84;
    const tgtLabelY = sourceY + (targetY - sourceY) * 0.84;

    const centerBadge =
      d.label ||
      d.protocolLabel ||
      (isSuggested ? 'Sugerido' : isPending ? 'Pend. validar' : undefined);

    return (
      <>
        <BaseEdge
          id={id}
          path={edgePath}
          style={{
            stroke: selected ? '#22c55e' : strokeColor,
            strokeWidth: selected ? 3 : 2,
            strokeDasharray,
          }}
        />

        <EdgeLabelRenderer>
          {/* Etiqueta en extremo origen */}
          {d.showInterfaces && d.sourcePortLabel && (
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${srcLabelX}px,${srcLabelY}px)`,
                pointerEvents: 'all',
              }}
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectConnection?.(d.connectionId);
              }}
              className="nodrag nopan cursor-pointer rounded border border-slate-300 bg-white/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
            >
              {d.sourcePortLabel}
            </div>
          )}

          {/* Etiqueta en extremo destino */}
          {d.showInterfaces && d.targetPortLabel && (
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${tgtLabelX}px,${tgtLabelY}px)`,
                pointerEvents: 'all',
              }}
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectConnection?.(d.connectionId);
              }}
              className="nodrag nopan cursor-pointer rounded border border-slate-300 bg-white/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200"
            >
              {d.targetPortLabel}
            </div>
          )}

          {/* Etiqueta central (protocolo DLMS, estado sugerido + botón confirmar) */}
          {centerBadge && (
            <div
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
                pointerEvents: 'all',
              }}
              onClick={(e) => {
                e.stopPropagation();
                d.onSelectConnection?.(d.connectionId);
              }}
              className={`nodrag nopan inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold shadow-sm ${
                isSuggested
                  ? 'border-amber-500/50 bg-amber-50 text-amber-900 dark:bg-amber-950/90 dark:text-amber-200'
                  : isPending
                    ? 'border-purple-500/50 bg-purple-50 text-purple-900 dark:bg-purple-950/90 dark:text-purple-200'
                    : 'border-slate-300 bg-white/95 text-slate-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200'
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
                  className="rounded bg-emerald-500 px-1.5 py-0.2 text-[9px] font-bold text-slate-950 hover:bg-emerald-400"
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
