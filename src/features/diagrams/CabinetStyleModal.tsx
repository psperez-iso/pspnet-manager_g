import React, { useEffect, useState } from 'react';
import { CopyCheck, Palette, RotateCcw, X } from 'lucide-react';
import type {
  CabinetBorderStyle,
  CabinetVisualStyleOverride,
  Diagram,
  Group,
} from '../../domain/models/entities';
import { diagramRepository } from '../../storage/repositories/diagramRepository';
import { AppColorPalettePicker } from '../../components/ui/AppColorPalettePicker';

interface CabinetStyleModalProps {
  open: boolean;
  diagram: Diagram | null;
  targetGroup: Group | null;
  allGroupsInDiagram: Group[];
  defaultColorHex: string;
  defaultBorderStyle: CabinetBorderStyle;
  readOnly: boolean;
  onDiagramUpdated: (updated: Diagram) => void;
  onFeedback: (msg: string) => void;
  onClose: () => void;
}

export const CabinetStyleModal: React.FC<CabinetStyleModalProps> = ({
  open,
  diagram,
  targetGroup,
  allGroupsInDiagram,
  defaultColorHex,
  defaultBorderStyle,
  readOnly,
  onDiagramUpdated,
  onFeedback,
  onClose,
}) => {
  const [colorHex, setColorHex] = useState<string>('');
  const [borderStyle, setBorderStyle] = useState<CabinetBorderStyle | 'auto'>(
    'auto'
  );
  const [borderWidth, setBorderWidth] = useState<string>('auto');
  const [fillOpacity, setFillOpacity] = useState<string>('auto');
  const [replicateToAllInDiagram, setReplicateToAllInDiagram] =
    useState<boolean>(false);

  useEffect(() => {
    if (!open || !diagram || !targetGroup) return;
    const saved = diagram.cabinetStyles?.[targetGroup.id];
    setColorHex(saved?.colorHex ?? '');
    setBorderStyle(saved?.borderStyle ?? 'auto');
    setBorderWidth(
      saved?.borderWidth !== undefined ? String(saved.borderWidth) : 'auto'
    );
    setFillOpacity(
      saved?.fillOpacityPercent !== undefined
        ? String(saved.fillOpacityPercent)
        : 'auto'
    );
    setReplicateToAllInDiagram(false);
  }, [open, diagram, targetGroup]);

  if (!open || !diagram || !targetGroup) return null;

  const buildCurrentStylePayload = (): CabinetVisualStyleOverride | null => {
    const payload: CabinetVisualStyleOverride = {
      colorHex: colorHex || undefined,
      borderStyle: borderStyle === 'auto' ? undefined : borderStyle,
      borderWidth: borderWidth === 'auto' ? undefined : Number(borderWidth),
      fillOpacityPercent:
        fillOpacity === 'auto' ? undefined : Number(fillOpacity),
    };
    const hasCustom =
      Boolean(payload.colorHex) ||
      Boolean(payload.borderStyle) ||
      payload.borderWidth !== undefined ||
      payload.fillOpacityPercent !== undefined;
    return hasCustom ? payload : null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const stylePayload = buildCurrentStylePayload();
    const allIds = replicateToAllInDiagram
      ? allGroupsInDiagram.map((g) => g.id)
      : undefined;

    const upd = await diagramRepository.updateCabinetVisualStyle(diagram.id, {
      groupId: targetGroup.id,
      style: stylePayload,
      applyToAllGroupIds: allIds,
    });
    onDiagramUpdated(upd);
    onFeedback(
      replicateToAllInDiagram
        ? `Estilo replicado a los ${allGroupsInDiagram.length} recuadros de armarios de este esquema.`
        : `Estilo del recuadro «${targetGroup.name}» actualizado individualmente.`
    );
    onClose();
  };

  const handleRestoreDefault = async () => {
    setColorHex('');
    setBorderStyle('auto');
    setBorderWidth('auto');
    setFillOpacity('auto');
    const allIds = replicateToAllInDiagram
      ? allGroupsInDiagram.map((g) => g.id)
      : undefined;

    const upd = await diagramRepository.updateCabinetVisualStyle(diagram.id, {
      groupId: targetGroup.id,
      style: null,
      applyToAllGroupIds: allIds,
    });
    onDiagramUpdated(upd);
    onFeedback('Restaurado');
    onClose();
  };

  const previewColor = colorHex || defaultColorHex || '#a855f7';
  const previewBorder =
    borderStyle === 'auto' ? defaultBorderStyle : borderStyle;

  return (
    <div
      className="fixed inset-0 z-[78] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <Palette
              className="h-5 w-5 shrink-0"
              style={{ color: previewColor }}
            />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Estilo del Recuadro de Armario — «{targetGroup.name}»
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Por defecto este cambio es individual para «{targetGroup.name}» y no altera otros armarios ni el color predeterminado de Administración.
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
          {/* Vista previa rápida */}
          <div
            style={{
              borderColor: previewColor,
              borderStyle: previewBorder,
              borderWidth: `${borderWidth === 'auto' ? 2 : Number(borderWidth)}px`,
            }}
            className="flex items-center justify-between rounded-xl p-3"
          >
            <span className="font-bold text-slate-900 dark:text-white">
              Vista previa: {targetGroup.name}
            </span>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleRestoreDefault()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Restaurar predeterminado</span>
            </button>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#223042] dark:bg-[#182230]">
            <span className="block font-bold text-slate-800 dark:text-slate-200">
              Color del recuadro{' '}
              {colorHex
                ? `(${colorHex})`
                : `(Predeterminado Admin: ${defaultColorHex})`}
            </span>
            <AppColorPalettePicker
              value={previewColor}
              onChange={(hex) => setColorHex(hex)}
              disabled={readOnly}
              allowClear
              onClear={() => setColorHex('')}
              compact
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Tipo de borde
              </label>
              <select
                disabled={readOnly}
                value={borderStyle}
                onChange={(e) =>
                  setBorderStyle(e.target.value as CabinetBorderStyle | 'auto')
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="auto">
                  Predeterminado ({defaultBorderStyle === 'solid' ? 'Continuo' : defaultBorderStyle === 'dotted' ? 'Punteado' : 'Discontinuo'})
                </option>
                <option value="dashed">Discontinuo (─ ─ ─)</option>
                <option value="solid">Continuo (──────)</option>
                <option value="dotted">Punteado (········)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Grosor de borde
              </label>
              <select
                disabled={readOnly}
                value={borderWidth}
                onChange={(e) => setBorderWidth(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="auto">Normal (2 px)</option>
                <option value="1.5">Fino (1.5 px)</option>
                <option value="3">Medio (3 px)</option>
                <option value="4">Grueso (4 px)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Relleno interior
              </label>
              <select
                disabled={readOnly}
                value={fillOpacity}
                onChange={(e) => setFillOpacity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="auto">Suave por defecto</option>
                <option value="0">Sin fondo (0 %)</option>
                <option value="6">Muy suave (6 %)</option>
                <option value="12">Medio (12 %)</option>
                <option value="22">Intenso (22 %)</option>
              </select>
            </div>
          </div>

          {/* Opción para replicar este mismo estilo a TODOS los armarios de este esquema / instalación */}
          {allGroupsInDiagram.length > 1 && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/[0.07] dark:bg-[#182230] p-3">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={replicateToAllInDiagram}
                onChange={(e) => setReplicateToAllInDiagram(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded text-emerald-500"
              />
              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <CopyCheck className="h-3.5 w-3.5 text-emerald-500" />
                  <span>
                    Aplicar este mismo estilo a todos los recuadros de armarios de este esquema ({allGroupsInDiagram.length} armarios)
                  </span>
                </span>
                <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                  Replica este color y borde al resto de recuadros de esta instalación sin afectar a otras plantas ni al valor global de Administración.
                </span>
              </div>
            </label>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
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
              className="rounded-xl bg-emerald-500 px-5 py-2 font-bold text-slate-950 hover:bg-emerald-400"
            >
              {replicateToAllInDiagram
                ? `Aplicar a los ${allGroupsInDiagram.length} armarios`
                : 'Guardar estilo del armario'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
