import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { FileSpreadsheet, FileText, X } from 'lucide-react';
import { DEVICE_ROLE_LABELS } from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';
import {
  deviceRepository,
  type DeviceListItem,
} from '../../storage/repositories/deviceRepository';
import { db } from '../../storage/db';
import { getSpainFileTimestamp } from '../../utils/sanitize';

type ExportScope = 'current_filtered' | 'single_installation' | 'all_inventory';

interface ExportColumnOption {
  id: string;
  label: string;
}

const EXPORT_COLUMNS: ExportColumnOption[] = [
  { id: 'installation', label: 'Instalación' },
  { id: 'group', label: 'Armario / Ubicación' },
  { id: 'name', label: 'Dispositivo' },
  { id: 'role', label: 'Tipo / Rol' },
  { id: 'vendor', label: 'Proveedor' },
  { id: 'model', label: 'Modelo' },
  { id: 'serial', label: 'Nº Serie' },
  { id: 'natIp', label: 'IP Corp / NAT' },
  { id: 'gateway', label: 'Gateway' },
  { id: 'localIp', label: 'IP Local' },
  { id: 'vlan', label: 'VLAN' },
  { id: 'ports', label: 'Puertos / Interfaces' },
  { id: 'notes', label: 'Observaciones' },
];

interface InventoryExportModalProps {
  open: boolean;
  installations: Installation[];
  currentFilteredItems: DeviceListItem[];
  defaultInstallationId?: string;
  onClose: () => void;
}

export const InventoryExportModal: React.FC<InventoryExportModalProps> = ({
  open,
  installations,
  currentFilteredItems,
  defaultInstallationId,
  onClose,
}) => {
  const [scope, setScope] = useState<ExportScope>('current_filtered');
  const [targetInstId, setTargetInstId] = useState<string>(
    defaultInstallationId && defaultInstallationId !== 'all'
      ? defaultInstallationId
      : installations[0]?.id ?? ''
  );
  const [selectedCols, setSelectedCols] = useState<string[]>([
    'installation',
    'group',
    'name',
    'role',
    'vendor',
    'natIp',
    'gateway',
    'localIp',
    'vlan',
    'ports',
  ]);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const toggleCol = (colId: string) => {
    if (selectedCols.includes(colId)) {
      if (selectedCols.length <= 1) return;
      setSelectedCols(selectedCols.filter((c) => c !== colId));
    } else {
      const nextSet = new Set([...selectedCols, colId]);
      setSelectedCols(
        EXPORT_COLUMNS.filter((c) => nextSet.has(c.id)).map((c) => c.id)
      );
    }
  };

  const resolveRowsToExport = async () => {
    let baseItems: DeviceListItem[];
    if (scope === 'current_filtered') {
      baseItems = currentFilteredItems;
    } else if (scope === 'single_installation') {
      baseItems = await deviceRepository.search({
        installationId: targetInstId,
        visibility: 'all',
      });
    } else {
      baseItems = await deviceRepository.search({
        installationId: 'all',
        visibility: 'all',
      });
    }

    const [allIps, allIfaces] = await Promise.all([
      db.ipAddresses.toArray(),
      db.interfaces.toArray(),
    ]);

    const ipsByDev = new Map<string, typeof allIps>();
    for (const ip of allIps) {
      const l = ipsByDev.get(ip.deviceId) ?? [];
      l.push(ip);
      ipsByDev.set(ip.deviceId, l);
    }

    const ifacesByDev = new Map<string, string[]>();
    for (const iface of allIfaces) {
      const l = ifacesByDev.get(iface.deviceId) ?? [];
      l.push(iface.name);
      ifacesByDev.set(iface.deviceId, l);
    }

    // Ordenar limpiamente por Instalación -> Armario -> Nombre
    const sorted = [...baseItems].sort(
      (a, b) =>
        a.installationName.localeCompare(b.installationName, 'es') ||
        (a.groupName ?? '').localeCompare(b.groupName ?? '', 'es') ||
        a.device.name.localeCompare(b.device.name, 'es')
    );

    return sorted.map((item) => {
      const devIps = ipsByDev.get(item.device.id) ?? [];
      const natIps = devIps
        .filter(
          (i) =>
            i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
        )
        .map((i) => `${i.address}/${i.prefixLength}`)
        .join(', ');
      const localIps = devIps
        .filter(
          (i) =>
            i.category === 'local' ||
            i.category === 'additional' ||
            i.category === 'management'
        )
        .map((i) => `${i.address}/${i.prefixLength}`)
        .join(', ');
      const gateways = Array.from(
        new Set(devIps.map((i) => i.gateway).filter(Boolean))
      ).join(', ');
      const vlans = Array.from(
        new Set(
          devIps
            .map((i) => i.vlanId)
            .filter((v): v is number => v !== undefined)
        )
      )
        .map((v) => `VLAN ${v}`)
        .join(', ');
      const ports = (ifacesByDev.get(item.device.id) ?? []).join(', ');

      const valuesById: Record<string, string> = {
        installation: item.installationName,
        group: item.groupName ?? '',
        name: item.device.name,
        role: (DEVICE_ROLE_LABELS as Record<string, string>)[item.device.role] ?? item.device.role,
        vendor: item.device.vendor ?? '',
        model: item.device.model ?? '',
        serial: item.device.serialNumber ?? '',
        natIp: natIps,
        gateway: gateways,
        localIp: localIps,
        vlan: vlans,
        ports,
        notes: item.device.notes ?? '',
      };
      return valuesById;
    });
  };

  const handleExportExcel = async () => {
    setBusy(true);
    try {
      const prepared = await resolveRowsToExport();
      const activeCols = EXPORT_COLUMNS.filter((c) =>
        selectedCols.includes(c.id)
      );

      const sheetData = prepared.map((row) => {
        const obj: Record<string, string> = {};
        for (const col of activeCols) {
          obj[col.label] = row[col.id] ?? '';
        }
        return obj;
      });

      const ws = XLSX.utils.json_to_sheet(sheetData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Inventario_PSPnet');
      const stamp = getSpainFileTimestamp(false);
      XLSX.writeFile(wb, `PSPnet_Inventario_${stamp}.xlsx`);
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdfReport = async () => {
    setBusy(true);
    try {
      const prepared = await resolveRowsToExport();
      const activeCols = EXPORT_COLUMNS.filter((c) =>
        selectedCols.includes(c.id)
      );

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const pageW = 297;
      const pageH = 210;
      const margin = 10;
      const usableW = pageW - margin * 2;
      const colW = usableW / Math.max(1, activeCols.length);

      const scopeTitle =
        scope === 'current_filtered'
          ? 'Vista filtrada actual'
          : scope === 'single_installation'
            ? `Planta: ${installations.find((i) => i.id === targetInstId)?.name ?? ''}`
            : 'Inventario completo de instalaciones';

      const drawHeader = (pageNumber: number) => {
        pdf.setFillColor(15, 23, 42);
        pdf.roundedRect(margin, margin, usableW, 16, 2, 2, 'F');

        pdf.setTextColor(16, 185, 129);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(11);
        pdf.text(
          'PSPnet Manager — Informe Técnico de Inventario y Direccionamiento',
          margin + 4,
          margin + 6.5
        );

        pdf.setTextColor(241, 245, 249);
        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'normal');
        pdf.text(
          `${scopeTitle}  |  Total registros: ${prepared.length}  |  Generado: ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date())}`,
          margin + 4,
          margin + 12.5
        );

        pdf.setTextColor(148, 163, 184);
        pdf.text(`Pág. ${pageNumber}`, pageW - margin - 4, margin + 6.5, {
          align: 'right',
        });

        // Cabecera de columnas
        const thY = margin + 19;
        pdf.setFillColor(226, 232, 240);
        pdf.rect(margin, thY, usableW, 7, 'F');
        pdf.setTextColor(15, 23, 42);
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.2);

        activeCols.forEach((col, idx) => {
          const x = margin + idx * colW + 1.5;
          pdf.text(col.label.slice(0, 22), x, thY + 4.7);
        });
      };

      let pageNum = 1;
      drawHeader(pageNum);
      let cursorY = margin + 26;

      prepared.forEach((row, rIdx) => {
        if (cursorY + 7.5 > pageH - margin) {
          pdf.addPage('a4', 'landscape');
          pageNum += 1;
          drawHeader(pageNum);
          cursorY = margin + 26;
        }

        if (rIdx % 2 === 1) {
          pdf.setFillColor(248, 250, 252);
          pdf.rect(margin, cursorY, usableW, 6.8, 'F');
        }

        pdf.setDrawColor(226, 232, 240);
        pdf.line(margin, cursorY + 6.8, margin + usableW, cursorY + 6.8);

        pdf.setTextColor(30, 41, 59);
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(6.8);

        activeCols.forEach((col, cIdx) => {
          const rawVal = row[col.id] ?? '';
          const maxChars = Math.max(8, Math.floor(colW / 1.65));
          const clipped =
            rawVal.length > maxChars
              ? `${rawVal.slice(0, maxChars - 1)}…`
              : rawVal;
          pdf.text(clipped, margin + cIdx * colW + 1.5, cursorY + 4.5);
        });

        cursorY += 6.8;
      });

      const stamp = getSpainFileTimestamp(false);
      pdf.save(`PSPnet_Informe_Inventario_${stamp}.pdf`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inv-export-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2
              id="inv-export-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Exportar Inventario a Excel (.xlsx) o Informe PDF
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Selecciona qué alcance de equipos y qué columnas deseas incluir en el documento.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs">
          {/* Selección de alcance */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <span className="block font-bold text-slate-800 dark:text-slate-200">
              1. Alcance de los datos a extraer
            </span>

            <label className="flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="radio"
                name="export-scope"
                checked={scope === 'current_filtered'}
                onChange={() => setScope('current_filtered')}
                className="text-emerald-500"
              />
              <span>
                <strong>Elementos filtrados actualmente en pantalla</strong> ({currentFilteredItems.length} equipos)
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="radio"
                  name="export-scope"
                  checked={scope === 'single_installation'}
                  onChange={() => setScope('single_installation')}
                  className="text-emerald-500"
                />
                <span>
                  <strong>Una instalación / planta concreta:</strong>
                </span>
              </label>
              <select
                disabled={scope !== 'single_installation'}
                value={targetInstId}
                onChange={(e) => setTargetInstId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {installations.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="radio"
                name="export-scope"
                checked={scope === 'all_inventory'}
                onChange={() => setScope('all_inventory')}
                className="text-emerald-500"
              />
              <span>
                <strong>Todo el inventario completo</strong> (todas las plantas registradas)
              </span>
            </label>
          </div>

          {/* Selección de columnas */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800 dark:text-slate-200">
                2. Columnas a incluir ({selectedCols.length})
              </span>
              <button
                type="button"
                onClick={() => setSelectedCols(EXPORT_COLUMNS.map((c) => c.id))}
                className="text-emerald-600 hover:underline dark:text-emerald-400"
              >
                Marcar todas
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {EXPORT_COLUMNS.map((col) => (
                <label
                  key={col.id}
                  className="inline-flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300"
                >
                  <input
                    type="checkbox"
                    checked={selectedCols.includes(col.id)}
                    onChange={() => toggleCol(col.id)}
                    className="h-3.5 w-3.5 rounded text-emerald-500"
                  />
                  <span>{col.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Botones de descarga */}
          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
            >
              Cerrar
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportExcel()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Descargar datos en Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportPdfReport()}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              <span>Descargar Informe PDF profesional</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
