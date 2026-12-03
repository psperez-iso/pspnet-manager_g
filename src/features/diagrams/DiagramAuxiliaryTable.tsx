import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Download,
  Maximize2,
  Minimize2,
  Pencil,
  Settings2,
  Table2,
  X,
} from 'lucide-react';
import {
  DEFAULT_AUX_TABLE_COLUMNS,
  DEVICE_ROLE_LABELS,
} from '../../domain/models/catalogs';
import type { Device, Diagram } from '../../domain/models/entities';

export interface AuxTableRowData {
  device: Device;
  groupName?: string;
  natIp: string;
  gateway: string;
  localIp: string;
  vlanLabel: string;
}

const AVAILABLE_AUX_COLUMNS: Array<{ id: string; label: string }> = [
  { id: 'name', label: 'Equipo' },
  { id: 'natIp', label: 'IP CORP / NAT' },
  { id: 'gateway', label: 'Gateway' },
  { id: 'localIp', label: 'IP LOCAL' },
  { id: 'vlan', label: 'VLAN' },
  { id: 'role', label: 'Tipo' },
  { id: 'group', label: 'Ubicación' },
];

interface DiagramAuxiliaryTableProps {
  installationName: string;
  config: Diagram['auxTableConfig'];
  rows: AuxTableRowData[];
  readOnly: boolean;
  onUpdateConfig: (patch: Partial<Diagram['auxTableConfig']>) => void;
  onEditDevice: (device: Device) => void;
  onEditIps: (device: Device) => void;
  onClose: () => void;
}

export const DiagramAuxiliaryTable: React.FC<DiagramAuxiliaryTableProps> = ({
  installationName,
  config,
  rows,
  readOnly,
  onUpdateConfig,
  onEditDevice,
  onEditIps,
  onClose,
}) => {
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [expandedMode, setExpandedMode] = useState(false);

  if (!config.visible) return null;

  // Respetar el orden exacto de columnas activas, asegurando las 4 por defecto si procede de una versión antigua
  const effectiveColumnIds =
    config.columns && config.columns.length > 0
      ? config.columns
      : DEFAULT_AUX_TABLE_COLUMNS;

  const activeCols = effectiveColumnIds
    .map((colId) => AVAILABLE_AUX_COLUMNS.find((c) => c.id === colId))
    .filter((c): c is { id: string; label: string } => Boolean(c));

  const handleToggleColumn = (colId: string) => {
    const exists = effectiveColumnIds.includes(colId);
    let nextCols: string[];
    if (exists) {
      if (effectiveColumnIds.length <= 1) return;
      nextCols = effectiveColumnIds.filter((c) => c !== colId);
    } else {
      // Insertar respetando el orden maestro AVAILABLE_AUX_COLUMNS
      const nextSet = new Set([...effectiveColumnIds, colId]);
      nextCols = AVAILABLE_AUX_COLUMNS.filter((c) => nextSet.has(c.id)).map(
        (c) => c.id
      );
    }
    onUpdateConfig({ columns: nextCols });
  };

  const handleExportExcel = () => {
    const exportRows = rows.map((r) => {
      const record: Record<string, string> = {};
      for (const col of activeCols) {
        switch (col.id) {
          case 'name':
            record[col.label] = r.device.name;
            break;
          case 'natIp':
            record[col.label] = r.natIp || '';
            break;
          case 'gateway':
            record[col.label] = r.gateway || '';
            break;
          case 'localIp':
            record[col.label] = r.localIp || '';
            break;
          case 'vlan':
            record[col.label] = r.vlanLabel || '';
            break;
          case 'role':
            record[col.label] = (DEVICE_ROLE_LABELS as Record<string, string>)[r.device.role] ?? r.device.role;
            break;
          case 'group':
            record[col.label] = r.groupName ?? '';
            break;
          default:
            break;
        }
      }
      return record;
    });

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    const safeSheetName = installationName.slice(0, 28) || 'Direccionamiento';
    XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName);

    const safeFileName = installationName
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 40);
    XLSX.writeFile(workbook, `Direccionamiento_${safeFileName || 'Planta'}.xlsx`);
  };

  const boxWidth = expandedMode ? 880 : config.width ?? 640;
  const boxHeight = expandedMode ? 440 : config.height ?? 275;

  return (
    <div
      data-testid="diagram-auxiliary-table"
      style={{
        width: `${boxWidth}px`,
        height: `${boxHeight}px`,
        minWidth: '380px',
        minHeight: '170px',
        maxWidth: '92vw',
        maxHeight: '62vh',
        resize: 'both',
      }}
      className="pointer-events-auto flex flex-col overflow-hidden rounded-2xl border-2 border-slate-300 bg-white/95 p-3 shadow-2xl backdrop-blur-sm dark:border-slate-700 dark:bg-[#111921]/95"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Table2 className="h-4 w-4 text-emerald-500" />
          <span className="text-xs font-bold text-slate-900 dark:text-white">
            Tabla de direccionamiento — {installationName} ({rows.length})
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleExportExcel}
            title="Descargar tabla marcada en Excel (.xlsx)"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Download className="h-3 w-3" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            disabled={readOnly}
            onClick={() => setShowColumnPicker((v) => !v)}
            title="Elegir columnas visibles"
            className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setExpandedMode((v) => !v)}
            title={expandedMode ? 'Reducir tabla' : 'Agrandar tabla'}
            className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {expandedMode ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            disabled={readOnly}
            onClick={onClose}
            title="Ocultar tabla auxiliar"
            className="rounded p-1 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showColumnPicker && (
        <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 text-[11px] dark:border-slate-800">
          <div className="flex flex-wrap gap-2.5">
            {AVAILABLE_AUX_COLUMNS.map((col) => (
              <label
                key={col.id}
                className="inline-flex cursor-pointer items-center gap-1 text-slate-700 dark:text-slate-300"
              >
                <input
                  type="checkbox"
                  checked={effectiveColumnIds.includes(col.id)}
                  onChange={() => handleToggleColumn(col.id)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
                />
                <span>{col.label}</span>
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateConfig({ columns: [...DEFAULT_AUX_TABLE_COLUMNS] })
            }
            className="text-[10px] font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Orden por defecto
          </button>
        </div>
      )}

      <div className="mt-2 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-[11px]">
          <thead className="sticky top-0 bg-white dark:bg-[#111921]">
            <tr className="border-b border-slate-200 text-[10px] tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
              {activeCols.map((col) => (
                <th key={col.id} className="px-2 py-1.5 font-semibold">
                  {col.label}
                </th>
              ))}
              <th className="px-1 py-1.5 text-right font-semibold">Ed.</th>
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
                        className="px-2 py-1.5 font-semibold text-slate-900 dark:text-white"
                      >
                        {r.device.name}
                      </td>
                    );
                  }
                  if (col.id === 'natIp') {
                    return (
                      <td
                        key={col.id}
                        onClick={() => onEditIps(r.device)}
                        className="cursor-pointer px-2 py-1.5 font-mono text-sky-700 hover:underline dark:text-sky-300"
                      >
                        {r.natIp || '—'}
                      </td>
                    );
                  }
                  if (col.id === 'gateway') {
                    return (
                      <td
                        key={col.id}
                        onClick={() => onEditIps(r.device)}
                        className="cursor-pointer px-2 py-1.5 font-mono text-slate-700 hover:underline dark:text-slate-300"
                      >
                        {r.gateway || '—'}
                      </td>
                    );
                  }
                  if (col.id === 'localIp') {
                    return (
                      <td
                        key={col.id}
                        onClick={() => onEditIps(r.device)}
                        className="cursor-pointer px-2 py-1.5 font-mono text-slate-800 hover:underline dark:text-slate-200"
                      >
                        {r.localIp || '—'}
                      </td>
                    );
                  }
                  if (col.id === 'role') {
                    return (
                      <td
                        key={col.id}
                        className="px-2 py-1.5 text-slate-600 dark:text-slate-300"
                      >
                        {(DEVICE_ROLE_LABELS as Record<string, string>)[r.device.role] ?? r.device.role}
                      </td>
                    );
                  }
                  if (col.id === 'group') {
                    return (
                      <td
                        key={col.id}
                        className="px-2 py-1.5 text-slate-500 dark:text-slate-400"
                      >
                        {r.groupName ?? '—'}
                      </td>
                    );
                  }
                  return (
                    <td
                      key={col.id}
                      className="px-2 py-1.5 font-mono text-emerald-700 dark:text-emerald-300"
                    >
                      {r.vlanLabel || '—'}
                    </td>
                  );
                })}
                <td className="px-1 py-1.5 text-right">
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

      <div className="mt-1 flex shrink-0 justify-between text-[10px] text-slate-400">
        <span>Haz clic en cualquier IP o Gateway para editarlo</span>
        <span>Arrastra la esquina inferior derecha para cambiar el tamaño ↘</span>
      </div>
    </div>
  );
};
