import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowRight,
  Cable,
  FolderTree,
  Network,
  Search,
  Server,
  Wind,
  X,
} from 'lucide-react';
import {
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORY_LABELS,
} from '../../domain/models/catalogs';
import { db } from '../../storage/db';
import { normalizeForSearch } from '../../utils/sanitize';
import { getRoleDisplayLabel, renderIconBySpec } from './DeviceIconBadge';
import { useAppContext } from '../../app/AppContext';

export type CommandPaletteResultKind =
  | 'installation'
  | 'device'
  | 'ip'
  | 'turbine'
  | 'cabinet'
  | 'network';

export const ALL_COMMAND_PALETTE_KINDS: readonly CommandPaletteResultKind[] = [
  'installation',
  'device',
  'ip',
  'turbine',
  'cabinet',
  'network',
];

const KIND_CHECKBOX_LABELS: Record<CommandPaletteResultKind, string> = {
  installation: 'Instalaciones',
  device: 'Dispositivos',
  ip: 'IPs',
  turbine: 'Aeros',
  cabinet: 'Armarios',
  network: 'Redes / VLANs',
};

const KIND_SECTION_TITLES: Record<CommandPaletteResultKind, string> = {
  installation: 'Instalaciones',
  device: 'Dispositivos',
  ip: 'Direcciones IP / NAT',
  turbine: 'Aerogeneradores',
  cabinet: 'Armarios / Ubicaciones',
  network: 'Subredes CIDR / VLANs',
};

export interface CommandPaletteResultItem {
  id: string;
  kind: CommandPaletteResultKind;
  kindBadge: string;
  title: string;
  subtitle: string;
  primaryRoute: string;
  primaryLabel: string;
  diagramCenterRoute?: string;
}

/**
 * Función pura exportada para pruebas automatizadas: ordena siempre los resultados del Buscador General
 * en el orden jerárquico estricto:
 * 1º Instalaciones -> 2º Dispositivos -> 3º IPs -> 4º Aerogeneradores -> 5º Armarios -> 6º Redes/VLANs,
 * respetando los filtros de checkbox activos.
 */
export function buildOrderedCommandPaletteResults(params: {
  query: string;
  enabledKinds: ReadonlySet<CommandPaletteResultKind>;
  installations: Array<{
    id: string;
    name: string;
    code?: string;
    type: keyof typeof INSTALLATION_TYPE_LABELS;
    location: string;
    nominalPowerMw?: number;
    turbineTechnologists?: string[];
    notes?: string;
  }>;
  devices: Array<{
    id: string;
    installationId: string;
    groupId?: string;
    name: string;
    role: string;
    vendor: string;
    model?: string;
    serialNumber?: string;
    notes?: string;
  }>;
  ipAddresses: Array<{
    id: string;
    installationId: string;
    deviceId: string;
    address: string;
    prefixLength: number;
    category: keyof typeof IP_CATEGORY_LABELS;
    gateway?: string;
    vrfScope?: string;
    vlanId?: number;
  }>;
  windTurbines: Array<{
    id: string;
    installationId: string;
    turbineNumber: string;
    technologist: string;
    model?: string;
    plcType?: string;
    swVersion?: string;
    avifaunaTechnologist?: string;
    chiropteraTechnologist?: string;
  }>;
  groups: Array<{
    id: string;
    installationId: string;
    name: string;
    notes?: string;
  }>;
  networks: Array<{
    id: string;
    installationId: string;
    name: string;
    cidr: string;
    vlanId?: number;
    vlanTag?: string;
    zoneOrVrf?: string;
    defaultGateway?: string;
  }>;
  resolveRoleLabel: (role: string) => string;
}): CommandPaletteResultItem[] {
  const {
    query,
    enabledKinds,
    installations,
    devices,
    ipAddresses,
    windTurbines,
    groups,
    networks,
    resolveRoleLabel,
  } = params;

  if (enabledKinds.size === 0) return [];

  const instMap = new Map(installations.map((i) => [i.id, i]));
  const grpMap = new Map(groups.map((g) => [g.id, g]));
  const devMap = new Map(devices.map((d) => [d.id, d]));

  const normQ = normalizeForSearch(query);
  const tokens = normQ.split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    const quick: CommandPaletteResultItem[] = [];
    if (enabledKinds.has('installation')) {
      for (const inst of installations
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
        .slice(0, 8)) {
        quick.push({
          id: `inst-${inst.id}`,
          kind: 'installation',
          kindBadge: 'Instalación',
          title: `${inst.name}${inst.code ? ` (${inst.code})` : ''}`,
          subtitle: `${INSTALLATION_TYPE_LABELS[inst.type]} · ${inst.location || 'Sin ubicación'}${inst.nominalPowerMw ? ` · ${inst.nominalPowerMw} MW` : ''}`,
          primaryRoute: `/instalaciones?q=${encodeURIComponent(inst.name)}`,
          primaryLabel: 'Ver Planta',
          diagramCenterRoute: `/esquemas?installationId=${inst.id}`,
        });
      }
    }
    if (quick.length < 8 && enabledKinds.has('device')) {
      for (const dev of devices
        .filter((d) => d.role !== 'device_cluster')
        .slice(0, 8 - quick.length)) {
        const inst = instMap.get(dev.installationId);
        const grp = dev.groupId ? grpMap.get(dev.groupId) : undefined;
        const roleLbl = resolveRoleLabel(dev.role);
        quick.push({
          id: `dev-${dev.id}`,
          kind: 'device',
          kindBadge: roleLbl,
          title: dev.name,
          subtitle: `Planta: ${inst?.name ?? '—'} · Armario: ${grp?.name ?? 'Sin armario'}`,
          primaryRoute: `/inventario?installationId=${dev.installationId}&q=${encodeURIComponent(dev.name)}`,
          primaryLabel: 'Ver ficha',
          diagramCenterRoute: `/esquemas?installationId=${dev.installationId}&focusDeviceId=${dev.id}`,
        });
      }
    }
    return quick;
  }

  const matchesAllTokens = (haystack: string): boolean => {
    const nh = normalizeForSearch(haystack);
    return tokens.every((tk) => nh.includes(tk));
  };

  const out: CommandPaletteResultItem[] = [];

  // 1º INSTALACIONES (Prioridad #1 cuando coincide el nombre, siglas o datos de la instalación!)
  if (enabledKinds.has('installation')) {
    const matchedInsts = installations
      .filter((inst) => {
        const hay = `${inst.name} ${inst.code ?? ''} ${INSTALLATION_TYPE_LABELS[inst.type]} ${inst.location} ${(inst.turbineTechnologists ?? []).join(' ')} ${inst.notes ?? ''}`;
        return matchesAllTokens(hay);
      })
      .sort((a, b) => {
        const aExact = normalizeForSearch(a.name).startsWith(normQ) ? 0 : 1;
        const bExact = normalizeForSearch(b.name).startsWith(normQ) ? 0 : 1;
        return (
          aExact - bExact ||
          a.name.localeCompare(b.name, 'es', { numeric: true })
        );
      });

    for (const inst of matchedInsts.slice(0, 12)) {
      out.push({
        id: `inst-${inst.id}`,
        kind: 'installation',
        kindBadge: INSTALLATION_TYPE_LABELS[inst.type],
        title: `${inst.name}${inst.code ? ` (${inst.code})` : ''}`,
        subtitle: `${inst.location || 'Sin ubicación'}${inst.nominalPowerMw ? ` · ${inst.nominalPowerMw} MW` : ''}`,
        primaryRoute: `/instalaciones?q=${encodeURIComponent(inst.name)}`,
        primaryLabel: 'Ver Planta',
        diagramCenterRoute: `/esquemas?installationId=${inst.id}`,
      });
    }
  }

  // 2º DISPOSITIVOS (Prioridad #2)
  if (enabledKinds.has('device')) {
    let devAdded = 0;
    for (const dev of devices) {
      if (dev.role === 'device_cluster') continue;
      const inst = instMap.get(dev.installationId);
      const grp = dev.groupId ? grpMap.get(dev.groupId) : undefined;
      const roleLbl = resolveRoleLabel(dev.role);
      const hay = `${dev.name} ${roleLbl} ${dev.vendor} ${dev.model ?? ''} ${dev.serialNumber ?? ''} ${grp?.name ?? ''} ${inst?.name ?? ''} ${inst?.code ?? ''} ${dev.notes ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      out.push({
        id: `dev-${dev.id}`,
        kind: 'device',
        kindBadge: roleLbl,
        title: `${dev.name}${dev.serialNumber ? ` (S/N: ${dev.serialNumber})` : ''}`,
        subtitle: `Planta: ${inst?.name ?? '—'} · Armario: ${grp?.name ?? 'Sin armario'}${dev.vendor || dev.model ? ` · ${[dev.vendor, dev.model].filter(Boolean).join(' ')}` : ''}`,
        primaryRoute: `/inventario?installationId=${dev.installationId}&q=${encodeURIComponent(dev.name)}`,
        primaryLabel: 'Ver ficha',
        diagramCenterRoute: `/esquemas?installationId=${dev.installationId}&focusDeviceId=${dev.id}`,
      });
      devAdded += 1;
      if (devAdded >= 16) break;
    }
  }

  // 3º DIRECCIONES IPv4 (Prioridad #3)
  if (enabledKinds.has('ip')) {
    let ipAdded = 0;
    for (const ip of ipAddresses) {
      const dev = devMap.get(ip.deviceId);
      const inst = instMap.get(ip.installationId);
      const hay = `${ip.address}/${ip.prefixLength} ${ip.gateway ?? ''} ${ip.vrfScope ?? ''} ${ip.vlanId ? `vlan${ip.vlanId} v${ip.vlanId} ${ip.vlanId}` : ''} ${dev?.name ?? ''} ${inst?.name ?? ''} ${inst?.code ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      out.push({
        id: `ip-${ip.id}`,
        kind: 'ip',
        kindBadge: IP_CATEGORY_LABELS[ip.category],
        title: `${ip.address}/${ip.prefixLength}${ip.vrfScope ? ` [${ip.vrfScope}]` : ''}${ip.vlanId ? ` · VLAN ${ip.vlanId}` : ''}`,
        subtitle: `Equipo: ${dev?.name ?? '—'} · Planta: ${inst?.name ?? '—'}${ip.gateway ? ` · GW ${ip.gateway}` : ''}`,
        primaryRoute: `/inventario?installationId=${ip.installationId}&q=${encodeURIComponent(ip.address)}`,
        primaryLabel: 'Ver en Inventario',
        diagramCenterRoute: `/esquemas?installationId=${ip.installationId}&focusDeviceId=${ip.deviceId}`,
      });
      ipAdded += 1;
      if (ipAdded >= 16) break;
    }
  }

  // 4º AEROGENERADORES (Resto: Aeros)
  if (enabledKinds.has('turbine')) {
    let tbAdded = 0;
    for (const tb of windTurbines) {
      const inst = instMap.get(tb.installationId);
      const hay = `${tb.turbineNumber} ${tb.technologist} ${tb.model ?? ''} ${tb.plcType ?? ''} ${tb.swVersion ?? ''} ${tb.avifaunaTechnologist ?? ''} ${tb.chiropteraTechnologist ?? ''} ${inst?.name ?? ''} ${inst?.code ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      out.push({
        id: `tb-${tb.id}`,
        kind: 'turbine',
        kindBadge: 'Aerogenerador',
        title: `${tb.turbineNumber} — ${inst?.name ?? 'Parque Eólico'}`,
        subtitle: `Tecnólogo: ${tb.technologist || '—'}${tb.model ? ` · Modelo ${tb.model}` : ''}${tb.plcType ? ` · PLC ${tb.plcType}` : ''}`,
        primaryRoute: `/aerogeneradores?installationId=${tb.installationId}&q=${encodeURIComponent(tb.turbineNumber)}`,
        primaryLabel: 'Abrir Aero',
      });
      tbAdded += 1;
      if (tbAdded >= 12) break;
    }
  }

  // 5º ARMARIOS / UBICACIONES
  if (enabledKinds.has('cabinet')) {
    let grpAdded = 0;
    for (const grp of groups) {
      const inst = instMap.get(grp.installationId);
      const hay = `${grp.name} ${inst?.name ?? ''} ${inst?.code ?? ''} ${grp.notes ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      out.push({
        id: `grp-${grp.id}`,
        kind: 'cabinet',
        kindBadge: 'Armario',
        title: grp.name,
        subtitle: `Instalación: ${inst?.name ?? '—'}`,
        primaryRoute: `/inventario?installationId=${grp.installationId}&q=${encodeURIComponent(grp.name)}`,
        primaryLabel: 'Ver equipos',
        diagramCenterRoute: `/esquemas?installationId=${grp.installationId}`,
      });
      grpAdded += 1;
      if (grpAdded >= 10) break;
    }
  }

  // 6º SUBREDES CIDR Y VLANs
  if (enabledKinds.has('network')) {
    let netAdded = 0;
    for (const net of networks) {
      const inst = instMap.get(net.installationId);
      const hay = `${net.name} ${net.cidr} ${net.vlanId ? `vlan ${net.vlanId} v${net.vlanId}` : ''} ${net.vlanTag ?? ''} ${net.zoneOrVrf ?? ''} ${inst?.name ?? ''} ${inst?.code ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      out.push({
        id: `net-${net.id}`,
        kind: 'network',
        kindBadge: net.vlanId ? `VLAN ${net.vlanId}` : 'Subred CIDR',
        title: `${net.name} (${net.cidr})`,
        subtitle: `Planta: ${inst?.name ?? '—'}${net.defaultGateway ? ` · GW ${net.defaultGateway}` : ''}`,
        primaryRoute: `/inventario?installationId=${net.installationId}&q=${encodeURIComponent(net.cidr.split('/')[0])}`,
        primaryLabel: 'Ver en Inventario',
        diagramCenterRoute: `/esquemas?installationId=${net.installationId}`,
      });
      netAdded += 1;
      if (netAdded >= 10) break;
    }
  }

  return out;
}

interface GlobalCommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
}

export const GlobalCommandPaletteModal: React.FC<
  GlobalCommandPaletteModalProps
> = ({ open, onClose }) => {
  const { settings } = useAppContext();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [enabledKinds, setEnabledKinds] = useState<
    Set<CommandPaletteResultKind>
  >(() => new Set(ALL_COMMAND_PALETTE_KINDS));

  const snapshot = useLiveQuery(
    async () => {
      if (!open) return null;
      const [
        installations,
        groups,
        devices,
        ipAddresses,
        networks,
        windTurbines,
      ] = await Promise.all([
        db.installations.toArray(),
        db.groups.toArray(),
        db.devices.toArray(),
        db.ipAddresses.toArray(),
        db.networks.toArray(),
        db.windTurbines.toArray(),
      ]);
      return {
        installations,
        groups,
        devices,
        ipAddresses,
        networks,
        windTurbines,
      };
    },
    [open],
    null
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [open]);

  const allChecked = enabledKinds.size === ALL_COMMAND_PALETTE_KINDS.length;

  const handleToggleAllKinds = () => {
    if (allChecked) {
      // Si desmarca "Todo", dejamos al menos Instalaciones activo o vacío según quiera marcar luego
      setEnabledKinds(new Set());
    } else {
      setEnabledKinds(new Set(ALL_COMMAND_PALETTE_KINDS));
    }
    inputRef.current?.focus();
  };

  const handleToggleSingleKind = (kind: CommandPaletteResultKind) => {
    setEnabledKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
    inputRef.current?.focus();
  };

  const results: CommandPaletteResultItem[] = useMemo(() => {
    if (!snapshot) return [];
    return buildOrderedCommandPaletteResults({
      query,
      enabledKinds,
      installations: snapshot.installations,
      devices: snapshot.devices,
      ipAddresses: snapshot.ipAddresses,
      windTurbines: snapshot.windTurbines,
      groups: snapshot.groups,
      networks: snapshot.networks,
      resolveRoleLabel: (r) =>
        getRoleDisplayLabel(
          r,
          settings?.roleCustomLabels,
          settings?.customDeviceTypes
        ),
    });
  }, [
    enabledKinds,
    query,
    settings?.customDeviceTypes,
    settings?.roleCustomLabels,
    snapshot,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, enabledKinds]);

  if (!open) return null;

  const triggerNavigation = (route: string) => {
    onClose();
    navigate(route);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        results.length > 0 ? (prev + 1) % results.length : 0
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : 0
      );
      return;
    }
    if (e.key === 'Enter' && results[selectedIndex]) {
      e.preventDefault();
      const target = results[selectedIndex];
      if ((e.shiftKey || e.ctrlKey || e.metaKey) && target.diagramCenterRoute) {
        triggerNavigation(target.diagramCenterRoute);
      } else {
        triggerNavigation(target.primaryRoute);
      }
    }
  };

  const renderKindIcon = (kind: CommandPaletteResultItem['kind']) => {
    switch (kind) {
      case 'installation':
        return <Wind className="h-4 w-4 text-emerald-500" />;
      case 'device':
        return <Server className="h-4 w-4 text-sky-500" />;
      case 'ip':
        return <Cable className="h-4 w-4 text-amber-500" />;
      case 'network':
        return <Network className="h-4 w-4 text-indigo-500" />;
      case 'cabinet':
        return <FolderTree className="h-4 w-4 text-purple-500" />;
      case 'turbine':
        return (
          <span className="text-teal-500">
            {renderIconBySpec('wind_turbine', 'h-4 w-4')}
          </span>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-start justify-center bg-slate-950/75 p-4 pt-[7vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Buscador general instantáneo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#2a3a4e] dark:bg-[#121a24]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Caja de texto principal */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-[#223042]">
          <Search className="h-5 w-5 shrink-0 text-emerald-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar instalación, dispositivo, IP (10.205…), nº serie, aero (AE14), armario o VLAN…"
            className="min-w-0 flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 sm:inline-block dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-400">
            ESC
          </kbd>
        </div>

        {/* Barra de filtros mediante checks (Todo, Instalaciones, Dispositivos, IPs, Aeros, Armarios, Redes/VLANs) */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-2.5 text-[11px] dark:border-[#223042] dark:bg-[#182230]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-800 transition hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-100">
            <input
              type="checkbox"
              checked={allChecked}
              onChange={handleToggleAllKinds}
              className="h-3.5 w-3.5 rounded text-emerald-500"
            />
            <span>Todo</span>
          </label>

          {ALL_COMMAND_PALETTE_KINDS.map((kindKey) => {
            const isChecked = enabledKinds.has(kindKey);
            return (
              <label
                key={kindKey}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
                  isChecked
                    ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-900 dark:text-emerald-300'
                    : 'border-slate-200 bg-white/80 text-slate-500 hover:border-slate-300 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-400'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => handleToggleSingleKind(kindKey)}
                  className="h-3.5 w-3.5 rounded text-emerald-500"
                />
                <span>{KIND_CHECKBOX_LABELS[kindKey]}</span>
              </label>
            );
          })}
        </div>

        {/* Lista de resultados ordenados: 1º Instalaciones -> 2º Dispositivos -> 3º IPs -> 4º Resto */}
        <div className="max-h-[58vh] overflow-y-auto p-2">
          {enabledKinds.size === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Marca al menos una casilla de filtro arriba (Todo, Instalaciones, Dispositivos, IPs, Aeros…) para mostrar resultados.
            </div>
          ) : results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No se encontraron coincidencias para «{query}» en los filtros seleccionados.
            </div>
          ) : (
            <div className="space-y-1">
              {results.map((item, idx) => {
                const active = idx === selectedIndex;
                const prevKind = idx > 0 ? results[idx - 1].kind : null;
                const showGroupHeader = item.kind !== prevKind;

                return (
                  <React.Fragment key={item.id}>
                    {showGroupHeader && (
                      <div className="px-2.5 pt-2 pb-1 text-[10px] font-extrabold tracking-wider text-slate-400 uppercase dark:text-slate-500 dark:text-slate-400">
                        {KIND_SECTION_TITLES[item.kind]}
                      </div>
                    )}
                    <div
                      onMouseEnter={() => setSelectedIndex(idx)}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition ${
                        active
                          ? 'bg-emerald-500/15 ring-1 ring-emerald-500/35'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => triggerNavigation(item.primaryRoute)}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                      >
                        <span className="mt-0.5 rounded-lg bg-slate-100 p-1.5 dark:bg-[#182230]">
                          {renderKindIcon(item.kind)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-bold text-slate-900 dark:text-white">
                              {item.title}
                            </span>
                            <span className="rounded bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-bold text-slate-700 dark:bg-[#212e40] dark:text-slate-300">
                              {item.kindBadge}
                            </span>
                          </div>
                          <span className="mt-0.5 block truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </span>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.diagramCenterRoute && (
                          <button
                            type="button"
                            aria-label="Abrir en Esquemas"
                            onClick={() =>
                              triggerNavigation(item.diagramCenterRoute!)
                            }
                            title="Abrir el esquema de la planta y centrar este elemento"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 transition hover:bg-emerald-500/25 dark:text-emerald-300"
                          >
                            <Network className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => triggerNavigation(item.primaryRoute)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-slate-400 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                        >
                          <span>{item.primaryLabel}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-4 py-2 text-[10.5px] text-slate-500 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-400">
          <span>
            <strong>↑↓</strong> navegar · <strong>Enter</strong> abrir ficha ·{' '}
            <strong>Shift + Enter</strong> centrar en Esquema
          </span>
          <span>Atajo global: Ctrl + K</span>
        </div>
      </div>
    </div>
  );
};
