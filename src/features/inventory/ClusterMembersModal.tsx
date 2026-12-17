import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Cable, Layers, Pencil, Unlink, X } from 'lucide-react';
import type { Device } from '../../domain/models/entities';
import { db } from '../../storage/db';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';
import { useAppContext } from '../../app/AppContext';

interface ClusterMembersModalProps {
  open: boolean;
  clusterDevice: Device | null;
  virtualMembers?: Device[];
  readOnly: boolean;
  onEditMember: (member: Device) => void;
  onOpenMemberIps: (member: Device) => void;
  onClose: () => void;
  onUncombined?: (count: number) => void;
}

export const ClusterMembersModal: React.FC<ClusterMembersModalProps> = ({
  open,
  clusterDevice,
  virtualMembers,
  readOnly,
  onEditMember,
  onOpenMemberIps,
  onClose,
  onUncombined,
}) => {
  const { settings } = useAppContext();

  const dbMembers = useLiveQuery(
    async () => {
      if (!clusterDevice || virtualMembers) return [];
      const all = await db.devices
        .where('installationId')
        .equals(clusterDevice.installationId)
        .toArray();
      return all
        .filter((d) => d.clusterParentId === clusterDevice.id)
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    },
    [clusterDevice?.id, Boolean(virtualMembers)],
    []
  );

  const memberIps = useLiveQuery(
    async () => {
      if (!clusterDevice) return new Map<string, string[]>();
      const ips = await db.ipAddresses
        .where('installationId')
        .equals(clusterDevice.installationId)
        .toArray();
      const map = new Map<string, string[]>();
      for (const ip of ips) {
        const list = map.get(ip.deviceId) ?? [];
        list.push(`${ip.address}/${ip.prefixLength}`);
        map.set(ip.deviceId, list);
      }
      return map;
    },
    [clusterDevice?.id],
    new Map<string, string[]>()
  );

  if (!open || !clusterDevice) return null;

  const members = virtualMembers ?? dbMembers;
  const isManualCluster = clusterDevice.role === 'device_cluster' && !virtualMembers;

  const handleUncombine = async () => {
    if (!isManualCluster || readOnly) return;
    const count = await deviceRepository.uncombineCluster(clusterDevice.id);
    onUncombined?.(count);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-500">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Detalle de conjunto agrupado — {clusterDevice.name} ({members.length} equipos)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Representado en el esquema como un único cuadro contraído con una sola línea para mantener la limpieza visual.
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

        <div className="mt-4 divide-y divide-slate-200/80 dark:divide-slate-800">
          {members.map((m) => {
            const ips = memberIps.get(m.id) ?? [];
            return (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  <DeviceIconBadge
                    role={m.role}
                    iconOverride={m.iconOverride}
                    roleDefaultIcons={settings?.roleDefaultIcons}
                    customDeviceTypes={settings?.customDeviceTypes}
                    size="sm"
                  />
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {m.name}
                    </span>
                    <span className="ml-2 text-slate-500 dark:text-slate-400">
                      {getRoleDisplayLabel(m.role, settings?.roleCustomLabels, settings?.customDeviceTypes)}
                      {m.vendor ? ` · ${m.vendor}` : ''}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {ips.length > 0 ? (
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      {ips.join(', ')}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">Sin IP</span>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenMemberIps(m)}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-1 font-semibold text-sky-700 dark:text-sky-300"
                  >
                    <Cable className="h-3 w-3" />
                    <span>IPs</span>
                  </button>

                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => onEditMember(m)}
                    className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4 dark:border-[#223042]">
          {isManualCluster ? (
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleUncombine()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Unlink className="h-3.5 w-3.5" />
              <span>Descombinar y volver a equipos sueltos</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            Cerrar ventana
          </button>
        </div>
      </div>
    </div>
  );
};
