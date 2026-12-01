import React from 'react';
import { Pencil, Settings2, Table2, X } from 'lucide-react';
import { DEVICE_ROLE_LABELS } from '../../domain/models/catalogs';
import type { Device, Diagram } from '../../domain/models/entities';

export interface AuxTableRowData {
  device: Device;
  groupName?: string;
  localIp: string;
  natIp: string;
  vlanLabel: string;
}

const AVAILABLE_AUX_COLUMNS: Array<{ id: string; label: string }> = [
  { id: 'name', label: 'Equipo' },
  { id: 'role', label: 'Tipo' },
  { id: 'group', label: 'Ubicación' },
  { id: 'localIp', label: 'IP Local' },
  { id: 'natIp', label: 'IP Corp / NAT' },
  { id: 'vlan', label: 'VLAN' },
];

interface DiagramAuxiliaryTableProps {
  installationName: string;
  config: Diagram['auxTableConfig'];
  rows: AuxTableRowData[];
  readOnly: boolean;
  onToggleColumn: (colId: string) => void;
  onEditDevice: (device: Device) => void;
  onEditIps: (device: Device) => void;
  onClose: () => void;
}

export const DiagramAuxiliaryTable: React.FC<DiagramAuxiliaryTableProps> = ({
  installationName,
  config,
  rows,
  readOnly,
  onToggleColumn,
  onEditDevice,
  onEditIps,
  onClose,
}) => {
  const [showColumnPicker, setShowColumnPicker] = React.useState(false);

  if (!config.visible) return null;

  const activeCols = AVAILABLE_AUX_COLUMNS.filter((c) =>
    config.columns.includes(c.id)
  );

  return (
    <div
      data-testid="diagram-auxiliary-table"
      className="pointer-events-auto max-h-72 w-full max-w-xl overflow-auto rounded-xl border-2 border-slate-300 bg-white/95 p-3 shadow-lg backdrop-blur-sm dark:border-slate-700 dark:bg-[#111921]/95"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Table2 className="h-4 w-4 text-emerald-500" />
          <span className="text-xs font-bold text-slate-900 dark:text-white">
            Tabla de direccionamiento — {installationName} ({rows.length})
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setShowColumnPicker((v) => !v)}
            title="Seleccionar columnas visibles"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={onClose}
            title="Ocultar tabla auxiliar"
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showColumnPicker && (
        <div className="mt-2 flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-[11px] dark:border-slate-800">
          {AVAILABLE_AUX_COLUMNS.map((col) => (
            <label
              key={col.id}
              className="inline-flex cursor-pointer items-center gap-1 text-slate-700 dark:text-slate-300"
            >
              <input
                type="checkbox"
                checked={config.columns.includes(col.id)}
                onChange={() => onToggleColumn(col.id)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>{col.label}</span>
            </label>
          ))}
        </div>
      )}

      <table className="mt-2 w-full border-collapse text-left text-[11px]">
        <thead>
          <tr className="border-b border-slate-200 text-[10px] tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
            {activeCols.map((col) => (
              <th key={col.id} className="px-2 py-1 font-semibold">
                {col.label}
              </th>
            ))}
            <th className="px-1 py-1 text-right font-semibold">Ed.</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
          {rows.map((r) => (
            <tr
              key={r.device.id}
              className="hover:bg-slate-50 dark:hover:bg-slate-900/50"
            >
              {activeCols.map((col) => {
                if (col.id === 'name') {
                  return (
                    <td
                      key={col.id}
                      className="px-2 py-1 font-semibold text-slate-900 dark:text-white"
                    >
                      {r.device.name}
                    </td>
                  );
                }
                if (col.id === 'role') {
                  return (
                    <td
                      key={col.id}
                      className="px-2 py-1 text-slate-600 dark:text-slate-300"
                    >
                      {DEVICE_ROLE_LABELS[r.device.role]}
                    </td>
                  );
                }
                if (col.id === 'group') {
                  return (
                    <td
                      key={col.id}
                      className="px-2 py-1 text-slate-500 dark:text-slate-400"
                    >
                      {r.groupName ?? '—'}
                    </td>
                  );
                }
                if (col.id === 'localIp') {
                  return (
                    <td
                      key={col.id}
                      onClick={() => onEditIps(r.device)}
                      className="cursor-pointer px-2 py-1 font-mono text-slate-800 hover:underline dark:text-slate-200"
                    >
                      {r.localIp || '—'}
                    </td>
                  );
                }
                if (col.id === 'natIp') {
                  return (
                    <td
                      key={col.id}
                      onClick={() => onEditIps(r.device)}
                      className="cursor-pointer px-2 py-1 font-mono text-sky-700 hover:underline dark:text-sky-300"
                    >
                      {r.natIp || '—'}
                    </td>
                  );
                }
                return (
                  <td
                    key={col.id}
                    className="px-2 py-1 font-mono text-emerald-700 dark:text-emerald-300"
                  >
                    {r.vlanLabel || '—'}
                  </td>
                );
              })}
              <td className="px-1 py-1 text-right">
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => onEditDevice(r.device)}
                  title="Editar dispositivo"
                  className="rounded p-0.5 text-slate-500 hover:text-emerald-600 dark:text-slate-400"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
