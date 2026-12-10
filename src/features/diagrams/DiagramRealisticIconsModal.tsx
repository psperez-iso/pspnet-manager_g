import React, { useState } from 'react';
import { Cloud, Plus, RotateCcw, Shapes, Trash2, X } from 'lucide-react';
import {
  REALISTIC_ICON_KEYS,
  type RealisticIconKey,
} from '../../domain/models/catalogs';
import type {
  AppSettings,
  Device,
  Diagram,
  DiagramCabinetViewMode,
} from '../../domain/models/entities';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { diagramRepository } from '../../storage/repositories/diagramRepository';
import {
  getRealisticCatalogDisplayLabel,
  RealisticDeviceIllustration,
  resolveRealisticIconSpec,
} from '../../components/ui/RealisticNetworkIcons';
import { readAndResizeIconImageFile } from '../../components/ui/DeviceIconBadge';

interface DiagramRealisticIconsModalProps {
  open: boolean;
  activeViewMode: DiagramCabinetViewMode;
  diagram: Diagram;
  devices: Device[];
  settings: AppSettings | null | undefined;
  onDiagramUpdated: (updated: Diagram) => void;
  onFeedback: (msg: string) => void;
  onClose: () => void;
}

export const DiagramRealisticIconsModal: React.FC<
  DiagramRealisticIconsModalProps
> = ({
  open,
  activeViewMode,
  diagram,
  devices,
  settings,
  onDiagramUpdated,
  onFeedback,
  onClose,
}) => {
  const isSimpleMode = activeViewMode === 'simple';
  const [activeTab, setActiveTab] = useState<'devices' | 'free'>(
    isSimpleMode ? 'devices' : 'free'
  );

  const [pickingForDeviceId, setPickingForDeviceId] = useState<string | null>(
    null
  );

  const [freeLabel, setFreeLabel] = useState('WAN / Operador');
  const [freeShowLabel, setFreeShowLabel] = useState(true);
  const [freeIconSpec, setFreeIconSpec] = useState<string>('real_cloud_wan');
  const [freeModes, setFreeModes] = useState<
    Record<DiagramCabinetViewMode, boolean>
  >({
    with_cabinets: activeViewMode === 'with_cabinets',
    without_cabinets: activeViewMode === 'without_cabinets',
    simple: activeViewMode === 'simple',
  });

  if (!open) return null;

  const effectiveTab = isSimpleMode ? activeTab : 'free';
  const visibleDevices = devices.filter(
    (d) => !d.isHidden && d.role !== 'device_cluster'
  );
  const freeNodes = diagram.freeRealisticNodes ?? [];

  const resolveCatalogPreview = (rawSpec: string) => {
    if (rawSpec.startsWith('data:image/')) return rawSpec;
    if (settings?.realisticCatalogCustomImages?.[rawSpec]) {
      return settings.realisticCatalogCustomImages[rawSpec];
    }
    const c = settings?.customRealisticIcons?.find((x) => x.key === rawSpec);
    if (c) return c.imageDataUrl;
    return rawSpec;
  };

  const handleAssignDeviceIcon = async (devId: string, spec?: string) => {
    await deviceRepository.update(devId, {
      realisticIconOverride: spec || '',
    });
    setPickingForDeviceId(null);
    onFeedback(
      spec
        ? 'Icono realista actualizado para ese dispositivo en esta instalación.'
        : 'Dispositivo restaurado al icono realista por defecto.'
    );
  };

  const handleInsertFreeRealisticNode = async (e: React.FormEvent) => {
    e.preventDefault();
    const anyMode =
      freeModes.with_cabinets || freeModes.without_cabinets || freeModes.simple;
    const modesToSave = anyMode
      ? freeModes
      : { ...freeModes, [activeViewMode]: true };

    const upd = await diagramRepository.addFreeRealisticNode(diagram.id, {
      label: freeLabel.trim() || 'WAN / Operador',
      showLabel: freeShowLabel,
      iconSpec: freeIconSpec,
      visibleInModes: modesToSave,
    });
    onDiagramUpdated(upd);
    onFeedback(
      `Icono libre «${freeLabel.trim() || 'WAN / Operador'}» añadido al esquema. Puedes arrastrar una línea desde sus puntos hacia el Router o cualquier equipo.`
    );
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Shapes className="h-5 w-5 text-sky-500" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isSimpleMode
                  ? 'Iconos Realistas de esta Instalación e Iconos Libres (Nube WAN / Externos)'
                  : 'Insertar y Gestionar Iconos Realistas Libres (sin dispositivo asignado)'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isSimpleMode
                  ? 'Cambia los iconos 3D sólo para los equipos de este parque (sin alterar otras plantas ni Administración) o inserta iconos libres como Nube WAN.'
                  : 'Los iconos realistas sin dispositivo asignado (ej. Nube WAN / Operador) pueden incluirse y unirse manualmente en los 3 tipos de esquema.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isSimpleMode && (
          <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                effectiveTab === 'devices'
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Shapes className="h-3.5 w-3.5" />
              <span>Iconos de dispositivos de esta planta ({visibleDevices.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('free')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                effectiveTab === 'free'
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>Iconos libres sin dispositivo (WAN / Nube) ({freeNodes.length})</span>
            </button>
          </div>
        )}

        {effectiveTab === 'devices' && isSimpleMode && (
          <div className="mt-4 space-y-4 text-xs">
            {visibleDevices.length === 0 ? (
              <p className="py-6 text-center text-slate-500">
                Esta instalación aún no tiene dispositivos registrados.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {visibleDevices.map((dev) => {
                  const effSpec = resolveRealisticIconSpec(
                    dev.role,
                    settings?.realisticRoleIcons,
                    settings?.realisticCatalogCustomImages,
                    settings?.customRealisticIcons,
                    dev.realisticIconOverride
                  );
                  const isCustomOnDev = Boolean(dev.realisticIconOverride);
                  const isPicking = pickingForDeviceId === dev.id;

                  return (
                    <div
                      key={dev.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                        isPicking
                          ? 'border-sky-500 bg-sky-500/10 ring-2 ring-sky-500/30'
                          : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <RealisticDeviceIllustration
                          spec={effSpec}
                          className="h-10 w-14 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block truncate font-bold text-slate-900 dark:text-white">
                            {dev.name}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {isCustomOnDev
                              ? 'Icono personalizado en este equipo'
                              : 'Icono 3D por defecto'}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {isCustomOnDev && (
                          <button
                            type="button"
                            onClick={() => void handleAssignDeviceIcon(dev.id, '')}
                            title="Volver al icono realista por defecto"
                            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPickingForDeviceId(isPicking ? null : dev.id)
                          }
                          className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-500"
                        >
                          {isPicking ? 'Cancelar' : 'Cambiar'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {pickingForDeviceId && (
              <div className="rounded-2xl border border-sky-500/40 bg-sky-500/[0.05] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sky-900 dark:text-sky-200">
                    Selecciona el nuevo icono realista para «
                    {visibleDevices.find((d) => d.id === pickingForDeviceId)?.name}
                    »:
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-500">
                    <Plus className="h-3 w-3" />
                    <span>Subir imagen propia…</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file || !pickingForDeviceId) return;
                        try {
                          const url = await readAndResizeIconImageFile(file, 160);
                          await handleAssignDeviceIcon(pickingForDeviceId, url);
                        } finally {
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="mt-3 grid max-h-60 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
                  {REALISTIC_ICON_KEYS.map((rKey: RealisticIconKey) => (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() =>
                        void handleAssignDeviceIcon(pickingForDeviceId, rKey)
                      }
                      className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 text-center text-[10.5px] hover:border-sky-500 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <RealisticDeviceIllustration
                        spec={resolveCatalogPreview(rKey)}
                        className="h-9 w-12"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {getRealisticCatalogDisplayLabel(
                          rKey,
                          settings?.realisticCatalogCustomLabels,
                          settings?.customRealisticIcons
                        )}
                      </span>
                    </button>
                  ))}
                  {(settings?.customRealisticIcons ?? []).map((cIcon) => (
                    <button
                      key={cIcon.key}
                      type="button"
                      onClick={() =>
                        void handleAssignDeviceIcon(
                          pickingForDeviceId,
                          cIcon.key
                        )
                      }
                      className="flex flex-col items-center gap-1 rounded-xl border border-sky-500/40 bg-white p-2 text-center text-[10.5px] hover:border-sky-500 dark:bg-slate-900"
                    >
                      <RealisticDeviceIllustration
                        spec={cIcon.imageDataUrl}
                        className="h-9 w-12"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {cIcon.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {effectiveTab === 'free' && (
          <div className="mt-4 space-y-5 text-xs">
            <form
              onSubmit={handleInsertFreeRealisticNode}
              className="space-y-3.5 rounded-2xl border border-sky-500/35 bg-sky-500/[0.04] p-4"
            >
              <span className="block font-bold text-slate-900 dark:text-white">
                Añadir nuevo icono realista sin dispositivo asignado (ej. Nube WAN / Operador / Antena):
              </span>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Texto / Etiqueta del elemento
                  </label>
                  <input
                    type="text"
                    value={freeLabel}
                    onChange={(e) => setFreeLabel(e.target.value)}
                    placeholder="Ej. WAN / Operador / Internet / REE…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={freeShowLabel}
                      onChange={(e) => setFreeShowLabel(e.target.checked)}
                      className="h-3.5 w-3.5 rounded text-sky-600"
                    />
                    <span>Mostrar etiqueta debajo del icono</span>
                  </label>
                </div>

                <div>
                  <span className="block font-semibold text-slate-700 dark:text-slate-300">
                    Mostrar este icono libre en los modos de esquema:
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {(
                      [
                        ['with_cabinets', 'Con armarios'],
                        ['without_cabinets', 'Sin armarios'],
                        ['simple', 'Simple'],
                      ] as Array<[DiagramCabinetViewMode, string]>
                    ).map(([mKey, mLbl]) => (
                      <label
                        key={mKey}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold dark:border-slate-700 dark:bg-slate-900"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(freeModes[mKey])}
                          onChange={(e) =>
                            setFreeModes((prev) => ({
                              ...prev,
                              [mKey]: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded text-sky-600"
                        />
                        <span>{mLbl}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <span className="block font-semibold text-slate-700 dark:text-slate-300">
                  Elige el icono realista a insertar:
                </span>
                <div className="mt-2 grid max-h-48 grid-cols-3 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-950">
                  {REALISTIC_ICON_KEYS.map((rKey: RealisticIconKey) => (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => setFreeIconSpec(rKey)}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[10px] transition ${
                        freeIconSpec === rKey
                          ? 'border-sky-500 bg-sky-500/15 ring-2 ring-sky-500/30'
                          : 'border-slate-200 hover:border-sky-400 dark:border-slate-800'
                      }`}
                    >
                      <RealisticDeviceIllustration
                        spec={resolveCatalogPreview(rKey)}
                        className="h-9 w-12"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {getRealisticCatalogDisplayLabel(
                          rKey,
                          settings?.realisticCatalogCustomLabels,
                          settings?.customRealisticIcons
                        )}
                      </span>
                    </button>
                  ))}
                  {(settings?.customRealisticIcons ?? []).map((cIcon) => (
                    <button
                      key={cIcon.key}
                      type="button"
                      onClick={() => setFreeIconSpec(cIcon.key)}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[10px] transition ${
                        freeIconSpec === cIcon.key
                          ? 'border-sky-500 bg-sky-500/15 ring-2 ring-sky-500/30'
                          : 'border-sky-500/35 hover:border-sky-400'
                      }`}
                    >
                      <RealisticDeviceIllustration
                        spec={cIcon.imageDataUrl}
                        className="h-9 w-12"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {cIcon.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Insertar icono realista libre en esquema</span>
                </button>
              </div>
            </form>

            {freeNodes.length > 0 && (
              <div className="space-y-2">
                <span className="block font-bold text-slate-800 dark:text-slate-200">
                  Iconos libres ya insertados en esta instalación ({freeNodes.length}):
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {freeNodes.map((fn) => (
                    <div
                      key={fn.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <RealisticDeviceIllustration
                          spec={resolveCatalogPreview(fn.iconSpec)}
                          className="h-9 w-12 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block truncate font-bold text-slate-900 dark:text-white">
                            {fn.label}
                          </span>
                          <div className="mt-0.5 flex flex-wrap gap-1 text-[10px]">
                            {(
                              [
                                ['with_cabinets', 'Con arm.'],
                                ['without_cabinets', 'Sin arm.'],
                                ['simple', 'Simple'],
                              ] as Array<[DiagramCabinetViewMode, string]>
                            ).map(([mk, ml]) => {
                              const on = Boolean(fn.visibleInModes?.[mk]);
                              return (
                                <button
                                  key={mk}
                                  type="button"
                                  onClick={async () => {
                                    const upd =
                                      await diagramRepository.updateFreeRealisticNode(
                                        diagram.id,
                                        fn.id,
                                        {
                                          visibleInModes: {
                                            ...fn.visibleInModes,
                                            [mk]: !on,
                                          },
                                        }
                                      );
                                    onDiagramUpdated(upd);
                                  }}
                                  className={`rounded px-1.5 py-0.2 font-semibold ${
                                    on
                                      ? 'bg-sky-500/20 text-sky-800 dark:text-sky-200'
                                      : 'bg-slate-200/70 text-slate-500 dark:bg-slate-800'
                                  }`}
                                >
                                  {ml}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          const upd =
                            await diagramRepository.removeFreeRealisticNode(
                              diagram.id,
                              fn.id
                            );
                          onDiagramUpdated(upd);
                          onFeedback('Icono libre eliminado del esquema.');
                        }}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
                        title="Eliminar icono libre"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
