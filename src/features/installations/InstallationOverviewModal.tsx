import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Cable,
  Fan,
  FolderTree,
  Network as NetworkIcon,
  Pencil,
  Server,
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
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
  InstallationTypeBadge,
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
  const { settings } = useAppContext();
  const [activeTab, setActiveTab] = useState<
    'devices' | 'groups' | 'ips' | 'turbines'
  >('devices');

  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
        {/* Cabecera resumen de la instalación */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <InstallationTypeBadge type={installation.type} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {installation.name}
                </h2>
                {installation.code && (
                  <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-semibold dark:bg-slate-800">
                    {installation.code}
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
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Editar parque</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Bloque técnico eólico si aplica */}
        {(installation.type === 'wind' ||
          installation.turbineCount !== undefined ||
          (installation.turbineTechnologists?.length ?? 0) > 0) && (
          <div className="mt-4 grid grid-cols-1 gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5 text-xs sm:grid-cols-3">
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
                Sistema Avifauna:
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
                              Auto: <strong>{installation.avifaunaConfig.autoTurbinesList}</strong>
                            </span>
                          )}
                          {installation.avifaunaConfig.manualTurbinesList && (
                            <span className="block">
                              Manual: <strong>{installation.avifaunaConfig.manualTurbinesList}</strong>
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
                Sistema Quirópteros (Auto):
              </span>
              <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                {installation.chiropteraConfig?.enabled
                  ? installation.chiropteraConfig.allTurbinesAuto
                    ? 'Sí — Todos los aeros (Automático)'
                    : `Sí — Aeros: ${installation.chiropteraConfig.autoTurbinesList || 'Especificados'}`
                  : 'No dispone'}
              </div>
            </div>
          </div>
        )}

        {/* Pestañas interactivas de contenido del parque */}
        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('devices')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'devices'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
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
                : 'bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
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
                : 'bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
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
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Fan className="h-3.5 w-3.5" />
              <span>Aerogeneradores ({turbines.length})</span>
            </button>
          )}
        </div>

        {/* Contenido interactivo: al pinchar en un dispositivo o IP se abre su modal de edición */}
        <div className="mt-4 text-xs">
          {activeTab === 'devices' && (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {devices.length === 0 ? (
                <p className="py-6 text-center text-slate-500">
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
                        <span className="ml-2 text-slate-500">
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

          {activeTab === 'groups' && (
            <div className="space-y-3">
              {groups.length === 0 ? (
                <p className="py-6 text-center text-slate-500">
                  No hay armarios ni ubicaciones registradas en esta planta.
                </p>
              ) : (
                groups.map((grp) => {
                  const grpMembers = devices.filter((d) => d.groupId === grp.id);
                  return (
                    <div
                      key={grp.id}
                      className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {grp.name}
                          </span>
                          <span className="ml-2 text-slate-500">
                            {GROUP_TYPE_LABELS[grp.type]} · {grpMembers.length} equipo(s)
                          </span>
                        </div>
                      </div>
                      {grpMembers.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {grpMembers.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setEditingDevice(m)}
                              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              {m.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'ips' && (
            <div className="overflow-x-auto">
              {ips.length === 0 ? (
                <p className="py-6 text-center text-slate-500">
                  No hay direcciones IP registradas todavía.
                </p>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase dark:border-slate-800">
                      <th className="py-2 pr-3">Dirección IP</th>
                      <th className="px-3 py-2">Gateway</th>
                      <th className="px-3 py-2">Categoría</th>
                      <th className="px-3 py-2">Dispositivo</th>
                      <th className="py-2 pl-3 text-right">Editar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {ips.map((ip) => {
                      const owner = devMap.get(ip.deviceId);
                      return (
                        <tr key={ip.id}>
                          <td className="py-2 pr-3 font-mono font-bold text-slate-900 dark:text-white">
                            {ip.address}/{ip.prefixLength}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                            {ip.gateway || '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {IP_CATEGORY_LABELS[ip.category]}
                          </td>
                          <td className="px-3 py-2 font-semibold">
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
          )}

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
                <p className="py-4 text-center text-slate-500">
                  Aún no hay aerogeneradores individuales cargados en este parque.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {turbines.map((tb) => (
                    <div
                      key={tb.id}
                      className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800"
                    >
                      <span className="block font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {tb.turbineNumber}
                      </span>
                      <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                        {tb.technologist} {tb.model}
                      </span>
                      {tb.swVersion && (
                        <span className="block font-mono text-[10px] text-slate-500">
                          SW: {tb.swVersion}
                        </span>
                      )}
                    </div>
                  ))}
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
