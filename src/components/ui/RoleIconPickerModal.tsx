import React, { useEffect, useState } from 'react';
import { ImagePlus, RotateCcw, X } from 'lucide-react';
import {
  BUILTIN_ICON_KEYS,
  DEFAULT_ROLE_ICON_MAP,
  DEVICE_ROLE_LABELS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import {
  buildSortedBuiltinIconEntries,
  readAndResizeIconImageFile,
  renderIconBySpec,
} from './DeviceIconBadge';
import { AppColorPalettePicker } from './AppColorPalettePicker';

interface RoleIconPickerModalProps {
  open: boolean;
  role: DeviceRole | string | null;
  currentIconSpec: string;
  currentLabel: string;
  currentTextColor: string;
  readOnly?: boolean;
  /** Si es false (ej. desde ficha individual de dispositivo), oculta la edición del nombre global del rol. */
  allowEditRoleName?: boolean;
  onSave: (result: {
    iconSpec: string;
    customLabel?: string;
    textColor?: string;
  }) => Promise<void> | void;
  onClose: () => void;
}

export const RoleIconPickerModal: React.FC<RoleIconPickerModalProps> = ({
  open,
  role,
  currentIconSpec,
  currentLabel,
  currentTextColor,
  readOnly = false,
  allowEditRoleName = true,
  onSave,
  onClose,
}) => {
  const [selectedIcon, setSelectedIcon] = useState(currentIconSpec);
  const [labelInput, setLabelInput] = useState(currentLabel);
  const [textColor, setTextColor] = useState(currentTextColor);
  const [hoveredTitle, setHoveredTitle] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !role) return;
    setSelectedIcon(currentIconSpec || (DEFAULT_ROLE_ICON_MAP as Record<string, string>)[role] || 'hard_drive');
    setLabelInput(currentLabel || (DEVICE_ROLE_LABELS as Record<string, string>)[role] || role);
    setTextColor(currentTextColor || '');
    setHoveredTitle('');
    setError(null);
  }, [open, role, currentIconSpec, currentLabel, currentTextColor]);

  if (!open || !role) return null;

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readAndResizeIconImageFile(file);
      setSelectedIcon(dataUrl);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo procesar la imagen.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      iconSpec: selectedIcon,
      customLabel: labelInput.trim() || (DEVICE_ROLE_LABELS as Record<string, string>)[role] || role,
      textColor: textColor.trim() || undefined,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="icon-picker-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-3">
            <span
              style={
                textColor
                  ? {
                      backgroundColor: `${textColor}22`,
                      color: textColor,
                    }
                  : undefined
              }
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500"
            >
              {renderIconBySpec(selectedIcon, 'h-5 w-5')}
            </span>
            <div>
              <h3
                id="icon-picker-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Personalizar icono, nombre y color de texto
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pasa el ratón por cualquier icono de la galería para ver qué representa o sube tu propia foto.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {allowEditRoleName && (
            <div>
              <label
                htmlFor="role-custom-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Nombre visible de este tipo de elemento
              </label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  id="role-custom-name"
                  type="text"
                  disabled={readOnly}
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  style={textColor ? { color: textColor } : undefined}
                  className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setLabelInput((DEVICE_ROLE_LABELS as Record<string, string>)[role] || role)}
                  title="Restaurar nombre original"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Galería visual con todos los iconos dibujados */}
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Galería de iconos del sistema ({BUILTIN_ICON_KEYS.length})
              </span>
              <span className="h-4 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                {hoveredTitle}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-6 gap-2 sm:grid-cols-9">
              {buildSortedBuiltinIconEntries().map(({ key, label }) => {
                const isSelected = selectedIcon === key;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={readOnly}
                    title={label}
                    onMouseEnter={() => setHoveredTitle(label)}
                    onMouseLeave={() => setHoveredTitle('')}
                    onClick={() => setSelectedIcon(key)}
                    className={`flex flex-col items-center justify-center rounded-xl border p-2.5 transition ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-600 ring-2 ring-emerald-500/40 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-400 hover:bg-emerald-500/10 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200'
                    }`}
                  >
                    {renderIconBySpec(key, 'h-5 w-5')}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 p-2.5 text-xs dark:border-[#2a3a4e]">
              <span className="text-slate-600 dark:text-slate-400">
                ¿Prefieres usar tu propio símbolo o foto?
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Subir imagen desde el PC</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={readOnly}
                  onChange={(e) => void handleUploadPhoto(e)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Color del texto con selector de todos los colores en uso en la app */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
            <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Color del texto del elemento (elige cualquier color activo en la app o personalizado)
            </span>
            <AppColorPalettePicker
              value={textColor}
              onChange={setTextColor}
              disabled={readOnly}
              allowClear
              onClear={() => setTextColor('')}
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-700 dark:text-red-300">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
            <button
              type="button"
              disabled={readOnly}
              onClick={async () => {
                await onSave({
                  iconSpec: (DEFAULT_ROLE_ICON_MAP as Record<string, string>)[role] || 'hard_drive',
                  customLabel: (DEVICE_ROLE_LABELS as Record<string, string>)[role] || role,
                  textColor: undefined,
                });
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar sólo este icono/elemento</span>
            </button>

            <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={readOnly}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              Aplicar ajuste
            </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
