import React, { useMemo, useState } from 'react';
import { Award, ImagePlus, Plus, RotateCcw, Trash2, Wind } from 'lucide-react';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEFAULT_CHIROPTERA_TECHNOLOGISTS,
  WIND_TECHNOLOGISTS,
} from '../../domain/models/catalogs';
import type {
  AppSettings,
  CustomRealisticIconDefinition,
} from '../../domain/models/entities';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import {
  readAndResizeIconImageFile,
  renderIconBySpec,
} from '../../components/ui/DeviceIconBadge';
import {
  buildSortedTechLogoEntries,
  TechnologistLogoIllustration,
} from '../../components/ui/TechnologistLogoIcons';
import { generateId } from '../../utils/id';

interface AdminTechnologistsAndLogosPanelsProps {
  settings: AppSettings | null;
  readOnly: boolean;
  updateVisualPreferences: (patch: {
    customWindTechnologists?: string[];
    removedDefaultWindTechnologists?: string[];
    customFaunaTechnologists?: string[];
    removedDefaultFaunaTechnologists?: string[];
    customChiropteraTechnologists?: string[];
    removedDefaultChiropteraTechnologists?: string[];
    techLogoCustomLabels?: Record<string, string>;
    techLogoCustomImages?: Record<string, string>;
    customTechLogoIcons?: CustomRealisticIconDefinition[];
  }) => Promise<void>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminTechnologistsAndLogosPanels: React.FC<
  AdminTechnologistsAndLogosPanelsProps
> = ({ settings, readOnly, updateVisualPreferences, onFeedback, onError }) => {
  const [newWindTech, setNewWindTech] = useState('');
  const [newAviTech, setNewAviTech] = useState('');
  const [newChiroTech, setNewChiroTech] = useState('');

  const [editingTechLogo, setEditingTechLogo] = useState<{
    key: string;
    labelInput: string;
    imageOverride?: string;
    isNew?: boolean;
  } | null>(null);

  const [pendingDeleteCustomLogoKey, setPendingDeleteCustomLogoKey] = useState<
    string | null
  >(null);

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

  const sortedLogoEntries = useMemo(
    () =>
      buildSortedTechLogoEntries(
        settings?.techLogoCustomLabels,
        settings?.techLogoCustomImages,
        settings?.customTechLogoIcons
      ),
    [
      settings?.customTechLogoIcons,
      settings?.techLogoCustomImages,
      settings?.techLogoCustomLabels,
    ]
  );

  // Handlers de alta y baja de tecnólogos (Aeros, Avifauna y Quirópteros)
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

  return (
    <>
      {/* SECCIÓN A: CATÁLOGO DE TECNÓLOGOS (AEROGENERADORES, AVIFAUNA Y QUIRÓPTEROS) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Wind className="h-5 w-5 text-emerald-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Gestión de Tecnólogos (Aerogeneradores, Avifauna y Quirópteros)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Añade o administra los tecnólogos que aparecerán ordenados alfabéticamente en las fichas de Instalaciones, Aerogeneradores y plantillas.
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
              onFeedback('Tecnólogos base restaurados conservando los que hayas añadido.');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar tecnólogos base</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* 1. Tecnólogos de Aerogeneradores */}
          <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <Wind className="h-4 w-4 text-emerald-500" />
              <span>Tecnólogos de Aerogeneradores ({windTechList.length})</span>
            </div>

            <form onSubmit={handleAddWindTech} className="flex gap-1.5">
              <input
                type="text"
                disabled={readOnly}
                value={newWindTech}
                onChange={(e) => setNewWindTech(e.target.value)}
                placeholder="Nuevo tecnólogo aero…"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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

            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pt-1">
              {windTechList.map((t) => (
                <span
                  key={`wt-${t}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  <span>{t}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveWindTech(t)}
                      title={`Quitar ${t}`}
                      className="rounded p-0.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* 2. Tecnólogos de Avifauna */}
          <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.04] p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <span className="text-sky-500">
                {renderIconBySpec('bird_avifauna', 'h-4 w-4')}
              </span>
              <span>Tecnólogos de Avifauna ({aviTechList.length})</span>
            </div>

            <form onSubmit={handleAddAviTech} className="flex gap-1.5">
              <input
                type="text"
                disabled={readOnly}
                value={newAviTech}
                onChange={(e) => setNewAviTech(e.target.value)}
                placeholder="Nuevo tecnólogo avifauna…"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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

            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pt-1">
              {aviTechList.map((t) => (
                <span
                  key={`at-${t}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  <span>{t}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveAviTech(t)}
                      title={`Quitar ${t}`}
                      className="rounded p-0.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* 3. Tecnólogos de Quirópteros */}
          <div className="space-y-3 rounded-xl border border-purple-500/30 bg-purple-500/[0.04] p-3.5 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
              <span className="text-purple-500">
                {renderIconBySpec('bat_chiroptera', 'h-4 w-4')}
              </span>
              <span>Tecnólogos de Quirópteros ({chiroTechList.length})</span>
            </div>

            <form onSubmit={handleAddChiroTech} className="flex gap-1.5">
              <input
                type="text"
                disabled={readOnly}
                value={newChiroTech}
                onChange={(e) => setNewChiroTech(e.target.value)}
                placeholder="Nuevo tecnólogo quirópteros…"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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

            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto pt-1">
              {chiroTechList.map((t) => (
                <span
                  key={`ct-${t}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                >
                  <span>{t}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveChiroTech(t)}
                      title={`Quitar ${t}`}
                      className="rounded p-0.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SECCIÓN B: ICONOS CON LOGOS OFICIALES DE TECNÓLOGOS (PARA USAR COMO ICONOS LIBRES EN ESQUEMAS) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Award className="h-5 w-5 text-amber-500" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Iconos de Logos de Tecnólogos (Iconos Libres en Esquemas)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Colección homogénea de {sortedLogoEntries.length} emblemas oficiales de tecnólogos reales de energías renovables (incluye variantes oficiales). Pincha en cualquiera para editar su nombre o subir su imagen, y utilízalos como iconos libres en los 3 modos de esquema.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                setEditingTechLogo({
                  key: `custom_tlogo_${generateId().slice(0, 8)}`,
                  labelInput: '',
                  imageOverride: undefined,
                  isNew: true,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Añadir logo de tecnólogo</span>
            </button>

            <button
              type="button"
              disabled={readOnly}
              onClick={() => {
                void updateVisualPreferences({
                  techLogoCustomLabels: {},
                  techLogoCustomImages: {},
                });
                onFeedback('Logos oficiales de tecnólogos restaurados.');
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar logos</span>
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {sortedLogoEntries.map((item) => (
            <div
              key={`tlogo-${item.key}`}
              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                item.isCustom
                  ? 'border-amber-500/45 bg-amber-500/[0.06]'
                  : 'border-slate-200 bg-slate-50/70 hover:border-amber-500/50 dark:border-slate-800 dark:bg-slate-900/50'
              }`}
            >
              <button
                type="button"
                disabled={readOnly}
                onClick={() =>
                  setEditingTechLogo({
                    key: item.key,
                    labelInput: item.label,
                    imageOverride: item.isCustom
                      ? item.previewSpec
                      : settings?.techLogoCustomImages?.[item.key],
                    isNew: false,
                  })
                }
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <TechnologistLogoIllustration
                  spec={item.previewSpec}
                  className="h-9 w-14 shrink-0"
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
                {!item.isCustom && (
                  <label
                    title="Subir imagen/logo personalizado desde tu PC"
                    className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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
                          await updateVisualPreferences({
                            techLogoCustomImages: {
                              ...(settings?.techLogoCustomImages ?? {}),
                              [item.key]: dataUrl,
                            },
                          });
                          onFeedback(
                            `Imagen actualizada para el logo «${item.label}».`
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
                )}

                {item.isCustom && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => setPendingDeleteCustomLogoKey(item.key)}
                    title="Eliminar este logo añadido manualmente"
                    className="rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Modal para editar Nombre o Imagen de un Logo de Tecnólogo (o añadir uno nuevo) */}
      {editingTechLogo !== null && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingTechLogo.isNew
                  ? 'Añadir Nuevo Logo de Tecnólogo'
                  : 'Editar Logo de Tecnólogo'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTechLogo(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                <TechnologistLogoIllustration
                  spec={
                    editingTechLogo.imageOverride ??
                    (editingTechLogo.isNew
                      ? 'tlogo_siemens_gamesa_teal'
                      : editingTechLogo.key)
                  }
                  className="h-16 w-28"
                />
                <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Cambiar / Subir imagen (PNG / SVG / WebP)…</span>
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
                          prev ? { ...prev, imageOverride: dataUrl } : null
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
                  placeholder="Ej. Siemens Gamesa / Vestas / ABB…"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingTechLogo(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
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
                      customTechLogoIcons: [
                        ...(settings?.customTechLogoIcons ?? []),
                        {
                          key: item.key,
                          label: cleanLabel,
                          imageDataUrl: item.imageOverride,
                        },
                      ],
                    });
                  } else {
                    const isCustom = (
                      settings?.customTechLogoIcons ?? []
                    ).some((c) => c.key === item.key);
                    if (isCustom) {
                      await updateVisualPreferences({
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
                      if (item.imageOverride) {
                        nextImgs[item.key] = item.imageOverride;
                      }
                      await updateVisualPreferences({
                        techLogoCustomLabels: nextLabels,
                        techLogoCustomImages: nextImgs,
                      });
                    }
                  }
                  setEditingTechLogo(null);
                  onFeedback(`Logo de tecnólogo «${cleanLabel}» guardado.`);
                }}
                className="rounded-xl bg-amber-500 px-4 py-2 font-bold text-slate-950 hover:bg-amber-400"
              >
                Guardar cambios
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteCustomLogoKey !== null}
        danger
        title="Eliminar logo de tecnólogo manual"
        description="¿Estás seguro de eliminar este logo de tecnólogo creado manualmente?"
        confirmLabel="Sí, eliminar logo"
        onConfirm={async () => {
          if (!pendingDeleteCustomLogoKey) return;
          const k = pendingDeleteCustomLogoKey;
          setPendingDeleteCustomLogoKey(null);
          await updateVisualPreferences({
            customTechLogoIcons: (settings?.customTechLogoIcons ?? []).filter(
              (c) => c.key !== k
            ),
          });
          onFeedback('Logo de tecnólogo manual eliminado.');
        }}
        onCancel={() => setPendingDeleteCustomLogoKey(null)}
      />
    </>
  );
};
