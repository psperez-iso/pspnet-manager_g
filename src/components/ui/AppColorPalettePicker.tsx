import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../storage/db';

const SYSTEM_TOPOLOGY_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#10b981', label: 'Línea Red Ethernet' },
  { hex: '#ec4899', label: 'Línea Fibra Óptica' },
  { hex: '#3b82f6', label: 'Línea NAT / Corp' },
  { hex: '#94a3b8', label: 'Línea Serie / No-Red' },
  { hex: '#eab308', label: 'Subred Local 192.168' },
  { hex: '#22c55e', label: 'Subred ENEL 10.205' },
  { hex: '#f59e0b', label: 'Aviso Sugerido' },
  { hex: '#a855f7', label: 'Armario / Pendiente' },
];

export function useAppUsedColors(): Array<{ hex: string; label: string }> {
  const dynamicPalette = useLiveQuery(
    async () => {
      const [settings, networks, diagrams, devices] = await Promise.all([
        db.appSettings.get('global'),
        db.networks.toArray(),
        db.diagrams.toArray(),
        db.devices.toArray(),
      ]);

      const map = new Map<string, string>();
      for (const item of SYSTEM_TOPOLOGY_COLORS) {
        map.set(item.hex.toLowerCase(), item.label);
      }

      for (const rule of settings?.subnetColorRules ?? []) {
        if (rule.colorHex) {
          map.set(rule.colorHex.toLowerCase(), `Regla ${rule.cidr}`);
        }
      }

      for (const [, col] of Object.entries(settings?.roleTextColors ?? {})) {
        if (col) map.set(col.toLowerCase(), 'Color de rol');
      }

      for (const [, col] of Object.entries(
        settings?.installationTypeColors ?? {}
      )) {
        if (col) map.set(col.toLowerCase(), 'Color de tipología');
      }

      if (settings?.clusterBoxColorHex) {
        map.set(
          settings.clusterBoxColorHex.toLowerCase(),
          'Color de agrupación'
        );
      }

      for (const net of networks) {
        if (net.colorOverride) {
          map.set(net.colorOverride.toLowerCase(), `Red ${net.name}`);
        }
      }

      for (const diag of diagrams) {
        for (const bus of diag.busSegments) {
          if (bus.color) {
            map.set(bus.color.toLowerCase(), bus.label);
          }
        }
      }

      for (const dev of devices) {
        if (dev.textColorOverride) {
          map.set(dev.textColorOverride.toLowerCase(), dev.name);
        }
      }

      return Array.from(map.entries()).map(([hex, label]) => ({ hex, label }));
    },
    [],
    SYSTEM_TOPOLOGY_COLORS
  );

  return dynamicPalette;
}

interface AppColorPalettePickerProps {
  value: string;
  onChange: (nextHex: string) => void;
  disabled?: boolean;
  allowClear?: boolean;
  onClear?: () => void;
  compact?: boolean;
}

export const AppColorPalettePicker: React.FC<AppColorPalettePickerProps> = ({
  value,
  onChange,
  disabled = false,
  allowClear = false,
  onClear,
  compact = false,
}) => {
  const usedColors = useAppUsedColors();
  const effectiveHex = /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#10b981';

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          disabled={disabled}
          value={effectiveHex}
          onChange={(e) => onChange(e.target.value)}
          className="h-7 w-10 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5 dark:border-[#2a3a4e]"
        />
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {value || 'Por defecto'}
        </span>
        {allowClear && value && onClear && (
          <button
            type="button"
            disabled={disabled}
            onClick={onClear}
            className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 underline hover:text-slate-800 dark:hover:text-slate-200"
          >
            Restablecer
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {!compact && (
          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            En uso en la app:
          </span>
        )}
        {usedColors.map((item) => (
          <button
            key={item.hex}
            type="button"
            disabled={disabled}
            onClick={() => onChange(item.hex)}
            title={`${item.label} (${item.hex})`}
            style={{ backgroundColor: item.hex }}
            className={`h-4 w-4 rounded-full border transition hover:scale-110 ${
              value.toLowerCase() === item.hex.toLowerCase()
                ? 'border-white ring-2 ring-emerald-500'
                : 'border-black/20'
            }`}
          />
        ))}
      </div>
    </div>
  );
};
