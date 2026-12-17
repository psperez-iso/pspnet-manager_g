import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Cloud,
  Layers,
  Plus,
  RotateCcw,
  Shapes,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Device,
  Diagram,
  DiagramCabinetViewMode,
} from '../../domain/models/entities';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { diagramRepository } from '../../storage/repositories/diagramRepository';
import {
  buildSortedRealisticCatalogEntries,
  RealisticDeviceIllustration,
  resolveRealisticIconSpec,
} from '../../components/ui/RealisticNetworkIcons';
import {
  buildSortedTechLogoEntries,
  resolveTechLogoPreviewSpec,
  TechnologistLogoIllustration,
} from '../../components/ui/TechnologistLogoIcons';
import { readAndResizeIconImageFile } from '../../components/ui/DeviceIconBadge';

export interface ParkClusterRealisticItem {
  clusterKey: string;
  title: string;
  memberCount: number;
  overrideSpec?: string;
}

interface DiagramRealisticIconsModalProps {
  open: boolean;
  activeViewMode: DiagramCabinetViewMode;
  diagram: Diagram;
  devices: Device[];
  parkClusters: ParkClusterRealisticItem[];
  suppressedClusterMemberIds: Set<string>;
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
  parkClusters,
  suppressedClusterMemberIds,
  settings,
  onDiagramUpdated,
  onFeedback,
  onClose,
}) => {
  const isSimpleMode = activeViewMode === 'simple';
  const [activeTab, setActiveTab] = useState<'devices' | 'free'>(
    isSimpleMode ? 'devices' : 'free'
  );

  const [pickingTarget, setPickingTarget] = useState<
    | { kind: 'device'; id: string; name: string }
    | { kind: 'cluster'; key: string; name: string }
    | null
  >(null);

  // Sin selección inicial -> recuadro de etiqueta vacío hasta elegir un icono (o escribir libremente)
  const [freeIconSpec, setFreeIconSpec] = useState<string>('');
  const [freeLabel, setFreeLabel] = useState<string>('');
  const [freeShowLabel, setFreeShowLabel] = useState(true);
  const [freeModes, setFreeModes] = useState<
    Record<DiagramCabinetViewMode, boolean>
  >({
    with_cabinets: activeViewMode === 'with_cabinets',
    without_cabinets: activeViewMode === 'without_cabinets',
    simple: activeViewMode === 'simple',
  });

  // Borradores para editar el nombre de los iconos libres ya insertados en la instalación
  const [insertedLabelDrafts, setInsertedLabelDrafts] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    if (!open) return;
    setActiveTab(activeViewMode === 'simple' ? 'devices' : 'free');
    setPickingTarget(null);
    setFreeIconSpec('');
    setFreeLabel('');
    setFreeShowLabel(true);
    setFreeModes({
      with_cabinets: activeViewMode === 'with_cabinets',
      without_cabinets: activeViewMode === 'without_cabinets',
      simple: activeViewMode === 'simple',
    });
    const drafts: Record<string, string> = {};
    for (const fn of diagram.freeRealisticNodes ?? []) {
      drafts[fn.id] = fn.label;
    }
    setInsertedLabelDrafts(drafts);
  }, [open, activeViewMode]);

  useEffect(() => {
    if (!open) return;
    setInsertedLabelDrafts((prev) => {
      const next = { ...prev };
      for (const fn of diagram.freeRealisticNodes ?? []) {
        if (next[fn.id] === undefined) {
          next[fn.id] = fn.label;
        }
      }
      return next;
    });
  }, [diagram.freeRealisticNodes, open]);

  if (!open) return null;

  const effectiveTab = isSimpleMode ? activeTab : 'free';

  const clusterKeysSet = new Set(parkClusters.map((c) => c.clusterKey));
  const individualDevices = devices
    .filter(
      (d) =>
        !d.isHidden &&
        d.role !== 'device_cluster' &&
        !d.clusterParentId &&
        !suppressedClusterMemberIds.has(d.id) &&
        !clusterKeysSet.has(d.id)
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  const sortedClusters = [...parkClusters].sort((a, b) =>
    a.title.localeCompare(b.title, 'es', { numeric: true })
  );

  const freeNodes = diagram.freeRealisticNodes ?? [];

  const sortedSystemRealisticEntries = buildSortedRealisticCatalogEntries(
    settings?.realisticCatalogCustomLabels,
    settings?.realisticCatalogCustomImages,
    settings?.customRealisticIcons,
    settings?.removedDefaultRealisticIconKeys
  );

  const sortedTechLogoEntries = buildSortedTechLogoEntries(
    settings?.techLogoCustomLabels,
    settings?.techLogoCustomImages,
    settings?.customTechLogoIcons,
    settings?.techLogoDisplayStyle ?? '3d_logo',
    settings?.techLogoPerKeyStyle,
    settings?.removedDefaultTechLogoKeys
  );

  const resolveAnyFreeNodePreview = (rawSpec: string) => {
    if (rawSpec.startsWith('data:image/')) return rawSpec;
    if (rawSpec.startsWith('tlogo_') || rawSpec.startsWith('custom_tlogo_')) {
      return resolveTechLogoPreviewSpec(
        rawSpec,
        settings?.techLogoCustomImages,
        settings?.customTechLogoIcons,
        settings?.techLogoDisplayStyle ?? '3d_logo',
        settings?.techLogoPerKeyStyle
      );
    }
    if (settings?.realisticCatalogCustomImages?.[rawSpec]) {
      return settings.realisticCatalogCustomImages[rawSpec];
    }
    const c = settings?.customRealisticIcons?.find((x) => x.key === rawSpec);
    if (c) return c.imageDataUrl;
    return rawSpec;
  };

  const handleToggleSelectFreeIcon = (iconKey: string, iconName: string) => {
    if (freeIconSpec === iconKey) {
      setFreeIconSpec('');
      setFreeLabel('');
    } else {
      setFreeIconSpec(iconKey);
      setFreeLabel(iconName);
    }
  };

  const handleAssignToCurrentTarget = async (spec?: string) => {
    if (!pickingTarget) return;
    const target = pickingTarget;
    setPickingTarget(null);

    if (target.kind === 'cluster') {
      const upd = await diagramRepository.updateClusterRealisticIcon(
        diagram.id,
        target.key,
        spec || undefined
      );
      onDiagramUpdated(upd);
      onFeedback(
        spec
          ? `Icono 3D actualizado para el conjunto «${target.name}» exclusivamente en este parque.`
          : 'Restaurado'
      );
      return;
    }

    await deviceRepository.update(target.id, {
      realisticIconOverride: spec || '',
    });
    onFeedback(
      spec
        ? `Icono realista actualizado para «${target.name}» en esta instalación.`
        : 'Restaurado'
    );
  };

  const handleResetClusterDirect = async (c: ParkClusterRealisticItem) => {
    const upd = await diagramRepository.updateClusterRealisticIcon(
      diagram.id,
      c.clusterKey,
      undefined
    );
    onDiagramUpdated(upd);
    if (pickingTarget?.kind === 'cluster' && pickingTarget.key === c.clusterKey) {
      setPickingTarget(null);
    }
    onFeedback('Restaurado');
  };

  const handleResetDeviceDirect = async (dev: Device) => {
    await deviceRepository.update(dev.id, { realisticIconOverride: '' });
    if (pickingTarget?.kind === 'device' && pickingTarget.id === dev.id) {
      setPickingTarget(null);
    }
    onFeedback('Restaurado');
  };

  const handleInsertFreeRealisticNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!freeIconSpec) return;

    const anyMode =
      freeModes.with_cabinets || freeModes.without_cabinets || freeModes.simple;
    const modesToSave = anyMode
      ? freeModes
      : { ...freeModes, [activeViewMode]: true };

    const finalLabel = freeLabel.trim();
    const upd = await diagramRepository.addFreeRealisticNode(diagram.id, {
      label: finalLabel || 'Elemento libre',
      showLabel: freeShowLabel && Boolean(finalLabel),
      iconSpec: freeIconSpec,
      visibleInModes: modesToSave,
    });
    onDiagramUpdated(upd);
    setFreeIconSpec('');
    setFreeLabel('');
    onFeedback(
      `Icono libre «${finalLabel || 'Elemento libre'}» añadido al esquema.`
    );
  };

  const handleSaveInsertedFreeNodeName = async (freeNodeId: string) => {
    const draft = (insertedLabelDrafts[freeNodeId] ?? '').trim();
    if (!draft) return;
    const upd = await diagramRepository.updateFreeRealisticNode(
      diagram.id,
      freeNodeId,
      { label: draft }
    );
    onDiagramUpdated(upd);
    onFeedback(`Nombre del icono libre actualizado a «${draft}».`);
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <Shapes className="h-5 w-5 text-sky-500" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isSimpleMode
                  ? 'Iconos Realistas de esta Instalación (Conjuntos y Equipos) e Iconos Libres'
                  : 'Insertar y Gestionar Iconos Realistas Libres y Logos de Tecnólogos'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isSimpleMode
                  ? 'Personaliza por separado los iconos 3D de conjuntos o equipos de este parque, o inserta iconos libres y logos oficiales de tecnólogos.'
                  : 'Los iconos realistas libres y los logos de tecnólogos sin dispositivo asignado pueden incluirse y unirse manualmente en los 3 tipos de esquema.'}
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

        {isSimpleMode && (
          <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3 text-xs dark:border-[#223042]">
            <button
              type="button"
              onClick={() => setActiveTab('devices')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                effectiveTab === 'devices'
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-300 text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300'
              }`}
            >
              <Shapes className="h-3.5 w-3.5" />
              <span>
                Iconos de dispositivos y conjuntos de esta planta (
                {sortedClusters.length + individualDevices.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('free')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                effectiveTab === 'free'
                  ? 'bg-sky-600 text-white'
                  : 'border border-slate-300 text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>
                Iconos libres y Logos de Tecnólogos ({freeNodes.length})
              </span>
            </button>
          </div>
        )}

        {effectiveTab === 'devices' && isSimpleMode && (
          <div className="mt-4 space-y-5 text-xs">
            {sortedClusters.length > 0 && (
              <div className="space-y-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/[0.05] dark:bg-[#182230] p-4">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-amber-500" />
                  <span className="font-bold text-slate-900 dark:text-white">
                    Conjuntos agrupados de esta planta ({sortedClusters.length}) — cada conjunto se personaliza por separado y sólo afecta a este parque:
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {sortedClusters.map((cl) => {
                    const effClusterSpec = resolveRealisticIconSpec(
                      'device_cluster',
                      settings?.realisticRoleIcons,
                      settings?.realisticCatalogCustomImages,
                      settings?.customRealisticIcons,
                      cl.overrideSpec
                    );
                    const isCustomOnCluster = Boolean(cl.overrideSpec);
                    const isPickingThis =
                      pickingTarget?.kind === 'cluster' &&
                      pickingTarget.key === cl.clusterKey;

                    return (
                      <div
                        key={`cl-${cl.clusterKey}`}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                          isPickingThis
                            ? 'border-sky-500 bg-sky-500/10 ring-2 ring-sky-500/30'
                            : 'border-amber-500/35 bg-white dark:bg-[#182230]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <RealisticDeviceIllustration
                            spec={effClusterSpec}
                            className="h-10 w-14 shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="block truncate font-bold text-slate-900 dark:text-white">
                              {cl.title}{' '}
                              <span className="rounded bg-amber-500/20 px-1 py-0.2 text-[10px] font-extrabold text-amber-800 dark:text-amber-300">
                                ×{cl.memberCount}
                              </span>
                            </span>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isCustomOnCluster
                                ? 'Icono propio en este conjunto'
                                : 'Icono 3D de conjunto por defecto'}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isCustomOnCluster && (
                            <button
                              type="button"
                              onClick={() => void handleResetClusterDirect(cl)}
                              title="Volver al icono de conjunto por defecto"
                              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPickingTarget(
                                isPickingThis
                                  ? null
                                  : {
                                      kind: 'cluster',
                                      key: cl.clusterKey,
                                      name: cl.title,
                                    }
                              )
                            }
                            className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-500"
                          >
                            {isPickingThis ? 'Cancelar' : 'Cambiar'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <span className="block font-bold text-slate-800 dark:text-slate-200">
                Dispositivos individuales de esta planta ({individualDevices.length}):
              </span>

              {individualDevices.length === 0 && sortedClusters.length === 0 ? (
                <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                  Esta instalación aún no tiene dispositivos registrados.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {individualDevices.map((dev) => {
                    const effSpec = resolveRealisticIconSpec(
                      dev.role,
                      settings?.realisticRoleIcons,
                      settings?.realisticCatalogCustomImages,
                      settings?.customRealisticIcons,
                      dev.realisticIconOverride
                    );
                    const isCustomOnDev = Boolean(dev.realisticIconOverride);
                    const isPicking =
                      pickingTarget?.kind === 'device' &&
                      pickingTarget.id === dev.id;

                    return (
                      <div
                        key={dev.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                          isPicking
                            ? 'border-sky-500 bg-sky-500/10 ring-2 ring-sky-500/30'
                            : 'border-slate-200 bg-slate-50/70 dark:border-[#223042] dark:bg-[#182230]'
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
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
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
                              onClick={() => void handleResetDeviceDirect(dev)}
                              title="Volver al icono realista por defecto"
                              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setPickingTarget(
                                isPicking
                                  ? null
                                  : {
                                      kind: 'device',
                                      id: dev.id,
                                      name: dev.name,
                                    }
                              )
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
            </div>

            {pickingTarget && (
              <div className="rounded-2xl border border-sky-500/40 bg-sky-500/[0.05] dark:bg-[#182230] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sky-900 dark:text-sky-200">
                    Selecciona el nuevo icono realista 3D para{' '}
                    {pickingTarget.kind === 'cluster'
                      ? `el conjunto «${pickingTarget.name}»`
                      : `«${pickingTarget.name}»`}
                    :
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
                        if (!file) return;
                        try {
                          const url = await readAndResizeIconImageFile(file, 160);
                          await handleAssignToCurrentTarget(url);
                        } finally {
                          e.target.value = '';
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="mt-3 grid max-h-60 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
                  {sortedSystemRealisticEntries.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => void handleAssignToCurrentTarget(item.key)}
                      className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 text-center text-[10.5px] hover:border-sky-500 dark:border-[#223042] dark:bg-[#182230]"
                    >
                      <RealisticDeviceIllustration
                        spec={item.previewSpec}
                        className="h-9 w-12"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* PESTAÑA B: INSERTAR / GESTIONAR ICONOS REALISTAS LIBRES Y LOGOS DE TECNÓLOGOS (SEPARADOS EN SECCIÓN PROPIA) */}
        {effectiveTab === 'free' && (
          <div className="mt-4 space-y-5 text-xs">
            <form
              onSubmit={handleInsertFreeRealisticNode}
              className="space-y-4 rounded-2xl border border-sky-500/35 bg-sky-500/[0.04] dark:bg-[#182230] p-4"
            >
              <span className="block font-bold text-slate-900 dark:text-white">
                Añadir nuevo icono realista libre o logo de tecnólogo al esquema (sin dispositivo asignado):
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
                    placeholder={
                      freeIconSpec
                        ? 'Escribe el nombre que quieras…'
                        : 'Selecciona abajo un icono para autocompletar (o escribe aquí)…'
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold dark:border-[#2a3a4e] dark:bg-[#182230]"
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

              {/* GALERÍA 1: ICONOS REALISTAS DE INFRAESTRUCTURA, EQUIPOS Y PLANTA */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
                  <Shapes className="h-3.5 w-3.5 text-sky-500" />
                  <span>
                    1. Iconos Realistas del Sistema ({sortedSystemRealisticEntries.length}):
                  </span>
                </div>
                <div className="grid max-h-44 grid-cols-3 gap-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 sm:grid-cols-5 dark:border-[#223042] dark:bg-[#182230]">
                  {sortedSystemRealisticEntries.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        handleToggleSelectFreeIcon(item.key, item.label)
                      }
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[10px] transition ${
                        freeIconSpec === item.key
                          ? 'border-sky-500 bg-sky-500/15 ring-2 ring-sky-500/30'
                          : 'border-slate-200 hover:border-sky-400 dark:border-[#223042]'
                      }`}
                    >
                      <RealisticDeviceIllustration
                        spec={item.previewSpec}
                        className="h-9 w-12"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* GALERÍA 2 (SECCIÓN PROPIA SEPARADA): ICONOS CON LOGOS OFICIALES DE TECNÓLOGOS */}
              <div className="space-y-1.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.04] dark:bg-[#182230] p-3">
                <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                  <Award className="h-3.5 w-3.5 text-amber-500" />
                  <span>
                    2. Logos Oficiales de Tecnólogos ({sortedTechLogoEntries.length}) — sección independiente:
                  </span>
                </div>
                <div className="grid max-h-44 grid-cols-2 gap-2 overflow-y-auto rounded-xl border border-amber-500/25 bg-white p-2 sm:grid-cols-4 dark:bg-[#182230]">
                  {sortedTechLogoEntries.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        handleToggleSelectFreeIcon(item.key, item.label)
                      }
                      className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-center text-[10px] transition ${
                        freeIconSpec === item.key
                          ? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/35'
                          : 'border-slate-200 hover:border-amber-400 dark:border-[#223042]'
                      }`}
                    >
                      <TechnologistLogoIllustration
                        spec={item.previewSpec}
                        className="h-9 w-14"
                      />
                      <span className="line-clamp-1 font-semibold text-slate-800 dark:text-slate-200">
                        {item.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {freeIconSpec
                    ? 'Icono seleccionado listo para insertar (puedes ajustar arriba su etiqueta antes de añadirlo).'
                    : 'Selecciona un icono realista o un logo de tecnólogo para habilitar la inserción.'}
                </span>
                <button
                  type="submit"
                  disabled={!freeIconSpec}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Insertar icono libre en esquema</span>
                </button>
              </div>
            </form>

            {/* ICONOS LIBRES YA INSERTADOS CON EDICIÓN DIRECTA DE NOMBRE */}
            {freeNodes.length > 0 && (
              <div className="space-y-2">
                <span className="block font-bold text-slate-800 dark:text-slate-200">
                  Iconos libres ya insertados en esta instalación ({freeNodes.length}) — puedes modificar su nombre aquí mismo:
                </span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {freeNodes.map((fn) => {
                    const draftVal = insertedLabelDrafts[fn.id] ?? fn.label;
                    const nameChanged =
                      draftVal.trim().length > 0 && draftVal.trim() !== fn.label;

                    return (
                      <div
                        key={fn.id}
                        className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#223042] dark:bg-[#182230]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <RealisticDeviceIllustration
                              spec={resolveAnyFreeNodePreview(fn.iconSpec)}
                              className="h-9 w-14 shrink-0"
                            />
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              <input
                                type="text"
                                value={draftVal}
                                onChange={(e) =>
                                  setInsertedLabelDrafts((prev) => ({
                                    ...prev,
                                    [fn.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSaveInsertedFreeNodeName(fn.id);
                                  }
                                }}
                                aria-label="Nombre del icono libre"
                                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                              />
                              {nameChanged && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSaveInsertedFreeNodeName(fn.id)
                                  }
                                  title="Guardar nuevo nombre"
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-2 py-1 text-[10.5px] font-bold text-slate-950 hover:bg-emerald-400"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>Guardar</span>
                                </button>
                              )}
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

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[10px]">
                          <label className="inline-flex cursor-pointer items-center gap-1 font-semibold text-slate-600 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={fn.showLabel}
                              onChange={async (e) => {
                                const upd =
                                  await diagramRepository.updateFreeRealisticNode(
                                    diagram.id,
                                    fn.id,
                                    { showLabel: e.target.checked }
                                  );
                                onDiagramUpdated(upd);
                              }}
                              className="h-3 w-3 rounded text-sky-600"
                            />
                            <span>Mostrar texto</span>
                          </label>

                          <div className="flex flex-wrap gap-1">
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
                                      : 'bg-slate-200/70 text-slate-500 dark:bg-[#212e40]'
                                  }`}
                                >
                                  {ml}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
