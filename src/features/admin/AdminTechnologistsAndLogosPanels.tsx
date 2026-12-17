import React, { useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEFAULT_CHIROPTERA_TECHNOLOGISTS,
  TECH_LOGO_ICON_LABELS,
  WIND_TECHNOLOGISTS,
  type TechLogoIconKey,
} from '../../domain/models/catalogs';
import type {
  AppSettings,
  CustomRealisticIconDefinition,
  TechLogoIndividualVariant,
  TechLogoRenderVariant,
} from '../../domain/models/entities';
import { renameTechnologistGloballyInDb } from '../../storage/repositories/windFarmSyncHelper';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { IconRestoreChoiceModal } from '../../components/ui/IconRestoreChoiceModal';
import {
  readAndResizeIconImageFile,
  renderIconBySpec,
} from '../../components/ui/DeviceIconBadge';
import {
  buildSortedTechLogoEntries,
  TechnologistLogoIllustration,
} from '../../components/ui/TechnologistLogoIcons';
import { generateId } from '../../utils/id';

export interface AdminTechPanelsSharedProps {
  settings: AppSettings | null;
  readOnly: boolean;
  updateVisualPreferences: (patch: {
    customWindTechnologists?: string[];
    removedDefaultWindTechnologists?: string[];
    customFaunaTechnologists?: string[];
    removedDefaultFaunaTechnologists?: string[];
    customChiropteraTechnologists?: string[];
    removedDefaultChiropteraTechnologists?: string[];
    techLogoDisplayStyle?: TechLogoRenderVariant;
    techLogoPerKeyStyle?: Record<string, TechLogoIndividualVariant>;
    removedDefaultTechLogoKeys?: string[];
    deletedCustomTechLogoIcons?: CustomRealisticIconDefinition[];
    techLogoCustomLabels?: Record<string, string>;
    techLogoCustomImages?: Record<string, string>;
    customTechLogoIcons?: CustomRealisticIconDefinition[];
  }) => Promise<void>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminTechLogosSection: React.FC<AdminTechPanelsSharedProps> = ({
  settings,
  readOnly,
  updateVisualPreferences,
  onFeedback,
  onError,
}) => {
  const [editingTechLogo, setEditingTechLogo] = useState<{
    key: string;
    labelInput: string;
    chosenMode: TechLogoIndividualVariant;
    imageOverride?: string;
    isCustomEntry?: boolean;
    isNew?: boolean;
  } | null>(null);

  const [pendingDeleteLogo, setPendingDeleteLogo] = useState<{
    key: string;
    label: string;
    isCustom: boolean;
  } | null>(null);

  const [restoreChoiceOpen, setRestoreChoiceOpen] = useState(false);

  const globalVariant: TechLogoRenderVariant =
    settings?.techLogoDisplayStyle ?? '3d_logo';

  const sortedLogoEntries = useMemo(
    () =>
      buildSortedTechLogoEntries(
        settings?.techLogoCustomLabels,
        settings?.techLogoCustomImages,
        settings?.customTechLogoIcons,
        globalVariant,
        settings?.techLogoPerKeyStyle,
        settings?.removedDefaultTechLogoKeys
      ),
    [
      globalVariant,
      settings?.customTechLogoIcons,
      settings?.removedDefaultTechLogoKeys,
      settings?.techLogoCustomImages,
      settings?.techLogoCustomLabels,
      settings?.techLogoPerKeyStyle,
    ]
  );

  const totalDeletedLogosCount =
    (settings?.removedDefaultTechLogoKeys ?? []).length +
    (settings?.deletedCustomTechLogoIcons ?? []).length;

  const hasSavedCustomChanges =
    Object.keys(settings?.techLogoPerKeyStyle ?? {}).length > 0 ||
    Object.keys(settings?.techLogoCustomImages ?? {}).length > 0 ||
    (settings?.customTechLogoIcons ?? []).length > 0;

  const handleSwitchGlobalMode = async (nextMode: TechLogoRenderVariant) => {
    // Cambiar entre los 4 modos NUNCA borra `techLogoPerKeyStyle` ni `techLogoCustomImages`,
    // garantizando que el modo «Personalizado» conserva siempre todos los cambios manuales!
    await updateVisualPreferences({
      techLogoDisplayStyle: nextMode,
    });
    const modeNames: Record<TechLogoRenderVariant, string> = {
      '3d_logo': 'Logo 3D (sin recuadro)',
      '3d_plaque': 'Placa 3D',
      official_flat: 'Logo Oficial de cada compañía',
      custom: 'Personalizado (con tus ajustes individuales guardados)',
    };
    onFeedback(`Modo activo de logos de tecnólogos: «${modeNames[nextMode]}».`);
  };

  const handleExecuteRestore = async (includeDeleted: boolean) => {
    setRestoreChoiceOpen(false);
    if (includeDeleted) {
      const recoveredCustom = [
        ...(settings?.customTechLogoIcons ?? []),
        ...(settings?.deletedCustomTechLogoIcons ?? []),
      ];
      // Evitar claves repetidas si ya existía
      const seen = new Set<string>();
      const uniqueCustom = recoveredCustom.filter((c) => {
        if (seen.has(c.key)) return false;
        seen.add(c.key);
        return true;
      });
      await updateVisualPreferences({
        techLogoDisplayStyle: '3d_logo',
        techLogoPerKeyStyle: {},
        techLogoCustomLabels: {},
        techLogoCustomImages: {},
        removedDefaultTechLogoKeys: [],
        customTechLogoIcons: uniqueCustom,
        deletedCustomTechLogoIcons: [],
      });
      onFeedback(
        'Logos de tecnólogos restaurados incluyendo todos los iconos eliminados.'
      );
    } else {
      await updateVisualPreferences({
        techLogoDisplayStyle: '3d_logo',
        techLogoPerKeyStyle: {},
        techLogoCustomLabels: {},
        techLogoCustomImages: {},
      });
      onFeedback(
        'Configuración de logos restaurada manteniendo ocultos los iconos eliminados.'
      );
    }
  };

  return (
    <section
      id="admin-sec-tech-logos"
      className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]"
    >
      <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
        <div className="flex items-center gap-2.5">
          <Award className="h-5 w-5 shrink-0 text-amber-500" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Iconos de Logos de Tecnólogos (Iconos Libres en Esquemas)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {sortedLogoEntries.length} iconos activos. Alterna entre los 4 modos (<strong>Logo 3D</strong>, <strong>Placa 3D</strong>, <strong>Logo Oficial</strong> y <strong>Personalizado</strong>): tus ajustes individuales quedan siempre guardados en <em>Personalizado</em>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Selector de los 4 modos de visualización */}
          <div className="inline-flex flex-wrap rounded-xl border border-slate-300 bg-slate-50 p-0.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230]">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleSwitchGlobalMode('3d_logo')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                globalVariant === '3d_logo'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Logo 3D</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleSwitchGlobalMode('3d_plaque')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                globalVariant === '3d_plaque'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Placa 3D</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleSwitchGlobalMode('official_flat')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                globalVariant === 'official_flat'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <BadgeCheck className="h-3.5 w-3.5" />
              <span>Logo Oficial</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleSwitchGlobalMode('custom')}
              title="Activa la combinación personalizada con todos los cambios individuales o imágenes que hayas configurado"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold transition ${
                globalVariant === 'custom'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>
                Personalizado{hasSavedCustomChanges ? ' •' : ''}
              </span>
            </button>
          </div>

          <button
            type="button"
            disabled={readOnly}
            onClick={() =>
              setEditingTechLogo({
                key: `custom_tlogo_${generateId().slice(0, 8)}`,
                labelInput: '',
                chosenMode: 'custom_image',
                imageOverride: undefined,
                isCustomEntry: true,
                isNew: true,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Añadir logo</span>
          </button>

          <button
            type="button"
            disabled={readOnly}
            onClick={() => setRestoreChoiceOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>
              Restaurar
              {totalDeletedLogosCount > 0 ? ` (${totalDeletedLogosCount} elim.)` : ''}
            </span>
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {sortedLogoEntries.map((item) => (
          <div
            key={`tlogo-${item.key}`}
            className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs transition ${
              item.isCustom
                ? 'border-amber-500/45 bg-amber-500/[0.06] dark:bg-[#182230]'
                : 'border-slate-200 bg-slate-50/70 hover:border-amber-500/50 dark:border-[#223042] dark:bg-[#182230]'
            }`}
          >
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                setEditingTechLogo({
                  key: item.key,
                  labelInput: item.label,
                  chosenMode:
                    globalVariant === 'custom'
                      ? item.savedCustomVariant
                      : item.effectiveVariant,
                  imageOverride: item.isCustom
                    ? item.previewSpec
                    : settings?.techLogoCustomImages?.[item.key],
                  isCustomEntry: item.isCustom,
                  isNew: false,
                })
              }
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            >
              <TechnologistLogoIllustration
                spec={item.previewSpec}
                className="h-10 w-16 shrink-0"
              />
              <span
                className={`truncate ${
                  item.isCustom
                    ? 'font-bold text-slate-900 dark:text-white'
                    : 'font-semibold text-slate-900 dark:text-slate-100'
                }`}
              >
                {item.label}
              </span>
            </button>

            <div className="flex shrink-0 items-center gap-1">
              <label
                title="Subir imagen propia desde el PC (se guardará en modo Personalizado)"
                className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
              >
                <ImagePlus className="h-3.5 w-3.5 text-amber-500" />
                <input
                  type="file"
                  accept="image/*"
                  disabled={readOnly}
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const dataUrl = await readAndResizeIconImageFile(
                        file,
                        180
                      );
                      if (item.isCustom) {
                        await updateVisualPreferences({
                          techLogoDisplayStyle: 'custom',
                          customTechLogoIcons: (
                            settings?.customTechLogoIcons ?? []
                          ).map((c) =>
                            c.key === item.key
                              ? { ...c, imageDataUrl: dataUrl }
                              : c
                          ),
                        });
                      } else {
                        await updateVisualPreferences({
                          techLogoDisplayStyle: 'custom',
                          techLogoCustomImages: {
                            ...(settings?.techLogoCustomImages ?? {}),
                            [item.key]: dataUrl,
                          },
                          techLogoPerKeyStyle: {
                            ...(settings?.techLogoPerKeyStyle ?? {}),
                            [item.key]: 'custom_image',
                          },
                        });
                      }
                      onFeedback(
                        `Imagen personalizada aplicada a «${item.label}» (guardado en modo Personalizado).`
                      );
                    } catch (err) {
                      onError(
                        err instanceof Error
                          ? err.message
                          : 'No se pudo procesar la imagen.'
                      );
                    } finally {
                      e.target.value = '';
                    }
                  }}
                />
              </label>

              <button
                type="button"
                disabled={readOnly}
                onClick={() =>
                  setPendingDeleteLogo({
                    key: item.key,
                    label: item.label,
                    isCustom: item.isCustom,
                  })
                }
                title={`Eliminar icono «${item.label}»`}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Modal individual para editar cualquiera de los 4 estilos o restaurar ese icono individualmente */}
      {editingTechLogo !== null && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingTechLogo.isNew
                  ? 'Añadir Nuevo Logo de Tecnólogo'
                  : 'Personalizar Icono de Logo de Tecnólogo'}
              </h3>

              <div className="flex items-center gap-1.5">
                {!editingTechLogo.isNew && !editingTechLogo.isCustomEntry && (
                  <button
                    type="button"
                    title="Restaurar nombre y estilo original de este icono"
                    onClick={async () => {
                      const k = editingTechLogo.key;
                      const origLabel =
                        TECH_LOGO_ICON_LABELS[k as TechLogoIconKey] ?? k;
                      const nextLabels = {
                        ...(settings?.techLogoCustomLabels ?? {}),
                      };
                      delete nextLabels[k];
                      const nextImgs = {
                        ...(settings?.techLogoCustomImages ?? {}),
                      };
                      delete nextImgs[k];
                      const nextPerKey = {
                        ...(settings?.techLogoPerKeyStyle ?? {}),
                      };
                      delete nextPerKey[k];
                      await updateVisualPreferences({
                        techLogoCustomLabels: nextLabels,
                        techLogoCustomImages: nextImgs,
                        techLogoPerKeyStyle: nextPerKey,
                      });
                      setEditingTechLogo(null);
                      onFeedback(`Icono «${origLabel}» restaurado a sus valores originales.`);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restaurar este icono</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setEditingTechLogo(null)}
                  className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {!editingTechLogo.isNew && !editingTechLogo.isCustomEntry && (
                <div>
                  <span className="block font-bold text-slate-700 dark:text-slate-300">
                    Elige el formato visual para este tecnólogo (se guardará en «Personalizado»):
                  </span>
                  <div className="mt-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingTechLogo((prev) =>
                          prev ? { ...prev, chosenMode: '3d_logo' } : null
                        )
                      }
                      className={`flex flex-col items-center justify-between gap-2 rounded-xl border p-3 text-center transition ${
                        editingTechLogo.chosenMode === '3d_logo'
                          ? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/35'
                          : 'border-slate-200 bg-slate-50 hover:border-amber-400 dark:border-[#223042] dark:bg-[#182230]'
                      }`}
                    >
                      <TechnologistLogoIllustration
                        spec={`logo3d::${editingTechLogo.key}`}
                        className="h-11 w-20"
                      />
                      <span className="font-bold text-slate-900 dark:text-white">
                        1. Logo 3D
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setEditingTechLogo((prev) =>
                          prev ? { ...prev, chosenMode: '3d_plaque' } : null
                        )
                      }
                      className={`flex flex-col items-center justify-between gap-2 rounded-xl border p-3 text-center transition ${
                        editingTechLogo.chosenMode === '3d_plaque'
                          ? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/35'
                          : 'border-slate-200 bg-slate-50 hover:border-amber-400 dark:border-[#223042] dark:bg-[#182230]'
                      }`}
                    >
                      <TechnologistLogoIllustration
                        spec={`plaque::${editingTechLogo.key}`}
                        className="h-11 w-20"
                      />
                      <span className="font-bold text-slate-900 dark:text-white">
                        2. Placa 3D
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setEditingTechLogo((prev) =>
                          prev ? { ...prev, chosenMode: 'official_flat' } : null
                        )
                      }
                      className={`flex flex-col items-center justify-between gap-2 rounded-xl border p-3 text-center transition ${
                        editingTechLogo.chosenMode === 'official_flat'
                          ? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/35'
                          : 'border-slate-200 bg-slate-50 hover:border-amber-400 dark:border-[#223042] dark:bg-[#182230]'
                      }`}
                    >
                      <TechnologistLogoIllustration
                        spec={`official::${editingTechLogo.key}`}
                        className="h-11 w-20"
                      />
                      <span className="font-bold text-slate-900 dark:text-white">
                        3. Logo Oficial
                      </span>
                    </button>

                    <label
                      className={`flex cursor-pointer flex-col items-center justify-between gap-2 rounded-xl border p-3 text-center transition ${
                        editingTechLogo.chosenMode === 'custom_image'
                          ? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/35'
                          : 'border-slate-200 bg-slate-50 hover:border-amber-400 dark:border-[#223042] dark:bg-[#182230]'
                      }`}
                    >
                      {editingTechLogo.imageOverride ? (
                        <TechnologistLogoIllustration
                          spec={editingTechLogo.imageOverride}
                          className="h-11 w-20"
                        />
                      ) : (
                        <div className="flex h-11 w-20 items-center justify-center rounded-lg border border-dashed border-slate-400 text-amber-500">
                          <ImagePlus className="h-5 w-5" />
                        </div>
                      )}
                      <span className="font-bold text-slate-900 dark:text-white">
                        4. Subir imagen…
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUrl = await readAndResizeIconImageFile(
                              file,
                              180
                            );
                            setEditingTechLogo((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    chosenMode: 'custom_image',
                                    imageOverride: dataUrl,
                                  }
                                : null
                            );
                          } catch (err) {
                            onError(
                              err instanceof Error
                                ? err.message
                                : 'No se pudo procesar la imagen.'
                            );
                          } finally {
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}

              {(editingTechLogo.isNew || editingTechLogo.isCustomEntry) && (
                <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#223042] dark:bg-[#182230]">
                  <TechnologistLogoIllustration
                    spec={
                      editingTechLogo.imageOverride ??
                      'logo3d::tlogo_omterra_official'
                    }
                    className="h-16 w-28"
                  />
                  <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>Subir imagen (PNG / SVG / WebP)…</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await readAndResizeIconImageFile(
                            file,
                            180
                          );
                          setEditingTechLogo((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  chosenMode: 'custom_image',
                                  imageOverride: dataUrl,
                                }
                              : null
                          );
                        } catch (err) {
                          onError(
                            err instanceof Error
                              ? err.message
                              : 'No se pudo procesar la imagen.'
                          );
                        } finally {
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Nombre visible del logo de tecnólogo
                </label>
                <input
                  type="text"
                  value={editingTechLogo.labelInput}
                  onChange={(e) =>
                    setEditingTechLogo((prev) =>
                      prev ? { ...prev, labelInput: e.target.value } : null
                    )
                  }
                  placeholder="Ej. Omterra / Vestas / ABB…"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setEditingTechLogo(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const item = editingTechLogo;
                  if (!item) return;
                  const cleanLabel =
                    item.labelInput.trim() || 'Logo de Tecnólogo';

                  if (item.isNew) {
                    if (!item.imageOverride) {
                      onError(
                        'Sube una imagen PNG/SVG/WebP para añadir un nuevo logo manual.'
                      );
                      return;
                    }
                    await updateVisualPreferences({
                      techLogoDisplayStyle: 'custom',
                      customTechLogoIcons: [
                        ...(settings?.customTechLogoIcons ?? []),
                        {
                          key: item.key,
                          label: cleanLabel,
                          imageDataUrl: item.imageOverride,
                        },
                      ],
                    });
                  } else if (item.isCustomEntry) {
                    await updateVisualPreferences({
                      techLogoDisplayStyle: 'custom',
                      customTechLogoIcons: (
                        settings?.customTechLogoIcons ?? []
                      ).map((c) =>
                        c.key === item.key
                          ? {
                              ...c,
                              label: cleanLabel,
                              imageDataUrl:
                                item.imageOverride ?? c.imageDataUrl,
                            }
                          : c
                      ),
                    });
                  } else {
                    const nextLabels = {
                      ...(settings?.techLogoCustomLabels ?? {}),
                      [item.key]: cleanLabel,
                    };
                    const nextImgs = {
                      ...(settings?.techLogoCustomImages ?? {}),
                    };
                    const nextPerKey = {
                      ...(settings?.techLogoPerKeyStyle ?? {}),
                    };

                    if (
                      item.chosenMode === 'custom_image' &&
                      item.imageOverride
                    ) {
                      nextImgs[item.key] = item.imageOverride;
                      nextPerKey[item.key] = 'custom_image';
                    } else {
                      nextPerKey[item.key] =
                        item.chosenMode === 'custom_image'
                          ? '3d_logo'
                          : item.chosenMode;
                    }

                    await updateVisualPreferences({
                      techLogoDisplayStyle: 'custom',
                      techLogoCustomLabels: nextLabels,
                      techLogoCustomImages: nextImgs,
                      techLogoPerKeyStyle: nextPerKey,
                    });
                  }

                  setEditingTechLogo(null);
                  onFeedback(
                    `Logo «${cleanLabel}» actualizado y guardado en modo Personalizado.`
                  );
                }}
                className="rounded-xl bg-amber-500 px-4 py-2 font-bold text-slate-950 hover:bg-amber-400"
              >
                Guardar en Personalizado
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteLogo !== null}
        danger
        title="Eliminar icono de tecnólogo"
        description={
          pendingDeleteLogo
            ? `¿Estás seguro de eliminar el icono de tecnólogo «${pendingDeleteLogo.label}»? Quedará archivado como eliminado para que al restaurar puedas decidir si recuperarlo o no.`
            : ''
        }
        confirmLabel="Sí, eliminar icono"
        onConfirm={async () => {
          if (!pendingDeleteLogo) return;
          const target = pendingDeleteLogo;
          setPendingDeleteLogo(null);
          if (target.isCustom) {
            const foundCustom = (settings?.customTechLogoIcons ?? []).find(
              (c) => c.key === target.key
            );
            await updateVisualPreferences({
              customTechLogoIcons: (
                settings?.customTechLogoIcons ?? []
              ).filter((c) => c.key !== target.key),
              deletedCustomTechLogoIcons: foundCustom
                ? [
                    ...(settings?.deletedCustomTechLogoIcons ?? []),
                    foundCustom,
                  ]
                : settings?.deletedCustomTechLogoIcons ?? [],
            });
          } else {
            const curRemoved = settings?.removedDefaultTechLogoKeys ?? [];
            if (!curRemoved.includes(target.key)) {
              await updateVisualPreferences({
                removedDefaultTechLogoKeys: [...curRemoved, target.key],
              });
            }
          }
          onFeedback(`Icono de tecnólogo «${target.label}» eliminado.`);
        }}
        onCancel={() => setPendingDeleteLogo(null)}
      />

      {/* Pregunta obligatoria al pulsar Restaurar: incluir o no los iconos eliminados */}
      <IconRestoreChoiceModal
        open={restoreChoiceOpen}
        sectionTitle="Iconos de Logos de Tecnólogos"
        deletedCount={totalDeletedLogosCount}
        onRestoreKeepDeleted={() => void handleExecuteRestore(false)}
        onRestoreIncludingDeleted={() => void handleExecuteRestore(true)}
        onCancel={() => setRestoreChoiceOpen(false)}
      />
    </section>
  );
};

export const AdminTechnologistsCatalogSection: React.FC<
  AdminTechPanelsSharedProps
> = ({ settings, readOnly, updateVisualPreferences, onFeedback, onError }) => {
  const [newWindTech, setNewWindTech] = useState('');
  const [newAviTech, setNewAviTech] = useState('');
  const [newChiroTech, setNewChiroTech] = useState('');

  const [renamingTechModal, setRenamingTechModal] = useState<{
    category: 'wind' | 'avifauna' | 'chiroptera';
    oldName: string;
    newNameInput: string;
  } | null>(null);
  const [renamingBusy, setRenamingBusy] = useState(false);

  const windTechList = useMemo(() => {
    const removed = new Set(settings?.removedDefaultWindTechnologists ?? []);
    const base = WIND_TECHNOLOGISTS.filter((t) => !removed.has(t));
    return Array.from(
      new Set([...base, ...(settings?.customWindTechnologists ?? [])])
    ).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [
    settings?.customWindTechnologists,
    settings?.removedDefaultWindTechnologists,
  ]);

  const aviTechList = useMemo(() => {
    const removed = new Set(settings?.removedDefaultFaunaTechnologists ?? []);
    const base = DEFAULT_AVIFAUNA_TECHNOLOGISTS.filter((t) => !removed.has(t));
    return Array.from(
      new Set([...base, ...(settings?.customFaunaTechnologists ?? [])])
    ).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [
    settings?.customFaunaTechnologists,
    settings?.removedDefaultFaunaTechnologists,
  ]);

  const chiroTechList = useMemo(() => {
    const removed = new Set(
      settings?.removedDefaultChiropteraTechnologists ?? []
    );
    const base = DEFAULT_CHIROPTERA_TECHNOLOGISTS.filter(
      (t) => !removed.has(t)
    );
    const customChiro =
      settings?.customChiropteraTechnologists ??
      settings?.customFaunaTechnologists ??
      [];
    return Array.from(new Set([...base, ...customChiro])).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
  }, [
    settings?.customChiropteraTechnologists,
    settings?.customFaunaTechnologists,
    settings?.removedDefaultChiropteraTechnologists,
  ]);

  const handleAddWindTech = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newWindTech.trim();
    if (!clean) return;
    const curCustom = settings?.customWindTechnologists ?? [];
    const curRemoved = settings?.removedDefaultWindTechnologists ?? [];
    await updateVisualPreferences({
      customWindTechnologists: curCustom.some(
        (x) => x.toLowerCase() === clean.toLowerCase()
      )
        ? curCustom
        : [...curCustom, clean],
      removedDefaultWindTechnologists: curRemoved.filter(
        (r) => r.toLowerCase() !== clean.toLowerCase()
      ),
    });
    setNewWindTech('');
    onFeedback(`Tecnólogo de aerogeneradores «${clean}» añadido.`);
  };

  const handleRemoveWindTech = async (name: string) => {
    const isDef = (WIND_TECHNOLOGISTS as readonly string[]).includes(name);
    const curCustom = settings?.customWindTechnologists ?? [];
    const curRemoved = settings?.removedDefaultWindTechnologists ?? [];
    await updateVisualPreferences({
      customWindTechnologists: curCustom.filter((x) => x !== name),
      removedDefaultWindTechnologists:
        isDef && !curRemoved.includes(name)
          ? [...curRemoved, name]
          : curRemoved,
    });
    onFeedback(`Tecnólogo de aerogeneradores «${name}» quitado de la lista.`);
  };

  const handleAddAviTech = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newAviTech.trim();
    if (!clean) return;
    const curCustom = settings?.customFaunaTechnologists ?? [];
    const curRemoved = settings?.removedDefaultFaunaTechnologists ?? [];
    await updateVisualPreferences({
      customFaunaTechnologists: curCustom.some(
        (x) => x.toLowerCase() === clean.toLowerCase()
      )
        ? curCustom
        : [...curCustom, clean],
      removedDefaultFaunaTechnologists: curRemoved.filter(
        (r) => r.toLowerCase() !== clean.toLowerCase()
      ),
    });
    setNewAviTech('');
    onFeedback(`Tecnólogo de Avifauna «${clean}» añadido.`);
  };

  const handleRemoveAviTech = async (name: string) => {
    const isDef = (
      DEFAULT_AVIFAUNA_TECHNOLOGISTS as readonly string[]
    ).includes(name);
    const curCustom = settings?.customFaunaTechnologists ?? [];
    const curRemoved = settings?.removedDefaultFaunaTechnologists ?? [];
    await updateVisualPreferences({
      customFaunaTechnologists: curCustom.filter((x) => x !== name),
      removedDefaultFaunaTechnologists:
        isDef && !curRemoved.includes(name)
          ? [...curRemoved, name]
          : curRemoved,
    });
    onFeedback(`Tecnólogo de Avifauna «${name}» quitado de la lista.`);
  };

  const handleAddChiroTech = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newChiroTech.trim();
    if (!clean) return;
    const curCustom =
      settings?.customChiropteraTechnologists ??
      settings?.customFaunaTechnologists ??
      [];
    const curRemoved = settings?.removedDefaultChiropteraTechnologists ?? [];
    await updateVisualPreferences({
      customChiropteraTechnologists: curCustom.some(
        (x) => x.toLowerCase() === clean.toLowerCase()
      )
        ? curCustom
        : [...curCustom, clean],
      removedDefaultChiropteraTechnologists: curRemoved.filter(
        (r) => r.toLowerCase() !== clean.toLowerCase()
      ),
    });
    setNewChiroTech('');
    onFeedback(`Tecnólogo de Quirópteros «${clean}» añadido.`);
  };

  const handleRemoveChiroTech = async (name: string) => {
    const isDef = (
      DEFAULT_CHIROPTERA_TECHNOLOGISTS as readonly string[]
    ).includes(name);
    const curCustom =
      settings?.customChiropteraTechnologists ??
      settings?.customFaunaTechnologists ??
      [];
    const curRemoved = settings?.removedDefaultChiropteraTechnologists ?? [];
    await updateVisualPreferences({
      customChiropteraTechnologists: curCustom.filter((x) => x !== name),
      removedDefaultChiropteraTechnologists:
        isDef && !curRemoved.includes(name)
          ? [...curRemoved, name]
          : curRemoved,
    });
    onFeedback(`Tecnólogo de Quirópteros «${name}» quitado de la lista.`);
  };

  const handleConfirmGlobalRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingTechModal) return;
    const { category, oldName, newNameInput } = renamingTechModal;
    const cleanNew = newNameInput.trim();
    if (!cleanNew || cleanNew === oldName) {
      setRenamingTechModal(null);
      return;
    }

    setRenamingBusy(true);
    try {
      const stats = await renameTechnologistGloballyInDb({
        category,
        oldName,
        newName: cleanNew,
      });

      if (category === 'wind') {
        const isOldDefault = (WIND_TECHNOLOGISTS as readonly string[]).includes(
          oldName
        );
        const isNewDefault = (WIND_TECHNOLOGISTS as readonly string[]).includes(
          cleanNew
        );
        const nextCustom = (settings?.customWindTechnologists ?? []).filter(
          (x) =>
            x.toLowerCase() !== oldName.toLowerCase() &&
            x.toLowerCase() !== cleanNew.toLowerCase()
        );
        if (!isNewDefault) nextCustom.push(cleanNew);

        let nextRemoved = (
          settings?.removedDefaultWindTechnologists ?? []
        ).filter((r) => r.toLowerCase() !== cleanNew.toLowerCase());
        if (isOldDefault && !nextRemoved.includes(oldName)) {
          nextRemoved = [...nextRemoved, oldName];
        }

        await updateVisualPreferences({
          customWindTechnologists: nextCustom,
          removedDefaultWindTechnologists: nextRemoved,
        });
      } else if (category === 'avifauna') {
        const isOldDefault = (
          DEFAULT_AVIFAUNA_TECHNOLOGISTS as readonly string[]
        ).includes(oldName);
        const isNewDefault = (
          DEFAULT_AVIFAUNA_TECHNOLOGISTS as readonly string[]
        ).includes(cleanNew);
        const nextCustom = (settings?.customFaunaTechnologists ?? []).filter(
          (x) =>
            x.toLowerCase() !== oldName.toLowerCase() &&
            x.toLowerCase() !== cleanNew.toLowerCase()
        );
        if (!isNewDefault) nextCustom.push(cleanNew);

        let nextRemoved = (
          settings?.removedDefaultFaunaTechnologists ?? []
        ).filter((r) => r.toLowerCase() !== cleanNew.toLowerCase());
        if (isOldDefault && !nextRemoved.includes(oldName)) {
          nextRemoved = [...nextRemoved, oldName];
        }

        await updateVisualPreferences({
          customFaunaTechnologists: nextCustom,
          removedDefaultFaunaTechnologists: nextRemoved,
        });
      } else {
        const isOldDefault = (
          DEFAULT_CHIROPTERA_TECHNOLOGISTS as readonly string[]
        ).includes(oldName);
        const isNewDefault = (
          DEFAULT_CHIROPTERA_TECHNOLOGISTS as readonly string[]
        ).includes(cleanNew);
        const baseCustom =
          settings?.customChiropteraTechnologists ??
          settings?.customFaunaTechnologists ??
          [];
        const nextCustom = baseCustom.filter(
          (x) =>
            x.toLowerCase() !== oldName.toLowerCase() &&
            x.toLowerCase() !== cleanNew.toLowerCase()
        );
        if (!isNewDefault) nextCustom.push(cleanNew);

        let nextRemoved = (
          settings?.removedDefaultChiropteraTechnologists ?? []
        ).filter((r) => r.toLowerCase() !== cleanNew.toLowerCase());
        if (isOldDefault && !nextRemoved.includes(oldName)) {
          nextRemoved = [...nextRemoved, oldName];
        }

        await updateVisualPreferences({
          customChiropteraTechnologists: nextCustom,
          removedDefaultChiropteraTechnologists: nextRemoved,
        });
      }

      setRenamingTechModal(null);
      onFeedback(
        `Tecnólogo renombrado de «${oldName}» a «${cleanNew}» (${stats.updatedInstallations} instalación(es) y ${stats.updatedTurbines} aerogenerador(es) actualizados en toda la app).`
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'No se pudo renombrar el tecnólogo.'
      );
    } finally {
      setRenamingBusy(false);
    }
  };

  return (
    <section
      id="admin-sec-technologists"
      className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Wind className="h-5 w-5 text-emerald-500" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Gestión de Tecnólogos (Aerogeneradores, Avifauna y Quirópteros)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Añade tecnólogos, edita su nombre corporativo con el lápiz (✎) para propagarlo a todos los parques/aeros o restaura cada categoría individualmente con su botón circular.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={readOnly}
          onClick={async () => {
            await updateVisualPreferences({
              removedDefaultWindTechnologists: [],
              removedDefaultFaunaTechnologists: [],
              removedDefaultChiropteraTechnologists: [],
            });
            onFeedback(
              'Tecnólogos base de las 3 categorías restaurados.'
            );
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Restaurar todos</span>
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* 1. Tecnólogos de Aerogeneradores (con botón circular de restauración individual) */}
        <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] dark:bg-[#182230] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <Wind className="h-4 w-4 text-emerald-500" />
              <span>Tecnólogos de Aerogeneradores ({windTechList.length})</span>
            </div>
            <button
              type="button"
              disabled={readOnly}
              title="Restaurar individualmente los tecnólogos base de Aerogeneradores"
              onClick={async () => {
                await updateVisualPreferences({
                  removedDefaultWindTechnologists: [],
                });
                onFeedback('Tecnólogos base de Aerogeneradores restaurados.');
              }}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-emerald-500 hover:text-emerald-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <form onSubmit={handleAddWindTech} className="flex gap-1.5">
            <input
              type="text"
              disabled={readOnly}
              value={newWindTech}
              onChange={(e) => setNewWindTech(e.target.value)}
              placeholder="Nuevo tecnólogo aero…"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
            <button
              type="submit"
              disabled={readOnly || !newWindTech.trim()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir</span>
            </button>
          </form>

          <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pt-1">
            {windTechList.map((t) => (
              <span
                key={`wt-${t}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200"
              >
                <span>{t}</span>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setRenamingTechModal({
                          category: 'wind',
                          oldName: t,
                          newNameInput: t,
                        })
                      }
                      title={`Editar nombre de «${t}» en toda la app`}
                      className="rounded p-0.5 text-slate-400 hover:text-emerald-500"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveWindTech(t)}
                      title={`Quitar ${t} del selector`}
                      className="rounded p-0.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </span>
            ))}
          </div>
        </div>

        {/* 2. Tecnólogos de Avifauna (con botón circular de restauración individual) */}
        <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.04] dark:bg-[#182230] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <span className="text-sky-500">
                {renderIconBySpec('bird_avifauna', 'h-4 w-4')}
              </span>
              <span>Tecnólogos de Avifauna ({aviTechList.length})</span>
            </div>
            <button
              type="button"
              disabled={readOnly}
              title="Restaurar individualmente los tecnólogos base de Avifauna"
              onClick={async () => {
                await updateVisualPreferences({
                  removedDefaultFaunaTechnologists: [],
                });
                onFeedback('Tecnólogos base de Avifauna restaurados.');
              }}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-sky-500 hover:text-sky-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <form onSubmit={handleAddAviTech} className="flex gap-1.5">
            <input
              type="text"
              disabled={readOnly}
              value={newAviTech}
              onChange={(e) => setNewAviTech(e.target.value)}
              placeholder="Nuevo tecnólogo avifauna…"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
            <button
              type="submit"
              disabled={readOnly || !newAviTech.trim()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 font-bold text-white hover:bg-sky-500 disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir</span>
            </button>
          </form>

          <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pt-1">
            {aviTechList.map((t) => (
              <span
                key={`at-${t}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200"
              >
                <span>{t}</span>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setRenamingTechModal({
                          category: 'avifauna',
                          oldName: t,
                          newNameInput: t,
                        })
                      }
                      title={`Editar nombre de «${t}» en toda la app`}
                      className="rounded p-0.5 text-slate-400 hover:text-sky-500"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveAviTech(t)}
                      title={`Quitar ${t} del selector`}
                      className="rounded p-0.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </span>
            ))}
          </div>
        </div>

        {/* 3. Tecnólogos de Quirópteros (con botón circular de restauración individual) */}
        <div className="space-y-3 rounded-xl border border-purple-500/30 bg-purple-500/[0.04] dark:bg-[#182230] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <span className="text-purple-500">
                {renderIconBySpec('bat_chiroptera', 'h-4 w-4')}
              </span>
              <span>Tecnólogos de Quirópteros ({chiroTechList.length})</span>
            </div>
            <button
              type="button"
              disabled={readOnly}
              title="Restaurar individualmente los tecnólogos base de Quirópteros"
              onClick={async () => {
                await updateVisualPreferences({
                  removedDefaultChiropteraTechnologists: [],
                });
                onFeedback('Tecnólogos base de Quirópteros restaurados.');
              }}
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 transition hover:border-purple-500 hover:text-purple-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <form onSubmit={handleAddChiroTech} className="flex gap-1.5">
            <input
              type="text"
              disabled={readOnly}
              value={newChiroTech}
              onChange={(e) => setNewChiroTech(e.target.value)}
              placeholder="Nuevo tecnólogo quirópteros…"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
            <button
              type="submit"
              disabled={readOnly || !newChiroTech.trim()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1.5 font-bold text-white hover:bg-purple-500 disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir</span>
            </button>
          </form>

          <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto pt-1">
            {chiroTechList.map((t) => (
              <span
                key={`ct-${t}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200"
              >
                <span>{t}</span>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setRenamingTechModal({
                          category: 'chiroptera',
                          oldName: t,
                          newNameInput: t,
                        })
                      }
                      title={`Editar nombre de «${t}» en toda la app`}
                      className="rounded p-0.5 text-slate-400 hover:text-purple-500"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveChiroTech(t)}
                      title={`Quitar ${t} del selector`}
                      className="rounded p-0.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>

      {renamingTechModal !== null && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmGlobalRename}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Renombrar Tecnólogo en toda la App
              </h3>
              <button
                type="button"
                onClick={() => setRenamingTechModal(null)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                Vas a renombrar el tecnólogo{' '}
                <strong className="text-slate-900 dark:text-white">
                  «{renamingTechModal.oldName}»
                </strong>
                . Todos los parques eólicos y aerogeneradores que ya tengas creados con este tecnólogo conservarán sus datos y pasarán automáticamente al nuevo nombre:
              </p>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Nuevo nombre del tecnólogo *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  disabled={renamingBusy}
                  value={renamingTechModal.newNameInput}
                  onChange={(e) =>
                    setRenamingTechModal((prev) =>
                      prev ? { ...prev, newNameInput: e.target.value } : null
                    )
                  }
                  placeholder="Ej. Omterra"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setRenamingTechModal(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  renamingBusy || !renamingTechModal.newNameInput.trim()
                }
                className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-45"
              >
                {renamingBusy
                  ? 'Actualizando en toda la app…'
                  : 'Aplicar cambio global'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};
