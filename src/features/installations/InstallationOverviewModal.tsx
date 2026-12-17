import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Cable,
  FolderTree,
  GripVertical,
  Network as NetworkIcon,
  Pencil,
  RotateCcw,
  Server,
  Settings2,
  X,
} from 'lucide-react';
import {
  GROUP_TYPE_LABELS,
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORY_LABELS,
} from '../../domain/models/catalogs';
import type {
  Device,
  Group,
  Installation,
  IpAddress,
  WindTurbine,
} from '../../domain/models/entities';
import { db } from '../../storage/db';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import {
  buildTurbineMatchKeySet,
  normalizeTurbineUniqueKey,
} from '../../storage/repositories/windFarmSyncHelper';
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
  InstallationTypeBadge,
  renderIconBySpec,
} from '../../components/ui/DeviceIconBadge';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { DeviceFormModal } from '../inventory/DeviceFormModal';
import { DeviceAddressingModal } from '../inventory/DeviceAddressingModal';
import { useAppContext } from '../../app/AppContext';

interface InstallationOverviewModalProps {
  open: boolean;
  installation: Installation | null;
  allInstallations: Installation[];
  readOnly: boolean;
  onEditInstallation: (inst: Installation) => void;
  onClose: () => void;
}

export const InstallationOverviewModal: React.FC<
  InstallationOverviewModalProps
> = ({
  open,
  installation,
  allInstallations,
  readOnly,
  onEditInstallation,
  onClose,
}) => {
  const { settings, updateVisualPreferences } = useAppContext();
  const [activeTab, setActiveTab] = useState<
    'devices' | 'groups' | 'ips' | 'turbines'
  >('devices');

  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);

  // Drag & Drop de dispositivos entre armarios
  const [draggedDeviceId, setDraggedDeviceId] = useState<string | null>(null);
  const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(
    null
  );
  const [moveFeedback, setMoveFeedback] = useState<string | null>(null);
  const [showIpColumnConfig, setShowIpColumnConfig] = useState(false);
  const [ipSortCol, setIpSortCol] = useState<string>('address');
  const [ipSortDir, setIpSortDir] = useState<'asc' | 'desc'>('asc');

  const instId = installation?.id ?? '';

  const devices = useLiveQuery(
    async (): Promise<Device[]> =>
      instId
        ? db.devices.where('installationId').equals(instId).toArray()
        : [],
    [instId],
    [] as Device[]
  );

  const groups = useLiveQuery(
    async (): Promise<Group[]> =>
      instId
        ? db.groups.where('installationId').equals(instId).toArray()
        : [],
    [instId],
    [] as Group[]
  );

  const ips = useLiveQuery(
    async (): Promise<IpAddress[]> =>
      instId
        ? db.ipAddresses.where('installationId').equals(instId).toArray()
        : [],
    [instId],
    [] as IpAddress[]
  );

  const turbines = useLiveQuery(
    async (): Promise<WindTurbine[]> =>
      instId
        ? db.windTurbines.where('installationId').equals(instId).toArray()
        : [],
    [instId],
    [] as WindTurbine[]
  );

  if (!open || !installation) return null;

  const devMap = new Map(devices.map((d) => [d.id, d]));
  const grpMap = new Map(groups.map((g) => [g.id, g.name]));
  const ipsByDev = new Map<string, string[]>();
  for (const ip of ips) {
    const l = ipsByDev.get(ip.deviceId) ?? [];
    l.push(`${ip.address}/${ip.prefixLength}`);
    ipsByDev.set(ip.deviceId, l);
  }

  const evacuationName = installation.evacuationSubstationId
    ? allInstallations.find((i) => i.id === installation.evacuationSubstationId)
        ?.name ?? installation.evacuationSubstationName
    : installation.evacuationSubstationName;

  const handleDropDeviceIntoGroup = async (
    targetGroupId: string | undefined
  ) => {
    if (!draggedDeviceId || readOnly) return;
    const dev = devMap.get(draggedDeviceId);
    setDraggedDeviceId(null);
    setDropTargetGroupId(null);
    if (!dev || dev.groupId === targetGroupId) return;

    await deviceRepository.update(dev.id, { groupId: targetGroupId });
    const targetName = targetGroupId
      ? grpMap.get(targetGroupId) ?? 'Armario'
      : 'Sin armario asignado';
    setMoveFeedback(`«${dev.name}» movido a «${targetName}».`);
  };

  const unassignedDevices = devices.filter((d) => !d.groupId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        {/* Cabecera resumen de la instalación */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div className="flex items-start gap-3">
            <InstallationTypeBadge
              type={installation.type}
              typeColors={settings?.installationTypeColors}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {installation.name}
                </h2>
                {installation.code && (
                  <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold dark:bg-[#212e40]">
                    {installation.code}
                  </span>
                )}
                {installation.isHeaderSubstation && (
                  <span className="rounded bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                    SET de Cabecera
                  </span>
                )}
                <StatusBadge status={installation.status} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {INSTALLATION_TYPE_LABELS[installation.type]}
                {installation.location ? ` · ${installation.location}` : ''}
                {installation.nominalPowerMw !== undefined
                  ? ` · P. Nominal: ${installation.nominalPowerMw} MW`
                  : ''}
                {installation.releasedPowerMw !== undefined
                  ? ` · P. Liberada: ${installation.releasedPowerMw} MW`
                  : ''}
                {evacuationName ? ` · Evacúa en SET: ${evacuationName}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to={`/esquemas?installationId=${installation.id}`}
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              <NetworkIcon className="h-3.5 w-3.5" />
              <span>Abrir Esquema</span>
            </Link>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onEditInstallation(installation)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-[#2a3a4e] dark:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Editar parque</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Bloque técnico eólico con etiquetas limpias: "Avifauna" y "Quirópteros" */}
        {installation.type === 'wind' && (
          <div className="mt-4 grid grid-cols-1 gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] dark:bg-[#182230] p-3.5 text-xs sm:grid-cols-3">
            <div>
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                Máquinas / Tecnólogos:
              </span>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {installation.turbineCount ?? turbines.length} aeros ·{' '}
                {installation.turbineTechnologists?.length
                  ? installation.turbineTechnologists.join(', ')
                  : 'Sin tecnólogo indicado'}
              </div>
            </div>

            <div>
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                Avifauna:
              </span>
              <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                {installation.avifaunaConfig?.enabled ? (
                  <>
                    {installation.avifaunaConfig.allTurbinesAuto && (
                      <span className="block font-semibold text-emerald-700 dark:text-emerald-300">
                        Todos los aeros en Automático
                      </span>
                    )}
                    {installation.avifaunaConfig.allTurbinesManual && (
                      <span className="block font-semibold text-amber-700 dark:text-amber-300">
                        Todos los aeros en Manual
                      </span>
                    )}
                    {!installation.avifaunaConfig.allTurbinesAuto &&
                      !installation.avifaunaConfig.allTurbinesManual && (
                        <>
                          {installation.avifaunaConfig.autoTurbinesList && (
                            <span className="block">
                              Auto:{' '}
                              <strong>
                                {installation.avifaunaConfig.autoTurbinesList}
                              </strong>
                            </span>
                          )}
                          {installation.avifaunaConfig.manualTurbinesList && (
                            <span className="block">
                              Manual:{' '}
                              <strong>
                                {installation.avifaunaConfig.manualTurbinesList}
                              </strong>
                            </span>
                          )}
                        </>
                      )}
                  </>
                ) : (
                  'No dispone'
                )}
              </div>
            </div>

            <div>
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                Quirópteros:
              </span>
              <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                {installation.chiropteraConfig?.enabled
                  ? installation.chiropteraConfig.allTurbinesAuto
                    ? 'Todos los aeros (Automático)'
                    : `Automático en: ${installation.chiropteraConfig.autoTurbinesList || 'Especificados'}`
                  : 'No dispone'}
              </div>
            </div>
          </div>
        )}

        {/* Bloque técnico Fotovoltaico si es PFV */}
        {installation.type === 'pv' && installation.pvConfig && (
          <div className="mt-4 flex flex-wrap gap-4 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] dark:bg-[#182230] p-3.5 text-xs">
            <span>
              CTs: <strong>{installation.pvConfig.ctCount ?? '—'}</strong>
            </span>
            <span>
              Inversores: <strong>{installation.pvConfig.invertersCount ?? '—'}</strong>
            </span>
            <span>
              StringBox: <strong>{installation.pvConfig.stringBoxesCount ?? '—'}</strong>
            </span>
            <span>
              Trackers: <strong>{installation.pvConfig.trackersCount ?? '—'}</strong>
            </span>
            <span>
              Paneles solares: <strong>{installation.pvConfig.solarPanelsCount ?? '—'}</strong>
            </span>
          </div>
        )}

        {/* Pestañas interactivas */}
        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'devices'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 dark:bg-[#182230] dark:text-slate-300'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span>Dispositivos ({devices.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('groups')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'groups'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 dark:bg-[#182230] dark:text-slate-300'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Armarios / Ubicaciones ({groups.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ips')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'ips'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 dark:bg-[#182230] dark:text-slate-300'
            }`}
          >
            <Cable className="h-3.5 w-3.5" />
            <span>Direcciones IP ({ips.length})</span>
          </button>

          {installation.type === 'wind' && (
            <button
              type="button"
              onClick={() => setActiveTab('turbines')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                activeTab === 'turbines'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-100 text-slate-700 dark:bg-[#182230] dark:text-slate-300'
              }`}
            >
              {renderIconBySpec('wind_turbine', 'h-3.5 w-3.5')}
              <span>Aerogeneradores ({turbines.length})</span>
            </button>
          )}
        </div>

        {moveFeedback && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            {moveFeedback}
          </div>
        )}

        <div className="mt-4 text-xs">
          {activeTab === 'devices' && (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {devices.length === 0 ? (
                <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                  No hay dispositivos registrados en esta instalación.
                </p>
              ) : (
                devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => setEditingDevice(dev)}
                      className="flex items-center gap-2.5 text-left hover:underline"
                    >
                      <DeviceIconBadge
                        role={dev.role}
                        iconOverride={dev.iconOverride}
                        roleDefaultIcons={settings?.roleDefaultIcons}
                        customDeviceTypes={settings?.customDeviceTypes}
                        size="sm"
                      />
                      <div>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {dev.name}
                        </span>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          {getRoleDisplayLabel(
                            dev.role,
                            settings?.roleCustomLabels,
                            settings?.customDeviceTypes
                          )}
                          {dev.groupId ? ` · ${grpMap.get(dev.groupId)}` : ''}
                        </span>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      {(ipsByDev.get(dev.id) ?? []).length > 0 && (
                        <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                          {(ipsByDev.get(dev.id) ?? []).join(', ')}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setAddressingDevice(dev)}
                        className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 font-semibold text-sky-700 dark:text-sky-300"
                      >
                        IPs / Puertos
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => setEditingDevice(dev)}
                        className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Pestaña Armarios con Drag & Drop de los cuadritos de dispositivos entre armarios! */}
          {activeTab === 'groups' && (
            <div className="space-y-3">
              {!readOnly && groups.length > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Puedes pinchar para editar un dispositivo o <strong>arrastrar y soltar</strong> su recuadro de un armario a otro.
                </p>
              )}

              {groups.length === 0 ? (
                <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                  No hay armarios ni ubicaciones registradas en esta planta.
                </p>
              ) : (
                groups.map((grp) => {
                  const grpMembers = devices.filter((d) => d.groupId === grp.id);
                  const isDropHovered = dropTargetGroupId === grp.id;

                  return (
                    <div
                      key={grp.id}
                      onDragOver={(e) => {
                        if (readOnly) return;
                        e.preventDefault();
                        setDropTargetGroupId(grp.id);
                      }}
                      onDragLeave={() => {
                        if (dropTargetGroupId === grp.id) {
                          setDropTargetGroupId(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleDropDeviceIntoGroup(grp.id);
                      }}
                      className={`rounded-xl border p-3 transition ${
                        isDropHovered
                          ? 'border-emerald-500 bg-emerald-500/10 ring-2 ring-emerald-500/30'
                          : 'border-slate-200 dark:border-[#223042]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {grp.name}
                          </span>
                          <span className="ml-2 text-slate-500 dark:text-slate-400">
                            {GROUP_TYPE_LABELS[grp.type]} · {grpMembers.length} equipo(s)
                          </span>
                        </div>
                      </div>

                      {grpMembers.length === 0 ? (
                        <p className="mt-2 text-[11px] text-slate-400">
                          Arrastra aquí dispositivos para meterlos en este armario.
                        </p>
                      ) : (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {grpMembers.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              draggable={!readOnly}
                              onDragStart={() => setDraggedDeviceId(m.id)}
                              onDragEnd={() => {
                                setDraggedDeviceId(null);
                                setDropTargetGroupId(null);
                              }}
                              onClick={() => setEditingDevice(m)}
                              className="inline-flex cursor-grab items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-emerald-500 active:cursor-grabbing dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                            >
                              <GripVertical className="h-3 w-3 text-slate-400" />
                              <span>{m.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Zona para dejar dispositivos fuera de armario o arrastrarlos hacia un armario */}
              {(unassignedDevices.length > 0 || draggedDeviceId) && (
                <div
                  onDragOver={(e) => {
                    if (readOnly) return;
                    e.preventDefault();
                    setDropTargetGroupId('__unassigned__');
                  }}
                  onDragLeave={() => {
                    if (dropTargetGroupId === '__unassigned__') {
                      setDropTargetGroupId(null);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDropDeviceIntoGroup(undefined);
                  }}
                  className={`rounded-xl border border-dashed p-3 transition ${
                    dropTargetGroupId === '__unassigned__'
                      ? 'border-amber-500 bg-amber-500/10'
                      : 'border-slate-300 dark:border-[#2a3a4e]'
                  }`}
                >
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    Sin armario asignado ({unassignedDevices.length})
                  </span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {unassignedDevices.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        draggable={!readOnly}
                        onDragStart={() => setDraggedDeviceId(m.id)}
                        onDragEnd={() => {
                          setDraggedDeviceId(null);
                          setDropTargetGroupId(null);
                        }}
                        onClick={() => setEditingDevice(m)}
                        className="inline-flex cursor-grab items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                      >
                        <GripVertical className="h-3 w-3 text-slate-400" />
                        <span>{m.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'ips' && (() => {
            const ALL_IP_COLS: Array<{ id: string; label: string }> = [
              { id: 'address', label: 'Dirección IP' },
              { id: 'gateway', label: 'Gateway' },
              { id: 'category', label: 'Categoría' },
              { id: 'device', label: 'Dispositivo' },
              { id: 'vlan', label: 'VLAN' },
              { id: 'notes', label: 'Observaciones' },
            ];
            const DEFAULT_IP_COL_IDS = ['address', 'gateway', 'category', 'device'];
            const validIds = new Set(ALL_IP_COLS.map((c) => c.id));
            const savedOrder = (settings?.overviewIpColumnsOrder ?? []).filter(
              (id) => validIds.has(id)
            );
            const activeIpCols =
              savedOrder.length > 0 ? savedOrder : DEFAULT_IP_COL_IDS;

            const toggleIpColumn = (colId: string) => {
              const exists = activeIpCols.includes(colId);
              const next = exists
                ? activeIpCols.filter((c) => c !== colId)
                : [...activeIpCols, colId];
              if (next.length === 0) return;
              void updateVisualPreferences({ overviewIpColumnsOrder: next });
            };

            const moveIpColumn = (colId: string, dir: -1 | 1) => {
              const idx = activeIpCols.indexOf(colId);
              if (idx < 0) return;
              const targetIdx = idx + dir;
              if (targetIdx < 0 || targetIdx >= activeIpCols.length) return;
              const copy = [...activeIpCols];
              const [moved] = copy.splice(idx, 1);
              copy.splice(targetIdx, 0, moved);
              void updateVisualPreferences({ overviewIpColumnsOrder: copy });
            };

            const sortedIps = [...ips].sort((a, b) => {
              let cmp = 0;
              if (ipSortCol === 'address') {
                cmp = a.ipInt - b.ipInt;
              } else if (ipSortCol === 'gateway') {
                cmp = (a.gateway ?? '').localeCompare(b.gateway ?? '', 'es', {
                  numeric: true,
                });
              } else if (ipSortCol === 'category') {
                cmp = IP_CATEGORY_LABELS[a.category].localeCompare(
                  IP_CATEGORY_LABELS[b.category],
                  'es'
                );
              } else if (ipSortCol === 'device') {
                const da = devMap.get(a.deviceId)?.name ?? '';
                const dbName = devMap.get(b.deviceId)?.name ?? '';
                cmp = da.localeCompare(dbName, 'es', { numeric: true });
              } else if (ipSortCol === 'vlan') {
                cmp = (a.vlanId ?? 0) - (b.vlanId ?? 0);
              } else {
                cmp = (a.notes ?? '').localeCompare(b.notes ?? '', 'es');
              }
              return ipSortDir === 'asc' ? cmp : -cmp;
            });

            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Haz clic en cualquier cabecera para ordenar filas o pulsa «Columnas y orden» para reordenar cómo aparecen las columnas.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowIpColumnConfig((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                  >
                    <Settings2 className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Columnas y orden</span>
                  </button>
                </div>

                {showIpColumnConfig && (
                  <div className="space-y-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.04] dark:bg-[#182230] p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        Orden activo de columnas (usa ◀ ▶ para mover y marca/desmarca para mostrar):
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void updateVisualPreferences({
                            overviewIpColumnsOrder: DEFAULT_IP_COL_IDS,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Restaurar orden</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {activeIpCols.map((colId, idx) => {
                        const meta = ALL_IP_COLS.find((c) => c.id === colId)!;
                        return (
                          <div
                            key={colId}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-white px-2 py-1 font-semibold text-slate-800 shadow-sm dark:bg-[#182230] dark:text-slate-100"
                          >
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveIpColumn(colId, -1)}
                              title="Mover columna a la izquierda"
                              className="rounded p-0.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>
                            <span>{meta.label}</span>
                            <button
                              type="button"
                              disabled={idx === activeIpCols.length - 1}
                              onClick={() => moveIpColumn(colId, 1)}
                              title="Mover columna a la derecha"
                              className="rounded p-0.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-800"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                            {activeIpCols.length > 1 && (
                              <button
                                type="button"
                                onClick={() => toggleIpColumn(colId)}
                                title="Ocultar columna"
                                className="ml-0.5 rounded p-0.5 text-slate-400 hover:text-red-500"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {ALL_IP_COLS.some((c) => !activeIpCols.includes(c.id)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Columnas disponibles para añadir:
                        </span>
                        {ALL_IP_COLS.filter(
                          (c) => !activeIpCols.includes(c.id)
                        ).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleIpColumn(c.id)}
                            className="rounded-lg border border-dashed border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                          >
                            + {c.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="overflow-x-auto">
                  {sortedIps.length === 0 ? (
                    <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                      No hay direcciones IP registradas todavía.
                    </p>
                  ) : (
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:text-slate-400 uppercase dark:border-[#223042]">
                          {activeIpCols.map((colId) => {
                            const meta = ALL_IP_COLS.find(
                              (c) => c.id === colId
                            )!;
                            return (
                              <th
                                key={colId}
                                onClick={() => {
                                  if (ipSortCol === colId) {
                                    setIpSortDir((d) =>
                                      d === 'asc' ? 'desc' : 'asc'
                                    );
                                  } else {
                                    setIpSortCol(colId);
                                    setIpSortDir('asc');
                                  }
                                }}
                                className="cursor-pointer px-3 py-2 first:pl-0 hover:text-emerald-500"
                              >
                                <span className="inline-flex items-center gap-1">
                                  {meta.label}
                                  <ArrowUpDown className="h-3 w-3 opacity-60" />
                                </span>
                              </th>
                            );
                          })}
                          <th className="py-2 pl-3 text-right">Editar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                        {sortedIps.map((ip) => {
                          const owner = devMap.get(ip.deviceId);
                          return (
                            <tr key={ip.id}>
                              {activeIpCols.map((colId) => {
                                if (colId === 'address') {
                                  return (
                                    <td
                                      key={colId}
                                      className="px-3 py-2 font-mono font-bold text-slate-900 first:pl-0 dark:text-white"
                                    >
                                      {ip.address}/{ip.prefixLength}
                                    </td>
                                  );
                                }
                                if (colId === 'gateway') {
                                  return (
                                    <td
                                      key={colId}
                                      className="px-3 py-2 font-mono text-slate-600 first:pl-0 dark:text-slate-300"
                                    >
                                      {ip.gateway || '—'}
                                    </td>
                                  );
                                }
                                if (colId === 'category') {
                                  return (
                                    <td
                                      key={colId}
                                      className="px-3 py-2 text-slate-600 first:pl-0 dark:text-slate-300"
                                    >
                                      {IP_CATEGORY_LABELS[ip.category]}
                                    </td>
                                  );
                                }
                                if (colId === 'device') {
                                  return (
                                    <td
                                      key={colId}
                                      className="px-3 py-2 font-semibold first:pl-0"
                                    >
                                      {owner ? (
                                        <button
                                          type="button"
                                          onClick={() => setEditingDevice(owner)}
                                          className="text-emerald-600 hover:underline dark:text-emerald-400"
                                        >
                                          {owner.name}
                                        </button>
                                      ) : (
                                        '—'
                                      )}
                                    </td>
                                  );
                                }
                                if (colId === 'vlan') {
                                  return (
                                    <td
                                      key={colId}
                                      className="px-3 py-2 font-mono text-slate-600 first:pl-0 dark:text-slate-300"
                                    >
                                      {ip.vlanId !== undefined
                                        ? `VLAN ${ip.vlanId}`
                                        : '—'}
                                    </td>
                                  );
                                }
                                return (
                                  <td
                                    key={colId}
                                    className="px-3 py-2 text-slate-500 first:pl-0 dark:text-slate-400"
                                  >
                                    {ip.notes || '—'}
                                  </td>
                                );
                              })}
                              <td className="py-2 pl-3 text-right">
                                {owner && (
                                  <button
                                    type="button"
                                    onClick={() => setAddressingDevice(owner)}
                                    className="text-sky-600 hover:underline dark:text-sky-400"
                                  >
                                    Configurar IP
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })()}

                    {activeTab === 'turbines' && (
            <div>
              <div className="mb-2 flex justify-end">
                <Link
                  to={`/aerogeneradores?installationId=${installation.id}`}
                  onClick={onClose}
                  className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Abrir gestión completa en pestaña Aerogeneradores ↗
                </Link>
              </div>
              {turbines.length === 0 ? (
                <p className="py-4 text-center text-slate-500 dark:text-slate-400">
                  Aún no hay aerogeneradores individuales cargados en este parque.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[...turbines]
                    .sort((a, b) =>
                      a.turbineNumber.localeCompare(b.turbineNumber, 'es', {
                        numeric: true,
                      })
                    )
                    .map((tb) => {
                      const uKey = normalizeTurbineUniqueKey(tb.turbineNumber);
                      const autoKeys = buildTurbineMatchKeySet(
                        installation.avifaunaConfig?.autoTurbinesList
                      );
                      const manualKeys = buildTurbineMatchKeySet(
                        installation.avifaunaConfig?.manualTurbinesList
                      );
                      const chiroKeys = buildTurbineMatchKeySet(
                        installation.chiropteraConfig?.autoTurbinesList
                      );

                      const effAviMode: 'none' | 'auto' | 'manual' =
                        tb.avifaunaMode && tb.avifaunaMode !== 'none'
                          ? tb.avifaunaMode
                          : installation.avifaunaConfig?.enabled
                            ? installation.avifaunaConfig.allTurbinesAuto ||
                              autoKeys.has(uKey)
                              ? 'auto'
                              : installation.avifaunaConfig.allTurbinesManual ||
                                  manualKeys.has(uKey)
                                ? 'manual'
                                : 'none'
                            : 'none';

                      const effChiro =
                        Boolean(tb.hasChiroptera) ||
                        Boolean(
                          installation.chiropteraConfig?.enabled &&
                            (installation.chiropteraConfig.allTurbinesAuto ||
                              chiroKeys.has(uKey))
                        );

                      const aviTech =
                        tb.avifaunaTechnologist ||
                        (effAviMode === 'auto'
                          ? installation.avifaunaConfig?.autoTechnologist ||
                            tb.faunaTechnologist
                          : undefined);

                      const chiroTech =
                        tb.chiropteraTechnologist ||
                        (effChiro
                          ? installation.chiropteraConfig?.technologist ||
                            tb.faunaTechnologist
                          : undefined);

                      return (
                        <div
                          key={tb.id}
                          className="space-y-1 rounded-xl border border-slate-200 p-2.5 dark:border-[#223042]"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                              {tb.turbineNumber}
                            </span>
                            {tb.swVersion && (
                              <span className="font-mono text-[10px] text-slate-400">
                                {tb.swVersion}
                              </span>
                            )}
                          </div>

                          <span className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            {[tb.technologist, tb.model]
                              .filter(Boolean)
                              .join(' · ') || 'Sin tecnólogo'}
                          </span>

                          {effAviMode !== 'none' && (
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  effAviMode === 'auto'
                                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {renderIconBySpec('bird_avifauna', 'h-2.5 w-2.5')}
                                <span>
                                  Avifauna {effAviMode === 'auto' ? 'Auto' : 'Manual'}
                                </span>
                              </span>
                              {effAviMode === 'auto' && aviTech && (
                                <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                                  ({aviTech})
                                </span>
                              )}
                            </div>
                          )}

                          {effChiro && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="inline-flex items-center gap-1 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                                {renderIconBySpec('bat_chiroptera', 'h-2.5 w-2.5')}
                                <span>Quirópteros</span>
                              </span>
                              {chiroTech && (
                                <span className="text-[10px] font-semibold text-purple-600 dark:text-purple-400">
                                  ({chiroTech})
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>

        <DeviceFormModal
          open={editingDevice !== null}
          installations={allInstallations}
          defaultInstallationId={installation.id}
          editingDevice={editingDevice}
          readOnly={readOnly}
          onClose={() => setEditingDevice(null)}
          onSaved={() => setEditingDevice(null)}
        />

        <DeviceAddressingModal
          open={addressingDevice !== null}
          device={addressingDevice}
          readOnly={readOnly}
          onClose={() => setAddressingDevice(null)}
          onSwitchDevice={(next) => setAddressingDevice(next)}
        />
      </div>
    </div>
  );
};
