import React, { useEffect, useState } from 'react';
import { Palette, RotateCcw, Trash2, X } from 'lucide-react';
import type {
  Diagram,
  DiagramCabinetViewMode,
  EdgeLineDashStyle,
  FreeRealisticLinkVisual,
} from '../../domain/models/entities';
import { diagramRepository } from '../../storage/repositories/diagramRepository';
import { AppColorPalettePicker } from '../../components/ui/AppColorPalettePicker';

interface FreeLinkStyleModalProps {
  open: boolean;
  diagram: Diagram | null;
  freeLink: FreeRealisticLinkVisual | null;
  activeViewMode: DiagramCabinetViewMode;
  defaultFreeLinkColorHex: string;
  readOnly: boolean;
  onDiagramUpdated: (updated: Diagram) => void;
  onFeedback: (msg: string) => void;
  onClose: () => void;
}

export const FreeLinkStyleModal: React.FC<FreeLinkStyleModalProps> = ({
  open,
  diagram,
  freeLink,
  activeViewMode,
  defaultFreeLinkColorHex,
  readOnly,
  onDiagramUpdated,
  onFeedback,
  onClose,
}) => {
  const [label, setLabel] = useState('');
  const [strokeColor, setStrokeColor] = useState('');
  const [dashStyle, setDashStyle] = useState<EdgeLineDashStyle | 'auto'>('auto');
  const [strokeWidth, setStrokeWidth] = useState<string>('auto');
  const [animated, setAnimated] = useState(false);
  const [resetLabelRatio, setResetLabelRatio] = useState(false);

  useEffect(() => {
    if (!open || !freeLink) return;
    const modeStyle = freeLink.styleByMode?.[activeViewMode];
    setLabel(freeLink.label ?? '');
    setStrokeColor(modeStyle?.strokeColor ?? '');
    setDashStyle(modeStyle?.dashStyle ?? 'auto');
    setStrokeWidth(
      modeStyle?.strokeWidth !== undefined
        ? String(modeStyle.strokeWidth)
        : 'auto'
    );
    setAnimated(Boolean(modeStyle?.animated));
    setResetLabelRatio(false);
  }, [open, freeLink, activeViewMode]);

  if (!open || !diagram || !freeLink) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const upd = await diagramRepository.updateEdgeVisualStyle(
      diagram.id,
      freeLink.id,
      activeViewMode,
      {
        strokeColor: strokeColor || undefined,
        dashStyle: dashStyle === 'auto' ? undefined : dashStyle,
        strokeWidth: strokeWidth === 'auto' ? undefined : Number(strokeWidth),
        animated: animated || undefined,
        ...(resetLabelRatio ? { centerLabelPosRatio: undefined } : {}),
      },
      label
    );
    onDiagramUpdated(upd);
    onFeedback('Estilo y etiqueta de línea libre actualizados en este esquema.');
    onClose();
  };

  const handleDelete = async () => {
    const upd = await diagramRepository.removeFreeRealisticLink(
      diagram.id,
      freeLink.id
    );
    onDiagramUpdated(upd);
    onFeedback('Línea de icono libre eliminada.');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-sky-500" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Editar Estilo y Etiqueta de Línea Libre
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                El estilo visual afecta únicamente a esta línea en el modo «
                {activeViewMode === 'simple'
                  ? 'Simple'
                  : activeViewMode === 'with_cabinets'
                    ? 'Con Armarios'
                    : 'Sin Armarios'}
                ».
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="mt-4 space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300">
              Texto / Etiqueta sobre la línea (arrastrable a lo largo de la línea)
            </label>
            <input
              type="text"
              disabled={readOnly}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ej. WAN, Fibra Operador, MPLS, VSAT…"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#223042] dark:bg-[#182230]">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200">
                Color en este esquema{' '}
                {strokeColor
                  ? `(${strokeColor})`
                  : `(Predeterminado Admin: ${defaultFreeLinkColorHex})`}
              </span>
              <button
                type="button"
                disabled={readOnly}
                onClick={async () => {
                  setStrokeColor('');
                  setDashStyle('auto');
                  setStrokeWidth('auto');
                  setAnimated(false);
                  setResetLabelRatio(true);
                  const upd = await diagramRepository.resetEdgeVisualStyle(
                    diagram.id,
                    freeLink.id,
                    activeViewMode
                  );
                  onDiagramUpdated(upd);
                  onFeedback('Restaurado');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Restaurar predeterminado</span>
              </button>
            </div>

            <AppColorPalettePicker
              value={strokeColor || defaultFreeLinkColorHex}
              onChange={(hex) => setStrokeColor(hex)}
              disabled={readOnly}
              allowClear
              onClear={() => setStrokeColor('')}
              compact
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Tipo de trazo
              </label>
              <select
                disabled={readOnly}
                value={dashStyle}
                onChange={(e) =>
                  setDashStyle(e.target.value as EdgeLineDashStyle | 'auto')
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="auto">Continuo estándar</option>
                <option value="solid">Continuo (──────)</option>
                <option value="dashed">Discontinuo (─ ─ ─ ─)</option>
                <option value="dotted">Punteado (············)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Grosor de línea
              </label>
              <select
                disabled={readOnly}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="auto">Normal (2.1 px)</option>
                <option value="1.5">Fino (1.5 px)</option>
                <option value="2.8">Medio (2.8 px)</option>
                <option value="3.8">Grueso (3.8 px)</option>
                <option value="5">Muy grueso (5.0 px)</option>
              </select>
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              disabled={readOnly}
              checked={animated}
              onChange={(e) => setAnimated(e.target.checked)}
              className="h-4 w-4 rounded text-sky-600"
            />
            <span>Animación de flujo en movimiento</span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-[#223042]">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 font-bold text-red-700 hover:bg-red-500/20 dark:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Eliminar línea</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={readOnly}
                className="rounded-xl bg-sky-600 px-5 py-2 font-bold text-white hover:bg-sky-500"
              >
                Guardar estilo
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
