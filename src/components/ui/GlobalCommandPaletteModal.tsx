import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowRight,
  Cable,
  Crosshair,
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

export interface CommandPaletteResultItem {
  id: string;
  kind: 'installation' | 'device' | 'ip' | 'network' | 'cabinet' | 'turbine';
  kindBadge: string;
  title: string;
  subtitle: string;
  primaryRoute: string;
  primaryLabel: string;
  diagramCenterRoute?: string;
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

  const results: CommandPaletteResultItem[] = useMemo(() => {
    if (!snapshot) return [];
    const {
      installations,
      groups,
      devices,
      ipAddresses,
      networks,
      windTurbines,
    } = snapshot;

    const instMap = new Map(installations.map((i) => [i.id, i]));
    const grpMap = new Map(groups.map((g) => [g.id, g]));
    const devMap = new Map(devices.map((d) => [d.id, d]));

    const normQ = normalizeForSearch(query);
    const tokens = normQ.split(/\s+/).filter(Boolean);

    if (tokens.length === 0) {
      return installations
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
        .slice(0, 8)
        .map((inst) => ({
          id: `inst-${inst.id}`,
          kind: 'installation',
          kindBadge: 'Instalación',
          title: `${inst.name}${inst.code ? ` (${inst.code})` : ''}`,
          subtitle: `${INSTALLATION_TYPE_LABELS[inst.type]} · ${inst.location || 'Sin ubicación'}${inst.nominalPowerMw ? ` · ${inst.nominalPowerMw} MW` : ''}`,
          primaryRoute: `/inventario?installationId=${inst.id}`,
          primaryLabel: 'Inventario',
          diagramCenterRoute: `/esquemas?installationId=${inst.id}`,
        }));
    }

    const matchesAllTokens = (haystack: string): boolean => {
      const nh = normalizeForSearch(haystack);
      return tokens.every((tk) => nh.includes(tk));
    };

    const items: CommandPaletteResultItem[] = [];

    for (const ip of ipAddresses) {
      const dev = devMap.get(ip.deviceId);
      const inst = instMap.get(ip.installationId);
      const hay = `${ip.address}/${ip.prefixLength} ${ip.gateway ?? ''} ${ip.vrfScope ?? ''} ${ip.vlanId ? `vlan${ip.vlanId} v${ip.vlanId} ${ip.vlanId}` : ''} ${dev?.name ?? ''} ${inst?.name ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      items.push({
        id: `ip-${ip.id}`,
        kind: 'ip',
        kindBadge: IP_CATEGORY_LABELS[ip.category],
        title: `${ip.address}/${ip.prefixLength}${ip.vrfScope ? ` [${ip.vrfScope}]` : ''}${ip.vlanId ? ` · VLAN ${ip.vlanId}` : ''}`,
        subtitle: `Equipo: ${dev?.name ?? '—'} · Planta: ${inst?.name ?? '—'}${ip.gateway ? ` · GW ${ip.gateway}` : ''}`,
        primaryRoute: `/inventario?installationId=${ip.installationId}&q=${encodeURIComponent(ip.address)}`,
        primaryLabel: 'Ver en Inventario',
        diagramCenterRoute: `/esquemas?installationId=${ip.installationId}&focusDeviceId=${ip.deviceId}`,
      });
      if (items.length >= 36) break;
    }

    for (const dev of devices) {
      if (dev.role === 'device_cluster') continue;
      const inst = instMap.get(dev.installationId);
      const grp = dev.groupId ? grpMap.get(dev.groupId) : undefined;
      const roleLbl = getRoleDisplayLabel(
        dev.role,
        settings?.roleCustomLabels,
        settings?.customDeviceTypes
      );
      const hay = `${dev.name} ${roleLbl} ${dev.vendor} ${dev.model} ${dev.serialNumber} ${grp?.name ?? ''} ${inst?.name ?? ''} ${inst?.code ?? ''} ${dev.notes}`;
      if (!matchesAllTokens(hay)) continue;

      items.push({
        id: `dev-${dev.id}`,
        kind: 'device',
        kindBadge: roleLbl,
        title: `${dev.name}${dev.serialNumber ? ` (S/N: ${dev.serialNumber})` : ''}`,
        subtitle: `Planta: ${inst?.name ?? '—'} · Armario: ${grp?.name ?? 'Sin armario'}${dev.vendor || dev.model ? ` · ${[dev.vendor, dev.model].filter(Boolean).join(' ')}` : ''}`,
        primaryRoute: `/inventario?installationId=${dev.installationId}&q=${encodeURIComponent(dev.name)}`,
        primaryLabel: 'Ver ficha',
        diagramCenterRoute: `/esquemas?installationId=${dev.installationId}&focusDeviceId=${dev.id}`,
      });
      if (items.length >= 48) break;
    }

    for (const inst of installations) {
      const hay = `${inst.name} ${inst.code ?? ''} ${INSTALLATION_TYPE_LABELS[inst.type]} ${inst.location} ${(inst.turbineTechnologists ?? []).join(' ')} ${inst.notes}`;
      if (!matchesAllTokens(hay)) continue;

      items.push({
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

    for (const net of networks) {
      const inst = instMap.get(net.installationId);
      const hay = `${net.name} ${net.cidr} ${net.vlanId ? `vlan ${net.vlanId} v${net.vlanId}` : ''} ${net.vlanTag ?? ''} ${net.zoneOrVrf ?? ''} ${inst?.name ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      items.push({
        id: `net-${net.id}`,
        kind: 'network',
        kindBadge: net.vlanId ? `VLAN ${net.vlanId}` : 'Subred CIDR',
        title: `${net.name} (${net.cidr})`,
        subtitle: `Planta: ${inst?.name ?? '—'}${net.defaultGateway ? ` · GW ${net.defaultGateway}` : ''}`,
        primaryRoute: `/inventario?installationId=${net.installationId}&q=${encodeURIComponent(net.cidr.split('/')[0])}`,
        primaryLabel: 'Ver en Inventario',
        diagramCenterRoute: `/esquemas?installationId=${net.installationId}`,
      });
    }

    for (const grp of groups) {
      const inst = instMap.get(grp.installationId);
      const hay = `${grp.name} ${inst?.name ?? ''} ${grp.notes}`;
      if (!matchesAllTokens(hay)) continue;

      items.push({
        id: `grp-${grp.id}`,
        kind: 'cabinet',
        kindBadge: 'Armario',
        title: grp.name,
        subtitle: `Instalación: ${inst?.name ?? '—'}`,
        primaryRoute: `/inventario?installationId=${grp.installationId}&q=${encodeURIComponent(grp.name)}`,
        primaryLabel: 'Ver equipos',
        diagramCenterRoute: `/esquemas?installationId=${grp.installationId}`,
      });
    }

    for (const tb of windTurbines) {
      const inst = instMap.get(tb.installationId);
      const hay = `${tb.turbineNumber} ${tb.technologist} ${tb.model} ${tb.plcType} ${tb.swVersion} ${tb.avifaunaTechnologist ?? ''} ${tb.chiropteraTechnologist ?? ''} ${inst?.name ?? ''}`;
      if (!matchesAllTokens(hay)) continue;

      items.push({
        id: `tb-${tb.id}`,
        kind: 'turbine',
        kindBadge: 'Aerogenerador',
        title: `${tb.turbineNumber} — ${inst?.name ?? 'Parque Eólico'}`,
        subtitle: `Tecnólogo: ${tb.technologist || '—'}${tb.model ? ` · Modelo ${tb.model}` : ''}${tb.plcType ? ` · PLC ${tb.plcType}` : ''}`,
        primaryRoute: `/aerogeneradores?installationId=${tb.installationId}&q=${encodeURIComponent(tb.turbineNumber)}`,
        primaryLabel: 'Abrir Aero',
      });
      if (items.length >= 65) break;
    }

    return items.slice(0, 45);
  }, [query, settings?.customDeviceTypes, settings?.roleCustomLabels, snapshot]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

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
      className="fixed inset-0 z-[95] flex items-start justify-center bg-slate-950/75 p-4 pt-[8vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Buscador global instantáneo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111921]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <Search className="h-5 w-5 shrink-0 text-emerald-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar IP (10.205…), equipo, nº serie, VLAN, armario, parque o aero (AE14)…"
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
          <kbd className="hidden rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-500 sm:inline-block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-[62vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No se encontraron coincidencias para «{query}» en instalaciones, dispositivos, IPs, VLANs, armarios ni aerogeneradores.
            </div>
          ) : (
            <div className="space-y-1">
              {results.map((item, idx) => {
                const active = idx === selectedIndex;
                return (
                  <div
                    key={item.id}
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
                      <span className="mt-0.5 rounded-lg bg-slate-100 p-1.5 dark:bg-slate-900">
                        {renderKindIcon(item.kind)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-bold text-slate-900 dark:text-white">
                            {item.title}
                          </span>
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.2 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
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
                          onClick={() =>
                            triggerNavigation(item.diagramCenterRoute!)
                          }
                          title="Abrir el esquema de la planta y centrar este elemento"
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
                        >
                          <Crosshair className="h-3 w-3" />
                          <span>Esquema</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => triggerNavigation(item.primaryRoute)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <span>{item.primaryLabel}</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-4 py-2 text-[10.5px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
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
