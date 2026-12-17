import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  CONNECTION_MEDIUM_LABELS,
  CONNECTION_STATE_LABELS,
  DEVICE_ROLE_LABELS,
  GROUP_TYPE_LABELS,
  INSTALLATION_TYPE_LABELS,
  INTERFACE_KIND_LABELS,
  IP_CATEGORY_LABELS,
  VALIDATION_STATUS_LABELS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type {
  Connection,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  Group,
  Installation,
  IpAddress,
  Network,
  NetworkInterface,
  WindTurbine,
} from '../../domain/models/entities';
import { evaluateIpCoherence, prefixToMask } from '../../domain/ipv4/ipv4Engine';
import { getDiagramModeNodeLayouts } from '../../storage/repositories/diagramRepository';
import { db, type PSPnetDatabase } from '../../storage/db';
import {
  formatDateTimeEs,
  getSpainFileTimestamp,
} from '../../utils/sanitize';
import { buildConsolidatedMasterExcelWorkbook } from './consolidatedMasterWorkbookBuilder';
import { renderHighFidelityOffscreenDiagramPng } from './highFidelityOffscreenDiagramRenderer';
import {
  buildLocalZipArchiveBytes,
  triggerBinaryDownload,
  type ZipArchiveEntryInput,
} from '../../utils/localZipArchive';

export type ExcelExportStyleMode = 'executive' | 'raw';

export type ExportDocumentCardId =
  | 'installations_base'
  | 'inventory_ip_base'
  | 'turbines_base'
  | 'topology_links_base'
  | 'patching_schedule'
  | 'nat_firewall_matrix'
  | 'environmental_fauna'
  | 'as_built_integral_dossier'
  | 'health_ip_audit';

export interface TabularColumnDef {
  key: string;
  header: string;
  width: number;
  pdfWidthMm?: number;
  isStatusSemaphore?: boolean;
}

export interface TabularSheetPayload {
  sheetName: string;
  title: string;
  subtitle: string;
  tableName: string;
  columns: TabularColumnDef[];
  rows: Array<Record<string, string | number>>;
}

interface ScopedDatabaseBundle {
  allInstallationsMap: Map<string, Installation>;
  installations: Installation[];
  groups: Group[];
  devices: Device[];
  interfaces: NetworkInterface[];
  networks: Network[];
  ipAddresses: IpAddress[];
  connections: Connection[];
  diagrams: Diagram[];
  windTurbines: WindTurbine[];
  scopeLabel: string;
  fileScopeSlug: string;
}

function getRoleLabel(role: DeviceRole | string): string {
  return (DEVICE_ROLE_LABELS as Record<string, string>)[role] ?? role;
}

async function loadScopedBundle(
  targetInstallationIds: string[] | 'all',
  database: PSPnetDatabase = db
): Promise<ScopedDatabaseBundle> {
  const [
    allInsts,
    allGroups,
    allDevices,
    allInterfaces,
    allNetworks,
    allIps,
    allConns,
    allDiagrams,
    allTurbines,
  ] = await Promise.all([
    database.installations.toArray(),
    database.groups.toArray(),
    database.devices.toArray(),
    database.interfaces.toArray(),
    database.networks.toArray(),
    database.ipAddresses.toArray(),
    database.connections.toArray(),
    database.diagrams.toArray(),
    database.windTurbines.toArray(),
  ]);

  const sortedAllInsts = [...allInsts].sort((a, b) =>
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true })
  );
  const allInstallationsMap = new Map(sortedAllInsts.map((i) => [i.id, i]));

  const selectedSet =
    targetInstallationIds === 'all'
      ? new Set(sortedAllInsts.map((i) => i.id))
      : new Set(targetInstallationIds);

  const installations = sortedAllInsts.filter((i) => selectedSet.has(i.id));
  const groups = allGroups.filter((g) => selectedSet.has(g.installationId));
  const devices = allDevices.filter((d) => selectedSet.has(d.installationId));
  const interfaces = allInterfaces.filter((i) =>
    selectedSet.has(i.installationId)
  );
  const networks = allNetworks.filter((n) => selectedSet.has(n.installationId));
  const ipAddresses = allIps.filter((ip) => selectedSet.has(ip.installationId));
  const connections = allConns.filter(
    (c) =>
      selectedSet.has(c.installationId) ||
      (c.targetInstallationId ? selectedSet.has(c.targetInstallationId) : false)
  );
  const diagrams = allDiagrams.filter(
    (d) => !d.isSharedDiagram && selectedSet.has(d.installationId)
  );
  const windTurbines = allTurbines.filter((t) =>
    selectedSet.has(t.installationId)
  );

  let scopeLabel = `Todas las instalaciones (${installations.length})`;
  let fileScopeSlug = 'Todas_las_Instalaciones';

  if (installations.length === 1) {
    scopeLabel = `${installations[0].name}${installations[0].code ? ` (${installations[0].code})` : ''}`;
    fileScopeSlug = installations[0].name
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 36);
  } else if (
    targetInstallationIds !== 'all' &&
    installations.length < sortedAllInsts.length
  ) {
    scopeLabel = `${installations.length} instalaciones seleccionadas (${installations
      .slice(0, 3)
      .map((i) => i.code || i.name)
      .join(', ')}${installations.length > 3 ? '…' : ''})`;
    fileScopeSlug = `${installations.length}_Instalaciones`;
  }

  return {
    allInstallationsMap,
    installations,
    groups,
    devices,
    interfaces,
    networks,
    ipAddresses,
    connections,
    diagrams,
    windTurbines,
    scopeLabel,
    fileScopeSlug,
  };
}

function resolveSemaphoreStyle(val: string): {
  bgArgb: string;
  fgArgb: string;
} | null {
  const u = val.trim().toUpperCase();
  if (
    u === 'VALIDADA' ||
    u === 'CONFIRMADO' ||
    u === 'OK' ||
    u === 'CORRECTO' ||
    u.startsWith('AUTOMÁTICA') ||
    u.startsWith('SÍ') ||
    u === 'BLOQUEADO'
  ) {
    return { bgArgb: 'FFDCFCE7', fgArgb: 'FF166534' };
  }
  if (
    u.includes('PENDIENTE') ||
    u.includes('SUGERIDO') ||
    u.includes('AVISO') ||
    u.startsWith('MANUAL') ||
    u.includes('PREPARACIÓN')
  ) {
    return { bgArgb: 'FFFEF3C7', fgArgb: 'FF92400E' };
  }
  if (u.includes('ERROR') || u.includes('CONFLICTO') || u.includes('DUPLICADA')) {
    return { bgArgb: 'FFFEE2E2', fgArgb: 'FF991B1B' };
  }
  return null;
}

/**
 * Construye un libro Excel (.xlsx) con soporte dual:
 * - `'raw'` (Bruto / Datos Planos): Fila 1 estricta con nombres limpios de columna, sin celdas combinadas ni cabeceras decorativas (ideal para BI, PowerBI, Tablas Dinámicas o scripts).
 * - `'executive'` (Ejecutivo / Reunión): Cajetín corporativo superior, Tablas nativas de Excel (`ListObjects` con autofiltros desplegables activos y bandas alternas), paneles inmovilizados (`Freeze Panes`), autoajuste inteligente de anchos y semáforos suaves de estado.
 */
export function createStyledOrRawWorkbook(
  sheets: TabularSheetPayload[],
  styleMode: ExcelExportStyleMode
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';
  const nowEs = formatDateTimeEs(new Date().toISOString());

  sheets.forEach((spec, sheetIdx) => {
    const ws = wb.addWorksheet(spec.sheetName.slice(0, 31));

    if (styleMode === 'raw') {
      // MODO BRUTO / DATOS PLANOS: Fila 1 limpia sin combinados
      ws.columns = spec.columns.map((c) => ({
        header: c.header,
        key: c.key,
        width: c.width,
      }));
      for (const r of spec.rows) {
        ws.addRow(r);
      }
      return;
    }

    // MODO EJECUTIVO / REUNIÓN (ExcelJS ListObjects + Freeze Panes + Semáforos + Autoajuste)
    ws.properties.tabColor = { argb: 'FF10B981' };
    const colCount = Math.max(1, spec.columns.length);

    // Autoajuste real de ancho según longitud de cabecera y contenido
    const computedWidths = spec.columns.map((c) => {
      let maxLen = c.header.length + 4;
      for (const row of spec.rows.slice(0, 250)) {
        const txt = String(row[c.key] ?? '');
        if (txt.length + 3 > maxLen) maxLen = txt.length + 3;
      }
      return Math.max(c.width, Math.min(54, maxLen));
    });

    ws.columns = spec.columns.map((c, idx) => ({
      key: c.key,
      width: computedWidths[idx],
    }));

    const lastColLetter = ws.getColumn(colCount).letter;

    // Fila 1: Cajetín corporativo superior
    if (colCount > 1) ws.mergeCells(`A1:${lastColLetter}1`);
    ws.getRow(1).height = 27;
    const cTitle = ws.getCell('A1');
    cTitle.value = `PSPnet Manager  |  ${spec.title}`;
    cTitle.font = {
      name: 'Calibri',
      bold: true,
      size: 12,
      color: { argb: 'FFFFFFFF' },
    };
    cTitle.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    // Fila 2: Metadatos de alcance, fecha oficial de España y total de registros
    if (colCount > 1) ws.mergeCells(`A2:${lastColLetter}2`);
    ws.getRow(2).height = 20;
    const cSub = ws.getCell('A2');
    cSub.value = `Alcance: ${spec.subtitle}   |   Total registros: ${spec.rows.length}   |   Fecha oficial (España): ${nowEs}`;
    cSub.font = {
      name: 'Calibri',
      bold: true,
      size: 9.5,
      color: { argb: 'FF065F46' },
    };
    cSub.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFECFDF5' },
    };
    cSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    ws.getRow(3).height = 8;

    // Tabla nativa de Excel (`ListObject`) a partir de `A4` con autofiltros activos y bandas de color alternas
    const safeTableName = `${spec.tableName.replace(/[^A-Za-z0-9_]/g, '_')}_${sheetIdx + 1}`;
    const safeRowsMatrix =
      spec.rows.length > 0
        ? spec.rows.map((r) => spec.columns.map((c) => r[c.key] ?? ''))
        : [spec.columns.map((_, i) => (i === 0 ? 'Sin registros en este alcance' : '—'))];

    // Evitar nombres de columna duplicados en ListObject
    const seenHeaders = new Set<string>();
    const uniqueTableColumns = spec.columns.map((c) => {
      let h = c.header.trim() || c.key;
      while (seenHeaders.has(h.toUpperCase())) {
        h = `${h} `;
      }
      seenHeaders.add(h.toUpperCase());
      return { name: h, filterButton: true };
    });

    ws.addTable({
      name: safeTableName,
      ref: 'A4',
      headerRow: true,
      totalsRow: false,
      style: {
        theme: 'TableStyleMedium2',
        showRowStripes: true,
      },
      columns: uniqueTableColumns,
      rows: safeRowsMatrix,
    });

    // Estilizar fila de cabecera A4 e inmovilizar paneles (`Freeze Panes` en ySplit = 4)
    const hdrRow = ws.getRow(4);
    hdrRow.height = 23;
    for (let c = 1; c <= colCount; c += 1) {
      const cell = hdrRow.getCell(c);
      cell.font = {
        name: 'Calibri',
        bold: true,
        size: 10,
        color: { argb: 'FFFFFFFF' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E293B' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    }

    // Semáforos suaves de estado y bordes limpios en las filas de datos
    const semaphoreColIndices = spec.columns
      .map((col, idx) => (col.isStatusSemaphore ? idx + 1 : -1))
      .filter((idx) => idx > 0);

    for (let rIdx = 0; rIdx < safeRowsMatrix.length; rIdx += 1) {
      const excelRow = ws.getRow(5 + rIdx);
      excelRow.height = 19.5;
      for (let c = 1; c <= colCount; c += 1) {
        const cell = excelRow.getCell(c);
        cell.font = {
          name: 'Calibri',
          size: 9.5,
          color: { argb: 'FF1E293B' },
        };
        cell.alignment = {
          vertical: 'middle',
          horizontal: 'left',
          indent: 1,
          wrapText: false,
        };
      }
      for (const semCol of semaphoreColIndices) {
        const cell = excelRow.getCell(semCol);
        const sem = resolveSemaphoreStyle(String(cell.value ?? ''));
        if (sem) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: sem.bgArgb },
          };
          cell.font = {
            name: 'Calibri',
            bold: true,
            size: 9.5,
            color: { argb: sem.fgArgb },
          };
        }
      }
    }

    ws.views = [{ state: 'frozen', ySplit: 4 }];
  });

  return wb;
}

export async function workbookToUint8Array(
  wb: ExcelJS.Workbook
): Promise<Uint8Array> {
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

/**
 * Renderiza un informe PDF A4 apaisado profesional a partir de un `TabularSheetPayload`.
 */
export function buildLandscapeTablePdfBytes(
  sheet: TabularSheetPayload
): Uint8Array {
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const usableW = pageW - margin * 2;
  const nowEs = formatDateTimeEs(new Date().toISOString());

  const totalCustomW = sheet.columns.reduce(
    (acc, c) => acc + (c.pdfWidthMm ?? c.width * 1.8),
    0
  );
  const colWidthsMm = sheet.columns.map(
    (c) => ((c.pdfWidthMm ?? c.width * 1.8) / Math.max(1, totalCustomW)) * usableW
  );

  let pageNum = 1;

  const drawHeader = () => {
    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin, margin, usableW, 18, 2, 2, 'F');

    pdf.setTextColor(16, 185, 129);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.text(`PSPnet Manager  |  ${sheet.title}`, margin + 4, margin + 6.3);

    pdf.setTextColor(241, 245, 249);
    pdf.setFontSize(8.2);
    pdf.text(`Alcance: ${sheet.subtitle}`.slice(0, 130), margin + 4, margin + 11.4);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(203, 213, 225);
    pdf.text(
      `Total registros: ${sheet.rows.length}   |   Fecha oficial (Espana): ${nowEs}`,
      margin + 4,
      margin + 15.8
    );

    pdf.text(`Pag. ${pageNum}`, pageW - margin - 4, margin + 6.3, {
      align: 'right',
    });

    const thY = margin + 20.5;
    pdf.setFillColor(226, 232, 240);
    pdf.rect(margin, thY, usableW, 7, 'F');
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.1);

    let x = margin;
    sheet.columns.forEach((c, idx) => {
      const maxCh = Math.max(5, Math.floor(colWidthsMm[idx] / 1.75));
      pdf.text(c.header.slice(0, maxCh), x + 1.3, thY + 4.7);
      x += colWidthsMm[idx];
    });
  };

  drawHeader();
  let y = margin + 27.5;

  const rowsToDraw =
    sheet.rows.length > 0
      ? sheet.rows
      : [{ [sheet.columns[0]?.key ?? 'col']: 'Sin registros en el alcance seleccionado' }];

  rowsToDraw.forEach((rowObj, rIdx) => {
    if (y + 6.6 > pageH - margin) {
      pdf.addPage('a4', 'landscape');
      pageNum += 1;
      drawHeader();
      y = margin + 27.5;
    }

    if (rIdx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(margin, y, usableW, 6.6, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, y + 6.6, margin + usableW, y + 6.6);

    let x = margin;
    sheet.columns.forEach((c, idx) => {
      const txt = String(rowObj[c.key] ?? '');
      const sem = c.isStatusSemaphore ? resolveSemaphoreStyle(txt) : null;
      if (sem) {
        pdf.setFont('helvetica', 'bold');
        if (sem.fgArgb === 'FF166534') pdf.setTextColor(22, 101, 52);
        else if (sem.fgArgb === 'FF92400E') pdf.setTextColor(146, 64, 14);
        else pdf.setTextColor(153, 27, 27);
      } else {
        pdf.setFont('helvetica', 'normal');
        pdf.setTextColor(30, 41, 59);
      }
      pdf.setFontSize(6.8);
      const maxCh = Math.max(5, Math.floor(colWidthsMm[idx] / 1.65));
      pdf.text(txt.slice(0, maxCh), x + 1.3, y + 4.5);
      x += colWidthsMm[idx];
    });

    y += 6.6;
  });

  const arrBuf = pdf.output('arraybuffer');
  return new Uint8Array(arrBuf);
}

// ============================================================================
// CONSTRUCTORES DE DATOS PARA LAS 3 SECCIONES DE TARJETAS
// ============================================================================

function buildInstallationsBaseSheets(
  b: ScopedDatabaseBundle
): TabularSheetPayload[] {
  const devsCountByInst = new Map<string, number>();
  for (const d of b.devices) {
    if (d.role === 'device_cluster') continue;
    devsCountByInst.set(
      d.installationId,
      (devsCountByInst.get(d.installationId) ?? 0) + 1
    );
  }
  const tbsCountByInst = new Map<string, number>();
  for (const t of b.windTurbines) {
    tbsCountByInst.set(
      t.installationId,
      (tbsCountByInst.get(t.installationId) ?? 0) + 1
    );
  }

  return [
    {
      sheetName: 'Instalaciones_y_Parques',
      title: 'Inventario Maestro de Instalaciones y Parques Renovables',
      subtitle: b.scopeLabel,
      tableName: 'TblInstalaciones',
      columns: [
        { key: 'name', header: 'Instalación', width: 26 },
        { key: 'code', header: 'Siglas', width: 10 },
        { key: 'type', header: 'Tipología', width: 22 },
        { key: 'status', header: 'Estado Documental', width: 20, isStatusSemaphore: true },
        { key: 'location', header: 'Ubicación / Provincia', width: 24 },
        { key: 'nomMw', header: 'Nominal (MW)', width: 14 },
        { key: 'relMw', header: 'Liberada (MW)', width: 14 },
        { key: 'evacSet', header: 'SET Cabecera / Evacuación', width: 26 },
        { key: 'windTechs', header: 'Nº Aeros y Tecnólogos', width: 28 },
        { key: 'pvSummary', header: 'CTs / Inversores / Trackers', width: 26 },
        { key: 'faunaSummary', header: 'Avifauna y Quirópteros', width: 28 },
        { key: 'devicesCnt', header: 'Equipos Red', width: 13 },
        { key: 'notes', header: 'Observaciones', width: 30 },
      ],
      rows: b.installations.map((inst) => {
        const evacName = inst.isHeaderSubstation
          ? 'SET de Cabecera'
          : inst.evacuationSubstationId
            ? b.allInstallationsMap.get(inst.evacuationSubstationId)?.name ??
              inst.evacuationSubstationName ??
              '—'
            : inst.evacuationSubstationName || '—';

        const tbCnt = tbsCountByInst.get(inst.id) ?? inst.turbineCount ?? 0;
        const windTxt =
          inst.type === 'wind' || tbCnt > 0
            ? `${tbCnt} aeros${(inst.turbineTechnologists ?? []).length ? ` (${inst.turbineTechnologists!.join(', ')})` : ''}`
            : '—';

        const pv = inst.pvConfig;
        const pvTxt =
          inst.type === 'pv' && pv
            ? `CTs: ${pv.ctCount ?? 0} · Inv: ${pv.invertersCount ?? 0} · Trk: ${pv.trackersCount ?? 0}`
            : '—';

        const aviTxt = inst.avifaunaConfig?.enabled
          ? `Avifauna Sí${inst.avifaunaConfig.autoTechnologist ? ` (${inst.avifaunaConfig.autoTechnologist})` : ''}`
          : '';
        const chiroTxt = inst.chiropteraConfig?.enabled
          ? `Quirópteros Sí${inst.chiropteraConfig.technologist ? ` (${inst.chiropteraConfig.technologist})` : ''}`
          : '';

        return {
          name: inst.name,
          code: inst.code || '—',
          type: INSTALLATION_TYPE_LABELS[inst.type],
          status: VALIDATION_STATUS_LABELS[inst.status],
          location: inst.location || '—',
          nomMw: inst.nominalPowerMw ?? '—',
          relMw: inst.type === 'substation' ? 'N/A' : (inst.releasedPowerMw ?? '—'),
          evacSet: evacName,
          windTechs: windTxt,
          pvSummary: pvTxt,
          faunaSummary: [aviTxt, chiroTxt].filter(Boolean).join(' · ') || '—',
          devicesCnt: devsCountByInst.get(inst.id) ?? 0,
          notes: inst.notes || '',
        };
      }),
    },
  ];
}

function buildInventoryAndIpBaseSheets(
  b: ScopedDatabaseBundle
): TabularSheetPayload[] {
  const instMap = new Map(b.installations.map((i) => [i.id, i.name]));
  const grpMap = new Map(b.groups.map((g) => [g.id, g]));
  const devMap = new Map(b.devices.map((d) => [d.id, d]));
  const ifaceMap = new Map(b.interfaces.map((i) => [i.id, i]));
  const netMap = new Map(b.networks.map((n) => [n.id, n]));

  const ipsByDev = new Map<string, IpAddress[]>();
  for (const ip of b.ipAddresses) {
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push(ip);
    ipsByDev.set(ip.deviceId, arr);
  }

  const realDevs = b.devices
    .filter((d) => d.role !== 'device_cluster')
    .sort(
      (a, c) =>
        (instMap.get(a.installationId) ?? '').localeCompare(
          instMap.get(c.installationId) ?? '',
          'es'
        ) || a.name.localeCompare(c.name, 'es', { numeric: true })
    );

  const devicesSheet: TabularSheetPayload = {
    sheetName: 'Dispositivos_y_Armarios',
    title: 'Inventario de Dispositivos de Red y Armarios',
    subtitle: b.scopeLabel,
    tableName: 'TblDispositivos',
    columns: [
      { key: 'park', header: 'Instalación', width: 24 },
      { key: 'cabinet', header: 'Armario / Ubicación', width: 22 },
      { key: 'cabinetType', header: 'Tipo Ubicación', width: 16 },
      { key: 'device', header: 'Dispositivo', width: 24 },
      { key: 'role', header: 'Tipo / Rol Técnico', width: 24 },
      { key: 'vendor', header: 'Proveedor', width: 16 },
      { key: 'model', header: 'Modelo', width: 16 },
      { key: 'serial', header: 'Nº Serie', width: 16 },
      { key: 'localIps', header: 'IPs Locales', width: 24 },
      { key: 'natIps', header: 'IPs Corporativas / NAT / TSO', width: 26 },
      { key: 'notes', header: 'Observaciones', width: 28 },
    ],
    rows: realDevs.map((d) => {
      const grp = d.groupId ? grpMap.get(d.groupId) : undefined;
      const dIps = ipsByDev.get(d.id) ?? [];
      const locals = dIps
        .filter((i) => i.category === 'local' || i.category === 'management')
        .map((i) => `${i.address}/${i.prefixLength}`)
        .join(', ');
      const nats = dIps
        .filter((i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol')
        .map((i) => `${i.address}/${i.prefixLength}${i.vrfScope ? ` [${i.vrfScope}]` : ''}`)
        .join(', ');

      return {
        park: instMap.get(d.installationId) ?? '—',
        cabinet: grp?.name ?? 'Sin armario asignado',
        cabinetType: grp ? GROUP_TYPE_LABELS[grp.type] : '—',
        device: d.name,
        role: getRoleLabel(d.role),
        vendor: d.vendor || '—',
        model: d.model || '—',
        serial: d.serialNumber || '—',
        localIps: locals || '—',
        natIps: nats || '—',
        notes: d.notes || '',
      };
    }),
  };

  const sortedIps = [...b.ipAddresses].sort(
    (a, c) =>
      (instMap.get(a.installationId) ?? '').localeCompare(
        instMap.get(c.installationId) ?? '',
        'es'
      ) || a.ipInt - c.ipInt
  );

  const ipSheet: TabularSheetPayload = {
    sheetName: 'Direccionamiento_IPv4',
    title: 'Tabla Completa de Direccionamiento IPv4, Máscaras y Gateways',
    subtitle: b.scopeLabel,
    tableName: 'TblDireccionamientoIP',
    columns: [
      { key: 'park', header: 'Instalación', width: 24 },
      { key: 'device', header: 'Dispositivo', width: 22 },
      { key: 'iface', header: 'Boca / Interfaz', width: 16 },
      { key: 'address', header: 'Dirección IPv4', width: 16 },
      { key: 'prefix', header: 'Prefijo', width: 10 },
      { key: 'mask', header: 'Máscara Decimal', width: 17 },
      { key: 'gateway', header: 'Gateway', width: 16 },
      { key: 'category', header: 'Categoría IP', width: 22 },
      { key: 'vrf', header: 'VRF / Ámbito', width: 14 },
      { key: 'vlan', header: 'VLAN ID', width: 10 },
      { key: 'subnet', header: 'Subred CIDR Asociada', width: 24 },
      { key: 'notes', header: 'Observaciones', width: 26 },
    ],
    rows: sortedIps.map((ip) => {
      const dev = devMap.get(ip.deviceId);
      const ifc = ip.interfaceId ? ifaceMap.get(ip.interfaceId) : undefined;
      const net = ip.networkId ? netMap.get(ip.networkId) : undefined;
      return {
        park: instMap.get(ip.installationId) ?? '—',
        device: dev?.name ?? '—',
        iface: ifc ? ifc.portLabel ?? ifc.name : '—',
        address: ip.address,
        prefix: `/${ip.prefixLength}`,
        mask: prefixToMask(ip.prefixLength),
        gateway: ip.gateway || '—',
        category: IP_CATEGORY_LABELS[ip.category],
        vrf: ip.vrfScope || '—',
        vlan: ip.vlanId ?? net?.vlanId ?? '—',
        subnet: net ? `${net.name} (${net.cidr})` : '—',
        notes: ip.notes || '',
      };
    }),
  };

  const sortedNets = [...b.networks].sort(
    (a, c) =>
      (instMap.get(a.installationId) ?? '').localeCompare(
        instMap.get(c.installationId) ?? '',
        'es'
      ) || a.networkInt - c.networkInt
  );

  const subnetsSheet: TabularSheetPayload = {
    sheetName: 'Subredes_CIDR_y_VLANs',
    title: 'Catálogo de Subredes CIDR y Segmentos VLAN',
    subtitle: b.scopeLabel,
    tableName: 'TblSubredesVLAN',
    columns: [
      { key: 'park', header: 'Instalación', width: 24 },
      { key: 'name', header: 'Nombre Subred', width: 24 },
      { key: 'cidr', header: 'Rango CIDR', width: 18 },
      { key: 'vlanId', header: 'VLAN ID', width: 11 },
      { key: 'vlanTag', header: 'Etiqueta VLAN', width: 18 },
      { key: 'gw', header: 'Gateway Defecto', width: 16 },
      { key: 'zone', header: 'Zona / VRF', width: 16 },
      { key: 'notes', header: 'Observaciones', width: 28 },
    ],
    rows: sortedNets.map((n) => ({
      park: instMap.get(n.installationId) ?? '—',
      name: n.name,
      cidr: n.cidr,
      vlanId: n.vlanId ?? '—',
      vlanTag: n.vlanTag || '—',
      gw: n.defaultGateway || '—',
      zone: n.zoneOrVrf || '—',
      notes: n.notes || '',
    })),
  };

  return [devicesSheet, ipSheet, subnetsSheet];
}

function buildTurbinesBaseSheets(
  b: ScopedDatabaseBundle
): TabularSheetPayload[] {
  const instMap = new Map(b.installations.map((i) => [i.id, i.name]));
  const sortedTb = [...b.windTurbines].sort(
    (a, c) =>
      (instMap.get(a.installationId) ?? '').localeCompare(
        instMap.get(c.installationId) ?? '',
        'es'
      ) || a.turbineNumber.localeCompare(c.turbineNumber, 'es', { numeric: true })
  );

  return [
    {
      sheetName: 'Parque_Aerogeneradores',
      title: 'Detalle Máquina a Máquina de Aerogeneradores',
      subtitle: b.scopeLabel,
      tableName: 'TblAerogeneradores',
      columns: [
        { key: 'park', header: 'Parque Eólico', width: 25 },
        { key: 'turbine', header: 'Nº Máquina', width: 14 },
        { key: 'tech', header: 'Tecnólogo Aero', width: 18 },
        { key: 'model', header: 'Modelo', width: 16 },
        { key: 'plc', header: 'Tipo de PLC', width: 18 },
        { key: 'sw', header: 'Versión SW', width: 15 },
        { key: 'alarms', header: 'Versión Alarmas', width: 17 },
        { key: 'aviMode', header: 'Avifauna', width: 16, isStatusSemaphore: true },
        { key: 'aviTech', header: 'Tecnólogo Avifauna', width: 20 },
        { key: 'chiro', header: 'Quirópteros', width: 14, isStatusSemaphore: true },
        { key: 'chiroTech', header: 'Tecnólogo Quirópteros', width: 22 },
        { key: 'notes', header: 'Observaciones', width: 28 },
      ],
      rows: sortedTb.map((t) => ({
        park: instMap.get(t.installationId) ?? '—',
        turbine: t.turbineNumber,
        tech: t.technologist || '—',
        model: t.model || '—',
        plc: t.plcType || '—',
        sw: t.swVersion || '—',
        alarms: t.alarmsVersion || '—',
        aviMode:
          t.avifaunaMode === 'auto'
            ? 'Automática'
            : t.avifaunaMode === 'manual'
              ? 'Manual'
              : 'Ninguna',
        aviTech:
          t.avifaunaTechnologist ??
          (t.avifaunaMode === 'auto' ? t.faunaTechnologist ?? '—' : '—'),
        chiro: t.hasChiroptera ? 'SÍ' : 'NO',
        chiroTech:
          t.chiropteraTechnologist ??
          (t.hasChiroptera ? t.faunaTechnologist ?? '—' : '—'),
        notes: t.notes || '',
      })),
    },
  ];
}

function buildTopologyAndDiagramsBaseSheets(
  b: ScopedDatabaseBundle
): TabularSheetPayload[] {
  const instMap = new Map(b.installations.map((i) => [i.id, i.name]));
  const devMap = new Map(b.devices.map((d) => [d.id, d.name]));

  const linksSheet: TabularSheetPayload = {
    sheetName: 'Enlaces_Topologicos',
    title: 'Inventario de Conexiones Físicas y Lógicas de Esquemas',
    subtitle: b.scopeLabel,
    tableName: 'TblEnlacesEsquemas',
    columns: [
      { key: 'park', header: 'Instalación', width: 24 },
      { key: 'srcDev', header: 'Equipo Origen', width: 24 },
      { key: 'srcPort', header: 'Boca Origen', width: 15 },
      { key: 'tgtDev', header: 'Equipo Destino', width: 24 },
      { key: 'tgtPort', header: 'Boca Destino', width: 15 },
      { key: 'medium', header: 'Medio', width: 18 },
      { key: 'nat', header: 'Enlace NAT', width: 12 },
      { key: 'proto', header: 'Protocolo / Etiqueta', width: 22 },
      { key: 'state', header: 'Estado Validación', width: 20, isStatusSemaphore: true },
      { key: 'notes', header: 'Observaciones', width: 28 },
    ],
    rows: b.connections.map((c) => ({
      park: instMap.get(c.installationId) ?? '—',
      srcDev: devMap.get(c.sourceDeviceId) ?? c.sourceDeviceId.slice(0, 8),
      srcPort: c.sourcePortLabel || '—',
      tgtDev: devMap.get(c.targetDeviceId) ?? c.targetDeviceId.slice(0, 8),
      tgtPort: c.targetPortLabel || '—',
      medium: CONNECTION_MEDIUM_LABELS[c.mediumType],
      nat: c.isNatLink ? 'SÍ (NAT)' : 'NO',
      proto: [c.protocolLabel, c.label].filter(Boolean).join(' · ') || '—',
      state: CONNECTION_STATE_LABELS[c.validationState],
      notes: c.notes || '',
    })),
  };

  const modesSheet: TabularSheetPayload = {
    sheetName: 'Estado_Modos_Esquema',
    title: 'Estado de Bloqueo / Validación por Modo de Esquema',
    subtitle: b.scopeLabel,
    tableName: 'TblModosEsquema',
    columns: [
      { key: 'park', header: 'Instalación', width: 26 },
      { key: 'diagName', header: 'Esquema', width: 28 },
      { key: 'withCab', header: 'Modo Con Armarios', width: 20, isStatusSemaphore: true },
      { key: 'noCab', header: 'Modo Sin Armarios', width: 20, isStatusSemaphore: true },
      { key: 'simple', header: 'Modo Esquema Simple', width: 20, isStatusSemaphore: true },
      { key: 'freeNodes', header: 'Iconos Libres / Logos', width: 20 },
    ],
    rows: b.diagrams.map((d) => ({
      park: instMap.get(d.installationId) ?? '—',
      diagName: d.name,
      withCab: d.lockedModes?.with_cabinets ? 'BLOQUEADO' : 'Editable',
      noCab: d.lockedModes?.without_cabinets ? 'BLOQUEADO' : 'Editable',
      simple: d.lockedModes?.simple ? 'BLOQUEADO' : 'Editable',
      freeNodes: (d.freeRealisticNodes ?? []).length,
    })),
  };

  return [linksSheet, modesSheet];
}

/**
 * SECCIÓN 2.1: Mapa de Cableado y Parcheo (Patching Schedule para instaladores de campo)
 */
function buildPatchingScheduleSheet(
  b: ScopedDatabaseBundle
): TabularSheetPayload {
  const instMap = new Map(b.installations.map((i) => [i.id, i.name]));
  const grpMap = new Map(b.groups.map((g) => [g.id, g.name]));
  const devMap = new Map(b.devices.map((d) => [d.id, d]));
  const ifaceMap = new Map(b.interfaces.map((i) => [i.id, i]));

  const rows = b.connections
    .filter((c) => !c.isNatLink && c.mediumType !== 'logical')
    .map((c) => {
      const sDev = devMap.get(c.sourceDeviceId);
      const tDev = devMap.get(c.targetDeviceId);
      const sIf = c.sourceInterfaceId ? ifaceMap.get(c.sourceInterfaceId) : undefined;
      const tIf = c.targetInterfaceId ? ifaceMap.get(c.targetInterfaceId) : undefined;

      const srcCab = sDev?.groupId ? grpMap.get(sDev.groupId) ?? 'Sin armario' : 'Sin armario';
      const tgtCab = tDev?.groupId ? grpMap.get(tDev.groupId) ?? 'Sin armario' : 'Sin armario';

      return {
        park: instMap.get(c.installationId) ?? '—',
        srcCab,
        srcDev: sDev?.name ?? '—',
        srcPort:
          c.sourcePortLabel ||
          (sIf ? `${sIf.portLabel ?? sIf.name} (${INTERFACE_KIND_LABELS[sIf.kind]})` : '—'),
        medium: `${CONNECTION_MEDIUM_LABELS[c.mediumType]}${c.protocolLabel ? ` (${c.protocolLabel})` : ''}`,
        cableTag: c.label || '—',
        tgtPort:
          c.targetPortLabel ||
          (tIf ? `${tIf.portLabel ?? tIf.name} (${INTERFACE_KIND_LABELS[tIf.kind]})` : '—'),
        tgtDev: tDev?.name ?? '—',
        tgtCab,
        state: CONNECTION_STATE_LABELS[c.validationState],
      };
    })
    .sort(
      (a, c) =>
        a.park.localeCompare(c.park, 'es') ||
        a.srcCab.localeCompare(c.srcCab, 'es', { numeric: true }) ||
        a.srcDev.localeCompare(c.srcDev, 'es', { numeric: true })
    );

  return {
    sheetName: 'Mapa_Cableado_Parcheo',
    title: 'Mapa de Cableado y Parcheo de Campo (Patching Schedule)',
    subtitle: b.scopeLabel,
    tableName: 'TblPatchingSchedule',
    columns: [
      { key: 'park', header: 'Instalación', width: 22, pdfWidthMm: 32 },
      { key: 'srcCab', header: 'Armario Origen', width: 20, pdfWidthMm: 28 },
      { key: 'srcDev', header: 'Equipo Origen', width: 22, pdfWidthMm: 32 },
      { key: 'srcPort', header: 'Boca Origen', width: 16, pdfWidthMm: 22 },
      { key: 'medium', header: 'Medio Físico', width: 18, pdfWidthMm: 28 },
      { key: 'cableTag', header: 'Latiguillo', width: 14, pdfWidthMm: 20 },
      { key: 'tgtPort', header: 'Boca Destino', width: 16, pdfWidthMm: 22 },
      { key: 'tgtDev', header: 'Equipo Destino', width: 22, pdfWidthMm: 32 },
      { key: 'tgtCab', header: 'Armario Destino', width: 20, pdfWidthMm: 28 },
      { key: 'state', header: 'Estado Campo', width: 18, pdfWidthMm: 26, isStatusSemaphore: true },
    ],
    rows,
  };
}

/**
 * SECCIÓN 2.2: Matriz NAT, Firewalls y Telecontrol (IT/OT, Ciberseguridad, TSO y Centro de Control)
 */
function buildNatFirewallTelecontrolSheet(
  b: ScopedDatabaseBundle
): TabularSheetPayload {
  const instMap = new Map(b.installations.map((i) => [i.id, i.name]));
  const devMap = new Map(b.devices.map((d) => [d.id, d]));
  const ipMap = new Map(b.ipAddresses.map((ip) => [ip.id, ip]));
  const netMap = new Map(b.networks.map((n) => [n.id, n]));

  const ipsByDev = new Map<string, IpAddress[]>();
  for (const ip of b.ipAddresses) {
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push(ip);
    ipsByDev.set(ip.deviceId, arr);
  }

  const rows: Array<Record<string, string | number>> = [];

  for (const ip of b.ipAddresses) {
    const dev = devMap.get(ip.deviceId);
    const isNatOrTso =
      ip.category === 'nat_corporate' ||
      ip.category === 'tso_telecontrol' ||
      Boolean(ip.linkedLocalIpId) ||
      Boolean(dev?.natFirewallDeviceId) ||
      Boolean(dev?.externalAccess);

    if (!isNatOrTso) continue;

    // Si es IP local pero el equipo ya tiene una IP NAT que apunta a ella, evitamos duplicar fila y la mostramos cruzada desde la NAT
    if (ip.category === 'local') {
      const siblingNats = (ipsByDev.get(ip.deviceId) ?? []).filter(
        (x) =>
          x.category === 'nat_corporate' || x.category === 'tso_telecontrol'
      );
      if (siblingNats.length > 0) continue;
    }

    const linkedLocal = ip.linkedLocalIpId
      ? ipMap.get(ip.linkedLocalIpId)
      : (ipsByDev.get(ip.deviceId) ?? []).find((x) => x.category === 'local');

    const fwDev = dev?.natFirewallDeviceId
      ? devMap.get(dev.natFirewallDeviceId)
      : undefined;
    const net = ip.networkId
      ? netMap.get(ip.networkId)
      : linkedLocal?.networkId
        ? netMap.get(linkedLocal.networkId)
        : undefined;

    const isExternalRow =
      ip.category === 'nat_corporate' || ip.category === 'tso_telecontrol';

    rows.push({
      park: instMap.get(ip.installationId) ?? '—',
      device: dev?.name ?? '—',
      role: dev ? getRoleLabel(dev.role) : '—',
      localIp: isExternalRow
        ? linkedLocal
          ? `${linkedLocal.address}/${linkedLocal.prefixLength}`
          : '—'
        : `${ip.address}/${ip.prefixLength}`,
      natIp: isExternalRow ? `${ip.address}/${ip.prefixLength}` : 'Sin IP NAT (acceso/FW)',
      vrf: ip.vrfScope || IP_CATEGORY_LABELS[ip.category],
      gateway: ip.gateway || linkedLocal?.gateway || net?.defaultGateway || '—',
      firewall: fwDev?.name ?? (dev?.role === 'firewall' ? dev.name : '—'),
      vlan: ip.vlanId ?? linkedLocal?.vlanId ?? net?.vlanId ?? '—',
      ports:
        [
          dev?.incomingPorts ? `IN: ${dev.incomingPorts}` : '',
          dev?.outgoingPorts ? `OUT: ${dev.outgoingPorts}` : '',
          dev?.externalAccess ? 'Acceso Ext.' : '',
        ]
          .filter(Boolean)
          .join(' · ') || '—',
    });
  }

  rows.sort((a, c) =>
    String(a.park).localeCompare(String(c.park), 'es') ||
    String(a.device).localeCompare(String(c.device), 'es', { numeric: true })
  );

  return {
    sheetName: 'Matriz_NAT_Firewalls',
    title: 'Matriz NAT, Firewalls, VRF y Telecontrol (IT / OT / Centro de Control)',
    subtitle: b.scopeLabel,
    tableName: 'TblMatrizNAT',
    columns: [
      { key: 'park', header: 'Instalación', width: 22, pdfWidthMm: 32 },
      { key: 'device', header: 'Dispositivo', width: 22, pdfWidthMm: 32 },
      { key: 'role', header: 'Rol Técnico', width: 20, pdfWidthMm: 28 },
      { key: 'localIp', header: 'IP Local Planta', width: 19, pdfWidthMm: 28 },
      { key: 'natIp', header: 'IP Corporativa / NAT / TSO', width: 22, pdfWidthMm: 34 },
      { key: 'vrf', header: 'VRF / Ámbito', width: 18, pdfWidthMm: 26 },
      { key: 'gateway', header: 'Gateway', width: 16, pdfWidthMm: 24 },
      { key: 'firewall', header: 'Firewall Asociado', width: 20, pdfWidthMm: 28 },
      { key: 'vlan', header: 'VLAN', width: 10, pdfWidthMm: 14 },
      { key: 'ports', header: 'Puertos / Acceso Ext.', width: 24, pdfWidthMm: 31 },
    ],
    rows,
  };
}

/**
 * SECCIÓN 2.3: Vigilancia Ambiental (Avifauna y Quirópteros) — SIN exponer direccionamiento IP sensible!
 */
function buildEnvironmentalFaunaSheet(
  b: ScopedDatabaseBundle
): TabularSheetPayload {
  const instMap = new Map(b.installations.map((i) => [i.id, i]));

  const activeFaunaTurbines = b.windTurbines
    .filter(
      (t) =>
        (t.avifaunaMode && t.avifaunaMode !== 'none') || Boolean(t.hasChiroptera)
    )
    .sort(
      (a, c) =>
        (instMap.get(a.installationId)?.name ?? '').localeCompare(
          instMap.get(c.installationId)?.name ?? '',
          'es'
        ) || a.turbineNumber.localeCompare(c.turbineNumber, 'es', { numeric: true })
    );

  return {
    sheetName: 'Vigilancia_Ambiental',
    title: 'Informe de Sistemas de Vigilancia Ambiental (Avifauna y Quirópteros)',
    subtitle: `${b.scopeLabel} · Documento limpio sin direccionamiento IP`,
    tableName: 'TblVigilanciaAmbiental',
    columns: [
      { key: 'park', header: 'Parque Eólico', width: 25, pdfWidthMm: 40 },
      { key: 'location', header: 'Ubicación', width: 22, pdfWidthMm: 34 },
      { key: 'turbine', header: 'Nº Máquina', width: 14, pdfWidthMm: 20 },
      { key: 'turbineTech', header: 'Tecnólogo Aero', width: 18, pdfWidthMm: 28 },
      { key: 'model', header: 'Modelo Máquina', width: 16, pdfWidthMm: 26 },
      { key: 'aviMode', header: 'Modo Avifauna', width: 18, pdfWidthMm: 26, isStatusSemaphore: true },
      { key: 'aviTech', header: 'Sistema / Tecnólogo Avifauna', width: 24, pdfWidthMm: 36 },
      { key: 'chiroState', header: 'Quirópteros', width: 15, pdfWidthMm: 20, isStatusSemaphore: true },
      { key: 'chiroTech', header: 'Sistema / Tecnólogo Quirópteros', width: 24, pdfWidthMm: 36 },
      { key: 'notes', header: 'Observaciones Ambientales', width: 28, pdfWidthMm: 31 },
    ],
    rows: activeFaunaTurbines.map((t) => {
      const inst = instMap.get(t.installationId);
      return {
        park: inst?.name ?? '—',
        location: inst?.location || '—',
        turbine: t.turbineNumber,
        turbineTech: t.technologist || '—',
        model: t.model || '—',
        aviMode:
          t.avifaunaMode === 'auto'
            ? 'Automática'
            : t.avifaunaMode === 'manual'
              ? 'Manual'
              : 'No',
        aviTech:
          t.avifaunaTechnologist ??
          (t.avifaunaMode === 'auto'
            ? t.faunaTechnologist ?? inst?.avifaunaConfig?.autoTechnologist ?? '—'
            : '—'),
        chiroState: t.hasChiroptera ? 'SÍ (Activo)' : 'NO',
        chiroTech:
          t.chiropteraTechnologist ??
          (t.hasChiroptera
            ? t.faunaTechnologist ?? inst?.chiropteraConfig?.technologist ?? '—'
            : '—'),
        notes: t.notes || '',
      };
    }),
  };
}

/**
 * SECCIÓN 3.2: Auditoría de Salud, Conflictos IP y Pendientes
 */
function buildHealthAndIpConflictsSheet(
  b: ScopedDatabaseBundle
): TabularSheetPayload {
  const instMap = new Map(b.installations.map((i) => [i.id, i]));
  const devMap = new Map(b.devices.map((d) => [d.id, d]));
  const netMap = new Map(b.networks.map((n) => [n.id, n]));

  const findings: Array<Record<string, string | number>> = [];

  // 1. Instalaciones pendientes de revisión
  for (const inst of b.installations) {
    if (inst.status !== 'validated') {
      findings.push({
        park: inst.name,
        severity: 'PENDIENTE',
        domain: 'Estado Documental',
        element: inst.name,
        finding: `La instalación se encuentra en estado «${VALIDATION_STATUS_LABELS[inst.status]}».`,
        recommendation: 'Completar revisión y emitir versión oficial validada.',
      });
    }
  }

  // 2. Equipos sin IP o sin armario
  const ipCountByDev = new Map<string, number>();
  for (const ip of b.ipAddresses) {
    ipCountByDev.set(ip.deviceId, (ipCountByDev.get(ip.deviceId) ?? 0) + 1);
  }
  for (const dev of b.devices) {
    if (dev.isHidden || dev.role === 'device_cluster' || dev.role === 'ip_reserve') {
      continue;
    }
    const parkName = instMap.get(dev.installationId)?.name ?? '—';
    if (!dev.isVirtual && !dev.parentDeviceId && !dev.groupId) {
      findings.push({
        park: parkName,
        severity: 'AVISO',
        domain: 'Armario / Ubicación',
        element: dev.name,
        finding: 'Dispositivo físico sin armario o ubicación asignada.',
        recommendation: 'Asignar armario/ubicación en Inventario.',
      });
    }
    if ((ipCountByDev.get(dev.id) ?? 0) === 0 && dev.role !== 'patch_panel' && dev.role !== 'ups') {
      findings.push({
        park: parkName,
        severity: 'AVISO',
        domain: 'Sin Direccionamiento IP',
        element: `${dev.name} (${getRoleLabel(dev.role)})`,
        finding: 'Equipo registrado sin ninguna dirección IPv4 asociada.',
        recommendation: 'Registrar su IP local o corporativa/NAT si gestiona comunicaciones.',
      });
    }
  }

  // 3. IPs duplicadas e incoherencias de gateway/subred
  const ownersByParkCatIp = new Map<string, string[]>();
  for (const ip of b.ipAddresses) {
    const parkName = instMap.get(ip.installationId)?.name ?? '—';
    const ownerName = devMap.get(ip.deviceId)?.name ?? 'Equipo';
    const dupKey = `${ip.installationId}::${ip.category}::${ip.address}`;
    const list = ownersByParkCatIp.get(dupKey) ?? [];
    list.push(ownerName);
    ownersByParkCatIp.set(dupKey, list);

    const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
    const issues = evaluateIpCoherence({
      address: ip.address,
      prefixLength: ip.prefixLength,
      gateway: ip.gateway,
      associatedNetworkCidr: assocNet?.cidr,
      associatedNetworkVlan: assocNet?.vlanId,
      ipVlanId: ip.vlanId,
    });
    for (const iss of issues) {
      findings.push({
        park: parkName,
        severity: iss.severity === 'error' ? 'ERROR / CONFLICTO' : 'AVISO',
        domain: 'Coherencia IPv4 / Gateway',
        element: `${ownerName} (${ip.address}/${ip.prefixLength})`,
        finding: iss.message,
        recommendation: 'Verificar máscara CIDR, gateway o subred VLAN asignada.',
      });
    }
  }

  for (const [dupKey, owners] of ownersByParkCatIp.entries()) {
    if (owners.length > 1) {
      const [instId, , addr] = dupKey.split('::');
      const parkName = instMap.get(instId)?.name ?? '—';
      findings.push({
        park: parkName,
        severity: 'ERROR / DUPLICADA',
        domain: 'Conflicto IP Duplicada',
        element: addr,
        finding: `Dirección IP ${addr} asignada simultáneamente a: ${owners.join(', ')}.`,
        recommendation: 'Corregir colisión IP o separar categoría Local vs NAT.',
      });
    }
  }

  // 4. Enlaces aún en estado Sugerido o Pendiente de validar
  for (const conn of b.connections) {
    if (conn.validationState !== 'confirmed') {
      const parkName = instMap.get(conn.installationId)?.name ?? '—';
      const s = devMap.get(conn.sourceDeviceId)?.name ?? 'Origen';
      const t = devMap.get(conn.targetDeviceId)?.name ?? 'Destino';
      findings.push({
        park: parkName,
        severity: 'SUGERIDO / PENDIENTE',
        domain: 'Topología / Cableado',
        element: `${s} ↔ ${t}`,
        finding: `Enlace en estado «${CONNECTION_STATE_LABELS[conn.validationState]}».`,
        recommendation: 'Confirmar físicamente bocas y enlace en Esquemas.',
      });
    }
  }

  return {
    sheetName: 'Auditoria_Salud_y_Conflictos',
    title: 'Auditoría de Salud, Conflictos IP y Pendientes de Validación',
    subtitle: b.scopeLabel,
    tableName: 'TblAuditoriaSalud',
    columns: [
      { key: 'park', header: 'Instalación', width: 24, pdfWidthMm: 36 },
      { key: 'severity', header: 'Severidad', width: 18, pdfWidthMm: 28, isStatusSemaphore: true },
      { key: 'domain', header: 'Ámbito', width: 22, pdfWidthMm: 32 },
      { key: 'element', header: 'Elemento Afectado', width: 26, pdfWidthMm: 42 },
      { key: 'finding', header: 'Hallazgo Detectado', width: 42, pdfWidthMm: 75 },
      { key: 'recommendation', header: 'Acción Recomendada', width: 36, pdfWidthMm: 64 },
    ],
    rows: findings,
  };
}

/**
 * Dibuja un plano visual vectorial limpio en apaisado del esquema de red de una instalación dentro de un documento jsPDF
 * (funciona en cualquier página de la app sin necesitar tener abierto el lienzo ReactFlow en pantalla!).
 */
function drawInstallationTopologyVectorPageInPdf(params: {
  pdf: jsPDF;
  installation: Installation;
  groups: Group[];
  devices: Device[];
  ipAddresses: IpAddress[];
  connections: Connection[];
  diagram?: Diagram;
  mode: DiagramCabinetViewMode;
  pageNumber: number;
}): void {
  const {
    pdf,
    installation,
    groups,
    devices,
    ipAddresses,
    connections,
    diagram,
    mode,
    pageNumber,
  } = params;

  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const usableW = pageW - margin * 2;
  const headerH = 17;

  const modeLabel =
    mode === 'with_cabinets'
      ? 'Plano de Red — Con Armarios'
      : 'Plano de Red — Esquema Simple / Sin Armarios';

  // Cabecera corporativa
  pdf.setFillColor(15, 23, 42);
  pdf.roundedRect(margin, margin, usableW, headerH, 2, 2, 'F');
  pdf.setTextColor(16, 185, 129);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.text(
    `PSPnet Manager  |  Dossier As-Built — ${installation.name}`,
    margin + 4,
    margin + 6.2
  );
  pdf.setTextColor(241, 245, 249);
  pdf.setFontSize(8.5);
  pdf.text(modeLabel, margin + 4, margin + 12);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(148, 163, 184);
  pdf.text(`Pag. ${pageNumber}`, pageW - margin - 4, margin + 6.2, {
    align: 'right',
  });

  // Caja del lienzo apaisado
  const boxX = margin;
  const boxY = margin + headerH + 3;
  const boxW = usableW;
  const boxH = pageH - boxY - margin;

  pdf.setFillColor(236, 242, 248);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.35);
  pdf.roundedRect(boxX, boxY, boxW, boxH, 2, 2, 'FD');

  const visDevs = devices.filter(
    (d) => !d.isHidden && !d.parentDeviceId && !d.clusterParentId
  );
  if (visDevs.length === 0) {
    pdf.setTextColor(100, 116, 139);
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(10);
    pdf.text(
      'Sin dispositivos visibles registrados en este esquema.',
      boxX + boxW / 2,
      boxY + boxH / 2,
      { align: 'center' }
    );
    return;
  }

  const layouts = diagram ? getDiagramModeNodeLayouts(diagram, mode) : {};
  const visGroups =
    mode === 'with_cabinets' ? groups.filter((g) => !g.hidden) : [];

  // Coordenadas crudas de nodos y armarios (con fallback en rejilla ordenada si aún no se abrió el esquema)
  const devCoords = new Map<
    string,
    { x: number; y: number; w: number; h: number; dev: Device }
  >();
  visDevs.forEach((d, idx) => {
    const l = layouts[d.id];
    const x = l?.x ?? 100 + (idx % 4) * 310;
    const y = l?.y ?? 100 + Math.floor(idx / 4) * 190;
    const w = l?.width ?? (d.role === 'switch' ? 320 : 220);
    const h = l?.height ?? (d.role === 'switch' ? 78 : 115);
    devCoords.set(d.id, { x, y, w, h, dev: d });
  });

  const grpCoords = new Map<
    string,
    { x: number; y: number; w: number; h: number; grp: Group }
  >();
  visGroups.forEach((g, idx) => {
    const l = layouts[g.id];
    if (l) {
      grpCoords.set(g.id, {
        x: l.x,
        y: l.y,
        w: l.width ?? 420,
        h: l.height ?? 270,
        grp: g,
      });
    } else {
      // Ceñir alrededor de sus miembros si tiene
      const members = visDevs
        .filter((d) => d.groupId === g.id)
        .map((d) => devCoords.get(d.id)!);
      if (members.length > 0) {
        const minX = Math.min(...members.map((m) => m.x)) - 28;
        const minY = Math.min(...members.map((m) => m.y)) - 44;
        const maxX = Math.max(...members.map((m) => m.x + m.w)) + 28;
        const maxY = Math.max(...members.map((m) => m.y + m.h)) + 24;
        grpCoords.set(g.id, {
          x: minX,
          y: minY,
          w: maxX - minX,
          h: maxY - minY,
          grp: g,
        });
      } else {
        grpCoords.set(g.id, {
          x: 60 + (idx % 3) * 460,
          y: 60 + Math.floor(idx / 3) * 320,
          w: 380,
          h: 220,
          grp: g,
        });
      }
    }
  });

  // Calcular bounding box total para escalar a página única apaisada
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const item of [...devCoords.values(), ...grpCoords.values()]) {
    if (item.x < minX) minX = item.x;
    if (item.y < minY) minY = item.y;
    if (item.x + item.w > maxX) maxX = item.x + item.w;
    if (item.y + item.h > maxY) maxY = item.y + item.h;
  }

  const worldW = Math.max(300, maxX - minX);
  const worldH = Math.max(200, maxY - minY);
  const padMm = 8;
  const innerW = boxW - padMm * 2;
  const innerH = boxH - padMm * 2;
  const scale = Math.min(innerW / worldW, innerH / worldH);
  const offsetX = boxX + padMm + (innerW - worldW * scale) / 2;
  const offsetY = boxY + padMm + (innerH - worldH * scale) / 2;

  const toMmX = (wx: number) => offsetX + (wx - minX) * scale;
  const toMmY = (wy: number) => offsetY + (wy - minY) * scale;

  // 1. Dibujar recuadros de armarios
  for (const gc of grpCoords.values()) {
    const gx = toMmX(gc.x);
    const gy = toMmY(gc.y);
    const gw = Math.max(24, gc.w * scale);
    const gh = Math.max(16, gc.h * scale);

    pdf.setFillColor(245, 243, 255);
    pdf.setDrawColor(147, 51, 234);
    pdf.setLineWidth(0.45);
    pdf.roundedRect(gx, gy, gw, gh, 2, 2, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(88, 28, 135);
    pdf.text(gc.grp.name.slice(0, 34), gx + 2, gy + 4.5);
  }

  // 2. Dibujar enlaces ortogonales entre dispositivos
  for (const conn of connections) {
    const s = devCoords.get(conn.sourceDeviceId);
    const t = devCoords.get(conn.targetDeviceId);
    if (!s || !t) continue;

    const sx = toMmX(s.x + s.w / 2);
    const sy = toMmY(s.y + s.h / 2);
    const tx = toMmX(t.x + t.w / 2);
    const ty = toMmY(t.y + t.h / 2);
    const midY = (sy + ty) / 2;

    if (conn.mediumType === 'fiber') pdf.setDrawColor(236, 72, 153);
    else if (conn.mediumType === 'serial') pdf.setDrawColor(100, 116, 139);
    else if (conn.isNatLink) pdf.setDrawColor(37, 99, 235);
    else pdf.setDrawColor(16, 185, 129);

    pdf.setLineWidth(0.5);
    pdf.line(sx, sy, sx, midY);
    pdf.line(sx, midY, tx, midY);
    pdf.line(tx, midY, tx, ty);
  }

  // 3. Dibujar tarjetas de dispositivos con nombre, rol y primera IP
  const firstIpByDev = new Map<string, string>();
  for (const ip of ipAddresses) {
    if (!firstIpByDev.has(ip.deviceId)) {
      firstIpByDev.set(ip.deviceId, `${ip.address}/${ip.prefixLength}`);
    }
  }

  for (const dc of devCoords.values()) {
    const dx = toMmX(dc.x);
    const dy = toMmY(dc.y);
    const dw = Math.max(22, dc.w * scale);
    const dh = Math.max(11, dc.h * scale);

    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.4);
    pdf.roundedRect(dx, dy, dw, dh, 1.5, 1.5, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.6);
    pdf.setTextColor(15, 23, 42);
    const maxCh = Math.max(8, Math.floor(dw / 1.6));
    pdf.text(dc.dev.name.slice(0, maxCh), dx + 1.5, dy + 4.2);

    if (dh >= 13) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(5.6);
      pdf.setTextColor(71, 85, 105);
      pdf.text(getRoleLabel(dc.dev.role).slice(0, maxCh), dx + 1.5, dy + 7.6);
    }
    const ipTxt = firstIpByDev.get(dc.dev.id);
    if (ipTxt && dh >= 16) {
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(5.6);
      pdf.setTextColor(5, 150, 105);
      pdf.text(ipTxt.slice(0, maxCh + 2), dx + 1.5, dy + 10.8);
    }
  }
}

/**
 * SECCIÓN 3.1: Dossier Técnico Integral As-Built en PDF (con portada ejecutiva, tablas completas y planos visuales de esquemas en apaisado!)
 */
export async function buildAsBuiltIntegralDossierPdfForInstallation(
  installationId: string,
  database: PSPnetDatabase = db,
  options?: { fastVectorPlansOnly?: boolean }
): Promise<{ fileName: string; bytes: Uint8Array }> {
  const b = await loadScopedBundle([installationId], database);
  const inst = b.installations[0];
  if (!inst) throw new Error('Instalación no encontrada.');

  const grpMap = new Map(b.groups.map((g) => [g.id, g.name]));
  const devMap = new Map(b.devices.map((d) => [d.id, d.name]));
  const primaryDiagram =
    b.diagrams.find((d) => d.isPrimary) ?? b.diagrams[0];

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const usableW = pageW - margin * 2;
  const nowEs = formatDateTimeEs(new Date().toISOString());
  let pageNum = 1;

  // PORTADA EJECUTIVA
  pdf.setFillColor(15, 23, 42);
  pdf.roundedRect(margin, margin, usableW, 46, 3, 3, 'F');
  pdf.setTextColor(16, 185, 129);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text(
    'PSPnet Manager — DOSSIER TECNICO INTEGRAL DE PLANTA (AS-BUILT)',
    margin + 6,
    margin + 12
  );
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(20);
  pdf.text(
    `${inst.name}${inst.code ? ` (${inst.code})` : ''}`,
    margin + 6,
    margin + 25
  );
  pdf.setFontSize(10);
  pdf.setTextColor(203, 213, 225);
  pdf.text(
    `Tipologia: ${INSTALLATION_TYPE_LABELS[inst.type]}   |   Estado: ${VALIDATION_STATUS_LABELS[inst.status]}   |   Emitido (Espana): ${nowEs}`,
    margin + 6,
    margin + 36
  );

  // Ficha técnica resumen en portada
  const evacName = inst.isHeaderSubstation
    ? 'SET de Cabecera'
    : inst.evacuationSubstationId
      ? b.allInstallationsMap.get(inst.evacuationSubstationId)?.name ??
        inst.evacuationSubstationName ??
        '—'
      : inst.evacuationSubstationName || '—';

  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.roundedRect(margin, margin + 54, usableW, 56, 2, 2, 'FD');

  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('Ficha Tecnica General y Resumen de Comunicaciones', margin + 5, margin + 64);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  const realDevs = b.devices.filter((d) => d.role !== 'device_cluster');
  const summaryLines = [
    `Ubicacion / Provincia: ${inst.location || '—'}   |   SET de Evacuacion: ${evacName}`,
    `Potencia Nominal: ${inst.nominalPowerMw ?? '—'} MW   |   Potencia Liberada: ${inst.type === 'substation' ? 'N/A' : `${inst.releasedPowerMw ?? '—'} MW`}`,
    `Armarios y Ubicaciones: ${b.groups.length}   |   Equipos de Red e Inventario: ${realDevs.length}   |   Subredes CIDR / VLAN: ${b.networks.length}`,
    `Direcciones IPv4 Registradas: ${b.ipAddresses.length}   |   Enlaces Topologicos: ${b.connections.length}   |   Aerogeneradores: ${b.windTurbines.length}`,
  ];
  summaryLines.forEach((ln, idx) => {
    pdf.text(ln, margin + 5, margin + 74 + idx * 8);
  });

  // Helper de tablas paginadas internas
  const addSectionTable = (
    subtitle: string,
    cols: Array<{ label: string; w: number }>,
    rows: string[][]
  ) => {
    if (rows.length === 0) return;
    pdf.addPage('a4', 'landscape');
    pageNum += 1;

    const drawBannerAndCols = () => {
      pdf.setFillColor(15, 23, 42);
      pdf.roundedRect(margin, margin, usableW, 16, 2, 2, 'F');
      pdf.setTextColor(16, 185, 129);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(`${inst.name}  —  ${subtitle}`, margin + 4, margin + 6.5);
      pdf.setTextColor(203, 213, 225);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.text(`Pag. ${pageNum}`, pageW - margin - 4, margin + 6.5, {
        align: 'right',
      });

      const thY = margin + 18.5;
      pdf.setFillColor(226, 232, 240);
      pdf.rect(margin, thY, usableW, 7, 'F');
      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.2);
      let cx = margin;
      for (const c of cols) {
        pdf.text(c.label, cx + 1.4, thY + 4.8);
        cx += c.w;
      }
    };

    drawBannerAndCols();
    let ry = margin + 25.5;

    rows.forEach((r, idx) => {
      if (ry + 6.5 > pageH - margin) {
        pdf.addPage('a4', 'landscape');
        pageNum += 1;
        drawBannerAndCols();
        ry = margin + 25.5;
      }
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, ry, usableW, 6.5, 'F');
      }
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.8);
      pdf.setTextColor(30, 41, 59);
      let cx = margin;
      cols.forEach((c, cIdx) => {
        const maxCh = Math.max(6, Math.floor(c.w / 1.68));
        pdf.text((r[cIdx] ?? '').slice(0, maxCh), cx + 1.4, ry + 4.4);
        cx += c.w;
      });
      ry += 6.5;
    });
  };

  // Tablas técnicas del Dossier
  const ipsByDev = new Map<string, string[]>();
  for (const ip of b.ipAddresses) {
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push(`${ip.address}/${ip.prefixLength}`);
    ipsByDev.set(ip.deviceId, arr);
  }

  addSectionTable(
    `1. Resumen de Armarios y Equipos (${realDevs.length})`,
    [
      { label: 'ARMARIO / UBICACION', w: 46 },
      { label: 'DISPOSITIVO', w: 52 },
      { label: 'ROL TECNICO', w: 50 },
      { label: 'PROVEEDOR / MODELO', w: 46 },
      { label: 'DIRECCIONES IPv4', w: 83 },
    ],
    realDevs.map((d) => [
      d.groupId ? grpMap.get(d.groupId) ?? '—' : 'Sin armario',
      d.name,
      getRoleLabel(d.role),
      [d.vendor, d.model].filter(Boolean).join(' ') || '—',
      (ipsByDev.get(d.id) ?? []).join(', ') || '—',
    ])
  );

  addSectionTable(
    `2. Direccionamiento IPv4, Gateways y NAT (${b.ipAddresses.length})`,
    [
      { label: 'DIRECCION IPv4', w: 38 },
      { label: 'MASCARA', w: 38 },
      { label: 'GATEWAY', w: 36 },
      { label: 'DISPOSITIVO', w: 54 },
      { label: 'CATEGORIA / VRF', w: 56 },
      { label: 'VLAN / NOTAS', w: 55 },
    ],
    [...b.ipAddresses]
      .sort((a, c) => a.ipInt - c.ipInt)
      .map((ip) => [
        `${ip.address}/${ip.prefixLength}`,
        prefixToMask(ip.prefixLength),
        ip.gateway || '—',
        devMap.get(ip.deviceId) ?? '—',
        `${IP_CATEGORY_LABELS[ip.category]}${ip.vrfScope ? ` [${ip.vrfScope}]` : ''}`,
        `${ip.vlanId ? `VLAN ${ip.vlanId} ` : ''}${ip.notes || ''}`.trim() || '—',
      ])
  );

  addSectionTable(
    `3. Cableado y Enlaces Topologicos (${b.connections.length})`,
    [
      { label: 'EQUIPO ORIGEN', w: 58 },
      { label: 'BOCA ORIGEN', w: 30 },
      { label: 'EQUIPO DESTINO', w: 58 },
      { label: 'BOCA DESTINO', w: 30 },
      { label: 'MEDIO / PROTOCOLO', w: 56 },
      { label: 'ESTADO', w: 45 },
    ],
    b.connections.map((c) => [
      devMap.get(c.sourceDeviceId) ?? '—',
      c.sourcePortLabel || '—',
      devMap.get(c.targetDeviceId) ?? '—',
      c.targetPortLabel || '—',
      `${CONNECTION_MEDIUM_LABELS[c.mediumType]}${c.isNatLink ? ' · NAT' : ''}`,
      CONNECTION_STATE_LABELS[c.validationState],
    ])
  );

  if (b.windTurbines.length > 0) {
    addSectionTable(
      `4. Parque de Aerogeneradores y Sistemas Ambientales (${b.windTurbines.length})`,
      [
        { label: 'MAQUINA', w: 26 },
        { label: 'TECNOLOGO', w: 40 },
        { label: 'MODELO / PLC', w: 56 },
        { label: 'SW / ALARMAS', w: 50 },
        { label: 'AVIFAUNA', w: 52 },
        { label: 'QUIROPTEROS', w: 53 },
      ],
      [...b.windTurbines]
        .sort((a, c) =>
          a.turbineNumber.localeCompare(c.turbineNumber, 'es', { numeric: true })
        )
        .map((t) => [
          t.turbineNumber,
          t.technologist || '—',
          [t.model, t.plcType].filter(Boolean).join(' / ') || '—',
          [t.swVersion, t.alarmsVersion].filter(Boolean).join(' / ') || '—',
          t.avifaunaMode === 'auto'
            ? `Auto${t.avifaunaTechnologist ? ` (${t.avifaunaTechnologist})` : ''}`
            : t.avifaunaMode === 'manual'
              ? 'Manual'
              : 'No',
          t.hasChiroptera
            ? `Si${t.chiropteraTechnologist ? ` (${t.chiropteraTechnologist})` : ''}`
            : 'No',
        ])
    );
  }

  // PLANOS VISUALES DE ALTA FIDELIDAD RENDERIZADOS EN SEGUNDO PLANO (CON FALLBACK VECTORIAL EN HEADLESS TEST)
  const appSettings = await database.appSettings.get('global');
  const pdfTheme = appSettings?.pdfDefaultTheme ?? 'light';

  const appendHighFidelityOrVectorPlanPage = async (
    targetMode: DiagramCabinetViewMode
  ) => {
    pdf.addPage('a4', 'landscape');
    pageNum += 1;

    const hiFi = options?.fastVectorPlansOnly
      ? null
      : await renderHighFidelityOffscreenDiagramPng({
      groups: b.groups,
      devices: b.devices,
      ipAddresses: b.ipAddresses,
      networks: b.networks,
      connections: b.connections,
      diagram: primaryDiagram,
      settings: appSettings,
      mode: targetMode,
    });

    if (!hiFi) {
      drawInstallationTopologyVectorPageInPdf({
        pdf,
        installation: inst,
        groups: b.groups,
        devices: b.devices,
        ipAddresses: b.ipAddresses,
        connections: b.connections,
        diagram: primaryDiagram,
        mode: targetMode,
        pageNumber: pageNum,
      });
      return;
    }

    const headerH = 17;
    const modeLabel =
      targetMode === 'with_cabinets'
        ? 'Plano de Red de Alta Fidelidad — Con Armarios'
        : 'Plano de Red de Alta Fidelidad — Esquema Simple 3D';

    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin, margin, usableW, headerH, 2, 2, 'F');
    pdf.setTextColor(16, 185, 129);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.text(
      `PSPnet Manager  |  Dossier As-Built — ${inst.name}`,
      margin + 4,
      margin + 6.2
    );
    pdf.setTextColor(241, 245, 249);
    pdf.setFontSize(8.5);
    pdf.text(modeLabel, margin + 4, margin + 12);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(148, 163, 184);
    pdf.text(`Pag. ${pageNum}`, pageW - margin - 4, margin + 6.2, {
      align: 'right',
    });

    const boxX = margin;
    const boxY = margin + headerH + 3;
    const boxW = usableW;
    const boxH = pageH - boxY - margin;

    if (pdfTheme === 'dark') {
      pdf.setFillColor(11, 18, 25);
    } else {
      pdf.setFillColor(226, 232, 240);
    }
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.35);
    pdf.roundedRect(boxX, boxY, boxW, boxH, 2, 2, 'FD');

    const ratio = Math.min((boxW - 4) / hiFi.width, (boxH - 4) / hiFi.height);
    const drawW = hiFi.width * ratio;
    const drawH = hiFi.height * ratio;
    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;

    pdf.addImage(
      hiFi.dataUrl,
      'PNG',
      drawX,
      drawY,
      drawW,
      drawH,
      undefined,
      'FAST'
    );
  };

  await appendHighFidelityOrVectorPlanPage('with_cabinets');
  await appendHighFidelityOrVectorPlanPage('simple');

  const safeSlug = inst.name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 36);
  const stamp = getSpainFileTimestamp(false);
  return {
    fileName: `Dossier_AsBuilt_${safeSlug}_${stamp}.pdf`,
    bytes: new Uint8Array(pdf.output('arraybuffer')),
  };
}

// ============================================================================
// API PÚBLICA DE EXPORTACIÓN INDIVIDUAL Y DE PAQUETE COMPLETO (.ZIP)
// ============================================================================

export async function generateSingleDocumentExportBytes(params: {
  cardId: ExportDocumentCardId;
  format: 'xlsx' | 'pdf';
  targetInstallationIds: string[] | 'all';
  excelStyleMode: ExcelExportStyleMode;
  database?: PSPnetDatabase;
}): Promise<{ fileName: string; bytes: Uint8Array; mimeType: string }> {
  const {
    cardId,
    format,
    targetInstallationIds,
    excelStyleMode,
    database = db,
  } = params;

  const bundle = await loadScopedBundle(targetInstallationIds, database);
  const stamp = getSpainFileTimestamp(false);
  const modeTag = excelStyleMode === 'raw' ? 'Bruto' : 'Ejecutivo';

  if (cardId === 'as_built_integral_dossier') {
    if (bundle.installations.length === 1) {
      const res = await buildAsBuiltIntegralDossierPdfForInstallation(
        bundle.installations[0].id,
        database
      );
      return {
        fileName: res.fileName,
        bytes: res.bytes,
        mimeType: 'application/pdf',
      };
    }
    // Si eligió varias o todas las plantas, empaquetar todos los Dossiers As-Built PDF individuales en un ZIP limpio!
    const zipEntries: ZipArchiveEntryInput[] = [];
    for (const inst of bundle.installations) {
      const res = await buildAsBuiltIntegralDossierPdfForInstallation(
        inst.id,
        database
      );
      zipEntries.push({
        path: `Dossiers_AsBuilt_PDF/${res.fileName}`,
        data: res.bytes,
      });
    }
    return {
      fileName: `Lote_Dossiers_AsBuilt_${bundle.fileScopeSlug}_${stamp}.zip`,
      bytes: buildLocalZipArchiveBytes(zipEntries),
      mimeType: 'application/zip',
    };
  }

  let sheets: TabularSheetPayload[] = [];
  let basePrefix = 'Documento';

  switch (cardId) {
    case 'installations_base':
      sheets = buildInstallationsBaseSheets(bundle);
      basePrefix = 'Instalaciones_y_Parques';
      break;
    case 'inventory_ip_base':
      sheets = buildInventoryAndIpBaseSheets(bundle);
      basePrefix = 'Inventario_y_Direccionamiento_IP';
      break;
    case 'turbines_base':
      sheets = buildTurbinesBaseSheets(bundle);
      basePrefix = 'Parque_de_Aerogeneradores';
      break;
    case 'topology_links_base':
      sheets = buildTopologyAndDiagramsBaseSheets(bundle);
      basePrefix = 'Topologia_y_Enlaces_Esquemas';
      break;
    case 'patching_schedule':
      sheets = [buildPatchingScheduleSheet(bundle)];
      basePrefix = 'Mapa_Cableado_y_Parcheo';
      break;
    case 'nat_firewall_matrix':
      sheets = [buildNatFirewallTelecontrolSheet(bundle)];
      basePrefix = 'Matriz_NAT_Firewalls_Telecontrol';
      break;
    case 'environmental_fauna':
      sheets = [buildEnvironmentalFaunaSheet(bundle)];
      basePrefix = 'Vigilancia_Ambiental_Avifauna_Quiropteros';
      break;
    case 'health_ip_audit':
      sheets = [buildHealthAndIpConflictsSheet(bundle)];
      basePrefix = 'Auditoria_Salud_Conflictos_IP';
      break;
  }

  if (format === 'pdf') {
    const bytes = buildLandscapeTablePdfBytes(sheets[0]);
    return {
      fileName: `${basePrefix}_${bundle.fileScopeSlug}_${stamp}.pdf`,
      bytes,
      mimeType: 'application/pdf',
    };
  }

  const wb = createStyledOrRawWorkbook(sheets, excelStyleMode);
  const bytes = await workbookToUint8Array(wb);
  return {
    fileName: `${basePrefix}_${bundle.fileScopeSlug}_${modeTag}_${stamp}.xlsx`,
    bytes,
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

export async function downloadSingleExportDocument(params: {
  cardId: ExportDocumentCardId;
  format: 'xlsx' | 'pdf';
  targetInstallationIds: string[] | 'all';
  excelStyleMode: ExcelExportStyleMode;
  database?: PSPnetDatabase;
}): Promise<string> {
  const res = await generateSingleDocumentExportBytes(params);
  triggerBinaryDownload(res.bytes, res.fileName, res.mimeType);
  return res.fileName;
}

/**
 * BOTÓN MAESTRO: Construye en memoria el Paquete Completo (.zip) ordenado por carpetas
 * con todos los libros Excel independientes + todos los PDFs + Dossiers As-Built por planta!
 */
export interface BatchExportProgressInfo {
  currentStep: number;
  totalSteps: number;
  label: string;
}

export async function buildMasterDocumentationPackageZip(params: {
  targetInstallationIds: string[] | 'all';
  excelStyleMode: ExcelExportStyleMode;
  database?: PSPnetDatabase;
  onProgress?: (info: BatchExportProgressInfo) => void;
}): Promise<{ fileName: string; bytes: Uint8Array; filesCount: number }> {
  const {
    targetInstallationIds,
    excelStyleMode,
    database = db,
    onProgress,
  } = params;
  const bundle = await loadScopedBundle(targetInstallationIds, database);
  const stamp = getSpainFileTimestamp(false);
  const modeTag = excelStyleMode === 'raw' ? 'Bruto' : 'Ejecutivo';

  const entries: ZipArchiveEntryInput[] = [];

  // 01_Inventarios_Base (4 libros Excel independientes)
  const baseSpecs: Array<[string, TabularSheetPayload[]]> = [
    ['01_Instalaciones_y_Parques', buildInstallationsBaseSheets(bundle)],
    [
      '02_Inventario_y_Direccionamiento_IP',
      buildInventoryAndIpBaseSheets(bundle),
    ],
    ['03_Parque_de_Aerogeneradores', buildTurbinesBaseSheets(bundle)],
    [
      '04_Topologia_y_Enlaces_Esquemas',
      buildTopologyAndDiagramsBaseSheets(bundle),
    ],
  ];

  for (const [prefix, sheets] of baseSpecs) {
    const wb = createStyledOrRawWorkbook(sheets, excelStyleMode);
    entries.push({
      path: `01_Inventarios_Base/${prefix}_${modeTag}_${stamp}.xlsx`,
      data: await workbookToUint8Array(wb),
    });
  }

  // 02_Ingenieria_Ciberseguridad_y_Ambiental (Excel + PDF)
  const sec2Specs: Array<[string, TabularSheetPayload]> = [
    ['Mapa_Cableado_y_Parcheo', buildPatchingScheduleSheet(bundle)],
    [
      'Matriz_NAT_Firewalls_Telecontrol',
      buildNatFirewallTelecontrolSheet(bundle),
    ],
    [
      'Vigilancia_Ambiental_Avifauna_Quiropteros',
      buildEnvironmentalFaunaSheet(bundle),
    ],
  ];

  for (const [prefix, sheet] of sec2Specs) {
    const wb = createStyledOrRawWorkbook([sheet], excelStyleMode);
    entries.push({
      path: `02_Ingenieria_Ciberseguridad_y_Ambiental/${prefix}_${modeTag}_${stamp}.xlsx`,
      data: await workbookToUint8Array(wb),
    });
    entries.push({
      path: `02_Ingenieria_Ciberseguridad_y_Ambiental/${prefix}_${stamp}.pdf`,
      data: buildLandscapeTablePdfBytes(sheet),
    });
  }

  // 03_Entregables_Ejecutivos_y_Calidad (Auditoría Salud Excel + PDF + Dossier As-Built PDF por cada instalación seleccionada)
  const healthSheet = buildHealthAndIpConflictsSheet(bundle);
  const healthWb = createStyledOrRawWorkbook([healthSheet], excelStyleMode);
  entries.push({
    path: `03_Entregables_Ejecutivos_y_Calidad/Auditoria_Salud_Conflictos_IP_${modeTag}_${stamp}.xlsx`,
    data: await workbookToUint8Array(healthWb),
  });
  entries.push({
    path: `03_Entregables_Ejecutivos_y_Calidad/Auditoria_Salud_Conflictos_IP_${stamp}.pdf`,
    data: buildLandscapeTablePdfBytes(healthSheet),
  });

  const fastVectorBatch = bundle.installations.length > 15;
  const totalInsts = bundle.installations.length;
  for (let i = 0; i < totalInsts; i += 1) {
    const inst = bundle.installations[i];
    onProgress?.({
      currentStep: i + 1,
      totalSteps: Math.max(1, totalInsts),
      label: `Generando Dossier As-Built (${i + 1} de ${totalInsts}): ${inst.name}`,
    });
    const dossier = await buildAsBuiltIntegralDossierPdfForInstallation(
      inst.id,
      database,
      { fastVectorPlansOnly: fastVectorBatch }
    );
    entries.push({
      path: `03_Entregables_Ejecutivos_y_Calidad/Dossiers_AsBuilt_Planta/${dossier.fileName}`,
      data: dossier.bytes,
    });
    if (i % 10 === 9) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  // 00_Libro_Maestro_Consolidado_PSPnet.xlsx (en la raíz del ZIP con Portada, Dashboard con gráficos y TODAS las pestañas del resto de Excels!)
  const allUnifiedSheets: TabularSheetPayload[] = [
    ...buildInstallationsBaseSheets(bundle),
    ...buildInventoryAndIpBaseSheets(bundle),
    ...buildTurbinesBaseSheets(bundle),
    ...buildTopologyAndDiagramsBaseSheets(bundle),
    buildPatchingScheduleSheet(bundle),
    buildNatFirewallTelecontrolSheet(bundle),
    buildEnvironmentalFaunaSheet(bundle),
    healthSheet,
  ];

  const masterConsolidatedWb = buildConsolidatedMasterExcelWorkbook({
    scopeLabel: bundle.scopeLabel,
    installations: bundle.installations,
    devices: bundle.devices,
    ipAddresses: bundle.ipAddresses,
    networks: bundle.networks,
    connections: bundle.connections,
    windTurbines: bundle.windTurbines,
    roleLabelResolver: getRoleLabel,
    allDataSheets: allUnifiedSheets,
  });

  entries.unshift({
    path: `00_Libro_Maestro_Consolidado_PSPnet_${bundle.fileScopeSlug}_${stamp}.xlsx`,
    data: await workbookToUint8Array(masterConsolidatedWb),
  });

  return {
    fileName: `Paquete_Documental_PSPnet_${bundle.fileScopeSlug}_${modeTag}_${stamp}.zip`,
    bytes: buildLocalZipArchiveBytes(entries),
    filesCount: entries.length,
  };
}

export async function downloadMasterDocumentationPackageZip(params: {
  targetInstallationIds: string[] | 'all';
  excelStyleMode: ExcelExportStyleMode;
  database?: PSPnetDatabase;
  onProgress?: (info: BatchExportProgressInfo) => void;
}): Promise<{ fileName: string; filesCount: number }> {
  const res = await buildMasterDocumentationPackageZip(params);
  triggerBinaryDownload(res.bytes, res.fileName, 'application/zip');
  return { fileName: res.fileName, filesCount: res.filesCount };
}
