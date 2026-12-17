import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Cable,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Network as NetworkIcon,
  Pencil,
  Search,
  Server,
  ShieldCheck,
  Wind,
  X,
} from 'lucide-react';
import {
  GROUP_TYPE_LABELS,
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORY_LABELS,
  VALIDATION_STATUS_LABELS,
} from '../../domain/models/catalogs';
import type { Device } from '../../domain/models/entities';
import { db } from '../../storage/db';
import {
  DeviceIconBadge,
  getRoleDisplayLabel,
  InstallationTypeBadge,
  renderIconBySpec,
} from '../../components/ui/DeviceIconBadge';
import {
  exportTableToExcelWithContext,
  exportTableToPdfWithContext,
  type ReportColumnSpec,
} from '../../utils/contextualReportExport';
import { normalizeForSearch } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export type InventorySummaryModalKind =
  | 'installations'
  | 'wind_parks'
  | 'pv_parks'
  | 'substations'
  | 'validated'
  | 'diagrams'
  | 'turbines'
  | 'devices'
  | 'cabinets'
  | 'ips'
  | 'networks'
  | null;

interface InventorySummaryModalsProps {
  activeKind: InventorySummaryModalKind;
  selectedInstallationId: string;
  readOnly: boolean;
  onEditDevice?: (dev: Device) => void;
  onEditIps?: (dev: Device) => void;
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
      const [installations, groups, devices, ips, networks, turbines, diagrams] =
        await Promise.all([
          db.installations.toArray(),
          db.groups.toArray(),
          db.devices.toArray(),
          db.ipAddresses.toArray(),
          db.networks.toArray(),
          db.windTurbines.toArray(),
          db.diagrams.toArray(),
        ]);

      const instFilter = (instId: string) =>
        selectedInstallationId === 'all' || instId === selectedInstallationId;

      return {
        instMap: new Map(installations.map((i) => [i.id, i.name])),
        installations: installations.filter((i) => instFilter(i.id)),
        windParks: installations.filter(
          (i) => i.type === 'wind' && instFilter(i.id)
        ),
        pvParks: installations.filter(
          (i) => i.type === 'pv' && instFilter(i.id)
        ),
        substations: installations.filter(
          (i) => i.type === 'substation' && instFilter(i.id)
        ),
        validatedInsts: installations.filter(
          (i) => i.status === 'validated' && instFilter(i.id)
        ),
        diagrams: diagrams.filter((d) => instFilter(d.installationId)),
        turbines: turbines.filter((t) => instFilter(t.installationId)),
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

  const selectedPlantLabel =
    selectedInstallationId === 'all'
      ? 'Todas las instalaciones'
      : `Instalación: ${data.instMap.get(selectedInstallationId) ?? ''}`;

  const contextSubtitle = filterText.trim()
    ? `${selectedPlantLabel}  |  Filtro: «${filterText.trim()}»`
    : selectedPlantLabel;

  const titles: Record<Exclude<InventorySummaryModalKind, null>, string> = {
    installations: `Resumen de Instalaciones (${data.installations.length})`,
    wind_parks: `Listado de Parques Eólicos (${data.windParks.length})`,
    pv_parks: `Listado de Parques Fotovoltaicos (${data.pvParks.length})`,
    substations: `Listado de Subestaciones SET (${data.substations.length})`,
    validated: `Instalaciones Validadas (${data.validatedInsts.length})`,
    diagrams: `Esquemas de Comunicaciones (${data.diagrams.length})`,
    turbines: `Resumen de Aerogeneradores (${data.turbines.length})`,
    devices: `Resumen de Dispositivos (${data.devices.length})`,
    cabinets: `Resumen de Armarios / Ubicaciones (${data.groups.length})`,
    ips: `Tabla Resumen de Direcciones IPv4 (${data.ips.length})`,
    networks: `Resumen de Subredes CIDR / VLANs (${data.networks.length})`,
  };

  // Construir filas y columnas para exportación Excel y PDF de cualquiera de las tarjetas emergentes
  const buildExportPayload = (): {
    filePrefix: string;
    columns: ReportColumnSpec[];
    rows: Array<Record<string, string>>;
  } => {
    switch (activeKind) {
      case 'installations':
      case 'wind_parks':
      case 'pv_parks':
      case 'substations':
      case 'validated': {
        const list =
          activeKind === 'validated'
            ? data.validatedInsts
            : activeKind === 'wind_parks'
              ? data.windParks
              : activeKind === 'pv_parks'
                ? data.pvParks
                : activeKind === 'substations'
                  ? data.substations
                  : data.installations;
        const filtered = list.filter((i) =>
          !q ? true : normalizeForSearch(`${i.name} ${i.location}`).includes(q)
        );
        return {
          filePrefix:
            activeKind === 'validated'
              ? 'PSPnet_Instalaciones_Validadas'
              : activeKind === 'wind_parks'
                ? 'PSPnet_Parques_Eolicos'
                : activeKind === 'pv_parks'
                  ? 'PSPnet_Parques_Fotovoltaicos'
                  : activeKind === 'substations'
                    ? 'PSPnet_Subestaciones_SET'
                    : 'PSPnet_Resumen_Instalaciones',
          columns: [
            { id: 'name', label: 'Instalación' },
            { id: 'type', label: 'Tipología' },
            { id: 'location', label: 'Ubicación' },
            { id: 'power', label: 'P. Nominal (MW)' },
            { id: 'status', label: 'Estado' },
          ],
          rows: filtered.map((i) => ({
            name: i.name,
            type: INSTALLATION_TYPE_LABELS[i.type],
            location: i.location,
            power: i.nominalPowerMw !== undefined ? `${i.nominalPowerMw} MW` : '—',
            status: VALIDATION_STATUS_LABELS[i.status],
          })),
        };
      }

      case 'diagrams': {
        const filtered = data.diagrams.filter((d) =>
          !q
            ? true
            : normalizeForSearch(
                `${d.name} ${data.instMap.get(d.installationId) ?? ''}`
              ).includes(q)
        );
        return {
          filePrefix: 'PSPnet_Resumen_Esquemas',
          columns: [
            { id: 'plant', label: 'Instalación' },
            { id: 'name', label: 'Esquema' },
            { id: 'mode', label: 'Modo Activo' },
          ],
          rows: filtered.map((d) => ({
            plant: data.instMap.get(d.installationId) ?? '',
            name: d.name,
            mode:
              d.viewMode === 'simple'
                ? 'Simple'
                : d.viewMode === 'without_cabinets'
                  ? 'Sin armarios'
                  : 'Con armarios',
          })),
        };
      }

      case 'turbines': {
        const filtered = data.turbines.filter((t) =>
          !q
            ? true
            : normalizeForSearch(
                `${t.turbineNumber} ${t.technologist} ${t.model} ${data.instMap.get(t.installationId) ?? ''}`
              ).includes(q)
        );
        return {
          filePrefix: 'PSPnet_Resumen_Aerogeneradores',
          columns: [
            { id: 'plant', label: 'Parque' },
            { id: 'number', label: 'Nº Aero' },
            { id: 'tech', label: 'Tecnólogo' },
            { id: 'model', label: 'Modelo' },
            { id: 'plc', label: 'PLC' },
            { id: 'sw', label: 'Versión SW' },
          ],
          rows: filtered.map((t) => ({
            plant: data.instMap.get(t.installationId) ?? '',
            number: t.turbineNumber,
            tech: t.technologist,
            model: t.model,
            plc: t.plcType,
            sw: t.swVersion,
          })),
        };
      }

      case 'cabinets': {
        const filtered = data.groups.filter((g) =>
          !q
            ? true
            : normalizeForSearch(
                `${g.name} ${data.instMap.get(g.installationId) ?? ''}`
              ).includes(q)
        );
        return {
          filePrefix: 'PSPnet_Resumen_Armarios',
          columns: [
            { id: 'plant', label: 'Instalación' },
            { id: 'name', label: 'Armario / Ubicación' },
            { id: 'type', label: 'Tipo' },
            { id: 'devices', label: 'Dispositivos en su interior' },
          ],
          rows: filtered.map((g) => {
            const members = data.devices
              .filter((d) => d.groupId === g.id)
              .map((m) => m.name)
              .join(', ');
            return {
              plant: data.instMap.get(g.installationId) ?? '',
              name: g.name,
              type: GROUP_TYPE_LABELS[g.type],
              devices: members || 'Vacío',
            };
          }),
        };
      }

      case 'ips': {
        const filtered = data.ips.filter((ip) => {
          if (!q) return true;
          const devName = devMap.get(ip.deviceId)?.name ?? '';
          return normalizeForSearch(
            `${ip.address} ${ip.gateway ?? ''} ${devName}`
          ).includes(q);
        });
        return {
          filePrefix: 'PSPnet_Resumen_IPs',
          columns: [
            { id: 'ip', label: 'IP / Prefijo' },
            { id: 'gw', label: 'Gateway' },
            { id: 'cat', label: 'Categoría' },
            { id: 'vlan', label: 'VLAN' },
            { id: 'dev', label: 'Dispositivo' },
            { id: 'plant', label: 'Instalación' },
          ],
          rows: filtered.map((ip) => ({
            ip: `${ip.address}/${ip.prefixLength}`,
            gw: ip.gateway || '—',
            cat: IP_CATEGORY_LABELS[ip.category],
            vlan: ip.vlanId !== undefined ? `VLAN ${ip.vlanId}` : '—',
            dev: devMap.get(ip.deviceId)?.name ?? '—',
            plant: data.instMap.get(ip.installationId) ?? '',
          })),
        };
      }

      case 'networks': {
        const filtered = data.networks.filter((n) =>
          !q ? true : normalizeForSearch(`${n.name} ${n.cidr}`).includes(q)
        );
        return {
          filePrefix: 'PSPnet_Resumen_Redes_CIDR',
          columns: [
            { id: 'name', label: 'Nombre de Red' },
            { id: 'cidr', label: 'Rango CIDR' },
            { id: 'vlan', label: 'VLAN' },
            { id: 'gw', label: 'Gateway' },
            { id: 'plant', label: 'Instalación' },
          ],
          rows: filtered.map((n) => ({
            name: n.name,
            cidr: n.cidr,
            vlan: n.vlanId !== undefined ? `VLAN ${n.vlanId}` : '—',
            gw: n.defaultGateway || '—',
            plant: data.instMap.get(n.installationId) ?? '',
          })),
        };
      }

      case 'devices':
      default: {
        const filtered = data.devices.filter((d) =>
          !q
            ? true
            : normalizeForSearch(
                `${d.name} ${d.vendor} ${data.instMap.get(d.installationId) ?? ''}`
              ).includes(q)
        );
        return {
          filePrefix: 'PSPnet_Resumen_Dispositivos',
          columns: [
            { id: 'name', label: 'Dispositivo' },
            { id: 'role', label: 'Tipo / Rol' },
            { id: 'vendor', label: 'Proveedor' },
            { id: 'cabinet', label: 'Armario' },
            { id: 'plant', label: 'Instalación' },
          ],
          rows: filtered.map((d) => ({
            name: d.name,
            role: getRoleDisplayLabel(
              d.role,
              settings?.roleCustomLabels,
              settings?.customDeviceTypes
            ),
            vendor: d.vendor || '—',
            cabinet: d.groupId ? grpMap.get(d.groupId) ?? '—' : 'Sin armario',
            plant: data.instMap.get(d.installationId) ?? '',
          })),
        };
      }
    }
  };

  const handleExport = (fmt: 'excel' | 'pdf') => {
    const payload = buildExportPayload();
    if (fmt === 'excel') {
      exportTableToExcelWithContext({
        filePrefix: payload.filePrefix,
        sheetName: 'Resumen',
        title: `PSPnet Manager — ${titles[activeKind]}`,
        contextSubtitle,
        columns: payload.columns,
        rows: payload.rows,
      });
    } else {
      exportTableToPdfWithContext({
        filePrefix: payload.filePrefix,
        title: `PSPnet Manager — ${titles[activeKind]}`,
        contextSubtitle,
        columns: payload.columns,
        rows: payload.rows,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            {(activeKind === 'installations' || activeKind === 'wind_parks') && (
              <Wind className="h-5 w-5 text-emerald-500" />
            )}
            {activeKind === 'pv_parks' && (
              <span className="text-amber-500">
                {renderIconBySpec('solar_panel', 'h-5 w-5')}
              </span>
            )}
            {activeKind === 'substations' && (
              <span className="text-purple-500">
                {renderIconBySpec('substation_set', 'h-5 w-5')}
              </span>
            )}
            {activeKind === 'validated' && <ShieldCheck className="h-5 w-5 text-amber-500" />}
            {activeKind === 'diagrams' && <NetworkIcon className="h-5 w-5 text-purple-500" />}
            {activeKind === 'turbines' && (
              <span className="text-emerald-500">
                {renderIconBySpec('wind_turbine', 'h-5 w-5')}
              </span>
            )}
            {activeKind === 'devices' && <Server className="h-5 w-5 text-sky-500" />}
            {activeKind === 'cabinets' && <FolderTree className="h-5 w-5 text-purple-500" />}
            {activeKind === 'ips' && <Cable className="h-5 w-5 text-emerald-500" />}
            {activeKind === 'networks' && <NetworkIcon className="h-5 w-5 text-amber-500" />}
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {titles[activeKind]}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filtrar…"
                className="rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => handleExport('excel')}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-500"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="mt-4 text-xs">
          {/* INSTALACIONES / EÓLICOS / FV / SET / VALIDADAS */}
          {(activeKind === 'installations' ||
            activeKind === 'wind_parks' ||
            activeKind === 'pv_parks' ||
            activeKind === 'substations' ||
            activeKind === 'validated') && (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {(activeKind === 'validated'
                ? data.validatedInsts
                : activeKind === 'wind_parks'
                  ? data.windParks
                  : activeKind === 'pv_parks'
                    ? data.pvParks
                    : activeKind === 'substations'
                      ? data.substations
                      : data.installations
              )
                .filter((i) =>
                  !q
                    ? true
                    : normalizeForSearch(`${i.name} ${i.location}`).includes(q)
                )
                .map((inst) => (
                  <div
                    key={inst.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <InstallationTypeBadge
                        type={inst.type}
                        typeColors={settings?.installationTypeColors}
                      />
                      <div>
                        <Link
                          to={`/instalaciones`}
                          onClick={onClose}
                          className="font-bold text-slate-900 hover:underline dark:text-white"
                        >
                          {inst.name}
                        </Link>
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          {INSTALLATION_TYPE_LABELS[inst.type]}
                          {inst.location ? ` · ${inst.location}` : ''}
                        </span>
                      </div>
                    </div>
                    <Link
                      to={`/esquemas?installationId=${inst.id}`}
                      onClick={onClose}
                      className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                    >
                      Abrir esquema ↗
                    </Link>
                  </div>
                ))}
            </div>
          )}

          {/* ESQUEMAS */}
          {activeKind === 'diagrams' && (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
              {data.diagrams
                .filter((d) =>
                  !q
                    ? true
                    : normalizeForSearch(
                        `${d.name} ${data.instMap.get(d.installationId) ?? ''}`
                      ).includes(q)
                )
                .map((diag) => (
                  <div
                    key={diag.id}
                    className="flex items-center justify-between py-2.5"
                  >
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {data.instMap.get(diag.installationId)}
                      </span>
                      <span className="ml-2 text-slate-500 dark:text-slate-400">{diag.name}</span>
                    </div>
                    <Link
                      to={`/esquemas?installationId=${diag.installationId}`}
                      onClick={onClose}
                      className="rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950 hover:bg-emerald-400"
                    >
                      Abrir
                    </Link>
                  </div>
                ))}
            </div>
          )}

          {/* AEROGENERADORES */}
          {activeKind === 'turbines' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:text-slate-400 uppercase dark:border-[#223042]">
                    <th className="py-2 pr-3">Parque</th>
                    <th className="px-3 py-2">Nº Máquina</th>
                    <th className="px-3 py-2">Tecnólogo</th>
                    <th className="px-3 py-2">Modelo</th>
                    <th className="px-3 py-2">PLC / SW</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {data.turbines
                    .filter((t) =>
                      !q
                        ? true
                        : normalizeForSearch(
                            `${t.turbineNumber} ${t.technologist} ${t.model} ${data.instMap.get(t.installationId) ?? ''}`
                          ).includes(q)
                    )
                    .map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 pr-3 font-medium">
                          {data.instMap.get(t.installationId)}
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          {t.turbineNumber}
                        </td>
                        <td className="px-3 py-2">{t.technologist || '—'}</td>
                        <td className="px-3 py-2">{t.model || '—'}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {[t.plcType, t.swVersion].filter(Boolean).join(' · ') || '—'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {/* DISPOSITIVOS */}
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
                        if (onEditDevice) {
                          onClose();
                          onEditDevice(d);
                        }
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
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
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
                      {onEditIps && (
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
                      )}
                      {!readOnly && onEditDevice && (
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

          {/* ARMARIOS */}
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
                      className="rounded-xl border border-slate-200 p-3.5 dark:border-[#223042]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {grp.name}
                          </span>
                          <span className="ml-2 text-slate-500 dark:text-slate-400">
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
                                if (onEditDevice) {
                                  onClose();
                                  onEditDevice(m);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                            >
                              <span>{m.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}

          {/* IPs */}
          {activeKind === 'ips' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:text-slate-400 uppercase dark:border-[#223042]">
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
                                if (dev && onEditIps) {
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
                                  if (onEditDevice) {
                                    onClose();
                                    onEditDevice(dev);
                                  }
                                }}
                                className="text-sky-600 hover:underline dark:text-sky-400"
                              >
                                {dev.name}
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                            {data.instMap.get(ip.installationId)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}

          {/* REDES */}
          {activeKind === 'networks' && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:text-slate-400 uppercase dark:border-[#223042]">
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
                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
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
