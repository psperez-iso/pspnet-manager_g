import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Cable,
  FolderTree,
  Network as NetworkIcon,
  Pencil,
  Search,
  Server,
  X,
} from 'lucide-react';
import {
  GROUP_TYPE_LABELS,
  IP_CATEGORY_LABELS,
} from '../../domain/models/catalogs';
import type { Device } from '../../domain/models/entities';
import { db } from '../../storage/db';
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';
import { normalizeForSearch } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export type InventorySummaryModalKind =
  | 'devices'
  | 'cabinets'
  | 'ips'
  | 'networks'
  | null;

interface InventorySummaryModalsProps {
  activeKind: InventorySummaryModalKind;
  selectedInstallationId: string;
  readOnly: boolean;
  onEditDevice: (dev: Device) => void;
  onEditIps: (dev: Device) => void;
  onClose: () => void;
}

export const InventorySummaryModals: React.FC<InventorySummaryModalsProps> = ({
  activeKind,
  selectedInstallationId,
  readOnly,
  onEditDevice,
  onEditIps,
  onClose,
}) => {
  const { settings } = useAppContext();
  const [filterText, setFilterText] = useState('');

  const data = useLiveQuery(
    async () => {
      if (!activeKind) return null;
      const [installations, groups, devices, ips, networks] = await Promise.all([
        db.installations.toArray(),
        db.groups.toArray(),
        db.devices.toArray(),
        db.ipAddresses.toArray(),
        db.networks.toArray(),
      ]);

      const instFilter = (instId: string) =>
        selectedInstallationId === 'all' || instId === selectedInstallationId;

      return {
        instMap: new Map(installations.map((i) => [i.id, i.name])),
        groups: groups.filter((g) => !g.hidden && instFilter(g.installationId)),
        devices: devices.filter((d) => !d.isHidden && instFilter(d.installationId)),
        ips: ips.filter((ip) => instFilter(ip.installationId)),
        networks: networks.filter((n) => instFilter(n.installationId)),
      };
    },
    [activeKind, selectedInstallationId],
    null
  );

  if (!activeKind || !data) return null;

  const q = normalizeForSearch(filterText);
  const devMap = new Map(data.devices.map((d) => [d.id, d]));
  const grpMap = new Map(data.groups.map((g) => [g.id, g.name]));

  const titles: Record<Exclude<InventorySummaryModalKind, null>, string> = {
    devices: `Resumen de Dispositivos (${data.devices.length})`,
    cabinets: `Resumen de Armarios / Ubicaciones (${data.groups.length})`,
    ips: `Tabla Resumen de Direcciones IPv4 (${data.ips.length})`,
    networks: `Resumen de Subredes CIDR / VLANs (${data.networks.length})`,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {activeKind === 'devices' && <Server className="h-5 w-5 text-sky-500" />}
            {activeKind === 'cabinets' && <FolderTree className="h-5 w-5 text-purple-500" />}
            {activeKind === 'ips' && <Cable className="h-5 w-5 text-emerald-500" />}
            {activeKind === 'networks' && <NetworkIcon className="h-5 w-5 text-amber-500" />}
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {titles[activeKind]}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar en resumen…"
                className="rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="mt-4 text-xs">
          {activeKind === 'devices' && (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {data.devices
                .filter((d) =>
                  !q
                    ? true
                    : normalizeForSearch(
                        `${d.name} ${d.vendor} ${data.instMap.get(d.installationId) ?? ''}`
                      ).includes(q)
                )
                .map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEditDevice(d);
                      }}
                      className="flex items-center gap-2.5 text-left hover:underline"
                    >
                      <DeviceIconBadge
                        role={d.role}
                        iconOverride={d.iconOverride}
                        roleDefaultIcons={settings?.roleDefaultIcons}
                        customDeviceTypes={settings?.customDeviceTypes}
                        size="sm"
                      />
                      <div>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {d.name}
                        </span>
                        <span className="ml-2 text-slate-500">
                          {getRoleDisplayLabel(
                            d.role,
                            settings?.roleCustomLabels,
                            settings?.customDeviceTypes
                          )}{' '}
                          · {data.instMap.get(d.installationId)}
                          {d.groupId ? ` · ${grpMap.get(d.groupId)}` : ''}
                        </span>
                      </div>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditIps(d);
                        }}
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-300"
                      >
                        IPs / Puertos
                      </button>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onEditDevice(d);
                          }}
                          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}

          {activeKind === 'cabinets' && (
            <div className="space-y-3">
              {data.groups
                .filter((g) =>
                  !q
                    ? true
                    : normalizeForSearch(
                        `${g.name} ${data.instMap.get(g.installationId) ?? ''}`
                      ).includes(q)
                )
                .map((grp) => {
                  const members = data.devices.filter(
                    (d) => d.groupId === grp.id
                  );
                  return (
                    <div
                      key={grp.id}
                      className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {grp.name}
                          </span>
                          <span className="ml-2 text-slate-500">
                            {GROUP_TYPE_LABELS[grp.type]} ·{' '}
                            {data.instMap.get(grp.installationId)} ·{' '}
                            <strong>{members.length} equipo(s) dentro</strong>
                          </span>
                        </div>
                      </div>

                      {members.length === 0 ? (
                        <p className="mt-2 text-[11px] text-slate-400">
                          Armario sin dispositivos asignados actualmente.
                        </p>
                      ) : (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {members.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                onClose();
                                onEditDevice(m);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <span>{m.name}</span>
                              <span className="text-[10px] font-normal text-slate-500">
                                (
                                {getRoleDisplayLabel(
                                  m.role,
                                  settings?.roleCustomLabels,
                                  settings?.customDeviceTypes
                                )}
                                )
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}

          {activeKind === 'ips' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase dark:border-slate-800">
                    <th className="py-2 pr-3">IP / Prefijo</th>
                    <th className="px-3 py-2">Gateway</th>
                    <th className="px-3 py-2">Categoría</th>
                    <th className="px-3 py-2">VLAN</th>
                    <th className="px-3 py-2">Dispositivo</th>
                    <th className="px-3 py-2">Planta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {data.ips
                    .filter((ip) => {
                      if (!q) return true;
                      const devName = devMap.get(ip.deviceId)?.name ?? '';
                      return normalizeForSearch(
                        `${ip.address} ${ip.gateway ?? ''} ${devName}`
                      ).includes(q);
                    })
                    .sort((a, b) => a.ipInt - b.ipInt)
                    .map((ip) => {
                      const dev = devMap.get(ip.deviceId);
                      return (
                        <tr
                          key={ip.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-900/50"
                        >
                          <td className="py-2 pr-3 font-mono font-bold text-slate-900 dark:text-white">
                            <button
                              type="button"
                              onClick={() => {
                                if (dev) {
                                  onClose();
                                  onEditIps(dev);
                                }
                              }}
                              className="hover:text-emerald-500 hover:underline"
                            >
                              {ip.address}/{ip.prefixLength}
                            </button>
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                            {ip.gateway || '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {IP_CATEGORY_LABELS[ip.category]}
                          </td>
                          <td className="px-3 py-2 font-mono text-emerald-700 dark:text-emerald-300">
                            {ip.vlanId !== undefined ? `VLAN ${ip.vlanId}` : '—'}
                          </td>
                          <td className="px-3 py-2 font-semibold">
                            {dev ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onEditDevice(dev);
                                }}
                                className="text-sky-600 hover:underline dark:text-sky-400"
                              >
                                {dev.name}
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {data.instMap.get(ip.installationId)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}

          {activeKind === 'networks' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase dark:border-slate-800">
                    <th className="py-2 pr-3">Nombre de Red</th>
                    <th className="px-3 py-2">Rango CIDR</th>
                    <th className="px-3 py-2">VLAN</th>
                    <th className="px-3 py-2">Gateway</th>
                    <th className="px-3 py-2">Planta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {data.networks
                    .filter((n) =>
                      !q
                        ? true
                        : normalizeForSearch(`${n.name} ${n.cidr}`).includes(q)
                    )
                    .map((n) => (
                      <tr key={n.id}>
                        <td className="py-2 pr-3 font-bold text-slate-900 dark:text-white">
                          {n.name}
                        </td>
                        <td className="px-3 py-2 font-mono text-emerald-700 dark:text-emerald-300">
                          {n.cidr}
                        </td>
                        <td className="px-3 py-2 font-mono">
                          {n.vlanId !== undefined ? `VLAN ${n.vlanId}` : '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                          {n.defaultGateway || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-500">
                          {data.instMap.get(n.installationId)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
