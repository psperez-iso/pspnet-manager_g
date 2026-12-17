import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Check,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEVICE_ROLE_LABELS,
  IP_CATEGORY_LABELS,
} from '../../domain/models/catalogs';
import type {
  Device,
  Group,
  Installation,
  IpAddress,
} from '../../domain/models/entities';
import { isValidIpv4, parsePrefixOrMask } from '../../domain/ipv4/ipv4Engine';
import { ipAddressRepository } from '../../storage/repositories/ipAddressRepository';

export interface SharedIpConflictGroupItem {
  ipAddress: string;
  occurrences: Array<{
    ip: IpAddress;
    device?: Device;
    installation?: Installation;
    groupName?: string;
  }>;
}

interface SharedIpConflictsModalProps {
  open: boolean;
  conflictGroups: SharedIpConflictGroupItem[];
  readOnly: boolean;
  onClose: () => void;
  onOpenDeviceAddressing: (device: Device) => void;
  onFeedback: (msg: string) => void;
}

export function buildSharedIpConflictGroups(params: {
  interconnectedClusterIds: string[];
  clusterAllIps: IpAddress[];
  allDevices: Device[];
  allGroups: Group[];
  allInstallations: Installation[];
}): SharedIpConflictGroupItem[] {
  const {
    interconnectedClusterIds,
    clusterAllIps,
    allDevices,
    allGroups,
    allInstallations,
  } = params;
  if (interconnectedClusterIds.length <= 1 || clusterAllIps.length === 0) {
    return [];
  }

  const devMap = new Map(allDevices.map((d) => [d.id, d]));
  const grpMap = new Map(allGroups.map((g) => [g.id, g.name]));
  const instMap = new Map(allInstallations.map((i) => [i.id, i]));

  const byAddr = new Map<string, IpAddress[]>();
  for (const ip of clusterAllIps) {
    const arr = byAddr.get(ip.address) ?? [];
    arr.push(ip);
    byAddr.set(ip.address, arr);
  }

  const result: SharedIpConflictGroupItem[] = [];
  for (const [ipAddress, ips] of byAddr.entries()) {
    const distinctPlantIds = new Set(ips.map((x) => x.installationId));
    if (distinctPlantIds.size >= 2) {
      result.push({
        ipAddress,
        occurrences: ips.map((ip) => {
          const dev = devMap.get(ip.deviceId);
          return {
            ip,
            device: dev,
            installation: instMap.get(ip.installationId),
            groupName: dev?.groupId ? grpMap.get(dev.groupId) : undefined,
          };
        }),
      });
    }
  }

  return result.sort((a, b) =>
    a.ipAddress.localeCompare(b.ipAddress, 'es', { numeric: true })
  );
}

export const SharedIpConflictsModal: React.FC<SharedIpConflictsModalProps> = ({
  open,
  conflictGroups,
  readOnly,
  onClose,
  onOpenDeviceAddressing,
  onFeedback,
}) => {
  const [editingIpId, setEditingIpId] = useState<string | null>(null);
  const [draftAddress, setDraftAddress] = useState('');
  const [draftPrefix, setDraftPrefix] = useState('24');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setEditingIpId(null);
      setLocalError(null);
    }
  }, [open]);

  if (!open) return null;

  const startEditIp = (ip: IpAddress) => {
    setLocalError(null);
    setEditingIpId(ip.id);
    setDraftAddress(ip.address);
    setDraftPrefix(String(ip.prefixLength));
  };

  const handleSaveInlineIp = async (ip: IpAddress) => {
    const cleanAddr = draftAddress.trim();
    if (!isValidIpv4(cleanAddr)) {
      setLocalError(`La dirección «${cleanAddr}» no es una IPv4 válida.`);
      return;
    }
    const parsedPref = parsePrefixOrMask(draftPrefix);
    if (parsedPref === null) {
      setLocalError('Indica un prefijo CIDR válido (0–32) o máscara decimal.');
      return;
    }

    setSavingId(ip.id);
    setLocalError(null);
    try {
      await ipAddressRepository.update(ip.id, {
        address: cleanAddr,
        prefixOrMask: parsedPref,
      });
      setEditingIpId(null);
      onFeedback(`Dirección IP actualizada a ${cleanAddr}/${parsedPref}.`);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la dirección IP.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteIp = async (ip: IpAddress, devName: string) => {
    setSavingId(ip.id);
    setLocalError(null);
    try {
      await ipAddressRepository.delete(ip.id);
      onFeedback(`IP ${ip.address} eliminada de «${devName}».`);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'No se pudo eliminar la IP.'
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm md:p-5"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-[#223042]">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Vigilancia de Red Compartida — IPs Repetidas entre Plantas Interconectadas
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Revisa en qué instalaciones y equipos coincide cada dirección IPv4. Si comparten la misma VLAN, puedes editar la IP aquí mismo o abrir la gestión completa de IPs del dispositivo.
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {localError && (
            <div className="rounded-xl border border-red-500/45 bg-red-500/10 px-3.5 py-2 font-semibold text-red-700 dark:text-red-300">
              {localError}
            </div>
          )}

          {conflictGroups.length === 0 ? (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-6 text-center font-semibold text-emerald-800 dark:text-emerald-200">
              No quedan direcciones IPv4 repetidas entre las instalaciones interconectadas.
            </div>
          ) : (
            conflictGroups.map((grp) => (
              <div
                key={grp.ipAddress}
                className="space-y-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/[0.05] p-4 dark:bg-[#16202d]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-mono text-xs font-extrabold text-amber-900 dark:text-amber-200">
                      IP {grp.ipAddress}
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Coincide en {grp.occurrences.length} registros de red interconectada
                    </span>
                  </div>
                </div>

                <div className="divide-y divide-slate-200/80 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-[#223042] dark:border-[#223042] dark:bg-[#121a24]">
                  {grp.occurrences.map((occ) => {
                    const isEditing = editingIpId === occ.ip.id;
                    const devName = occ.device?.name ?? 'Equipo desconocido';
                    const roleLbl = occ.device
                      ? (DEVICE_ROLE_LABELS as Record<string, string>)[
                          occ.device.role
                        ] ?? occ.device.role
                      : '';
                    const isBusy = savingId === occ.ip.id;

                    return (
                      <div
                        key={occ.ip.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:bg-[#1c2838] dark:text-slate-200">
                              {occ.installation?.name ?? 'Instalación'}
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {devName}
                            </span>
                            {roleLbl && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                ({roleLbl}
                                {occ.groupName ? ` · ${occ.groupName}` : ''})
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                              {occ.ip.address}/{occ.ip.prefixLength}
                            </span>
                            <span>·</span>
                            <span>{IP_CATEGORY_LABELS[occ.ip.category]}</span>
                            {occ.ip.vlanId !== undefined && (
                              <>
                                <span>·</span>
                                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                  VLAN {occ.ip.vlanId}
                                </span>
                              </>
                            )}
                            {occ.ip.gateway && (
                              <>
                                <span>·</span>
                                <span className="font-mono">
                                  GW {occ.ip.gateway}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={draftAddress}
                              disabled={isBusy}
                              onChange={(e) => setDraftAddress(e.target.value)}
                              placeholder="Nueva IPv4"
                              className="w-36 rounded-lg border border-emerald-500 bg-white px-2.5 py-1 font-mono text-xs font-bold text-slate-900 dark:bg-[#182230] dark:text-white"
                            />
                            <span className="font-mono text-slate-400">/</span>
                            <input
                              type="text"
                              value={draftPrefix}
                              disabled={isBusy}
                              onChange={(e) => setDraftPrefix(e.target.value)}
                              placeholder="24"
                              className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveInlineIp(occ.ip)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Guardar</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setEditingIpId(null);
                                setLocalError(null);
                              }}
                              className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] text-slate-600 dark:border-[#2a3a4e] dark:text-slate-300"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => startEditIp(occ.ip)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Editar IP</span>
                              </button>
                            )}

                            {occ.device && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenDeviceAddressing(occ.device!);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300"
                              >
                                <Cable className="h-3 w-3" />
                                <span>Ficha IPs / Bocas</span>
                              </button>
                            )}

                            {!readOnly && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleDeleteIp(occ.ip, devName)
                                }
                                title="Eliminar esta IP del equipo"
                                className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs dark:border-[#223042] dark:bg-[#182230]">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Nota: si pertenecen a VLANs o VRFs aisladas, el sistema permite conservarlas sin bloqueo.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-emerald-500 px-4 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
