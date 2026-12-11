import ExcelJS from 'exceljs';
import {
  CONNECTION_MEDIUM_LABELS,
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORY_LABELS,
  VALIDATION_STATUS_LABELS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type {
  Connection,
  Device,
  Installation,
  IpAddress,
  Network,
  WindTurbine,
} from '../../domain/models/entities';
import { formatDateTimeEs } from '../../utils/sanitize';
import {
  createStyledOrRawWorkbook,
  type TabularSheetPayload,
} from './documentExportEngine';

interface DashboardChartSeriesItem {
  label: string;
  value: number;
  color: string;
}

function tryRenderCanvasPngBase64(
  width: number,
  height: number,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(2, 2);
    drawFn(ctx, width, height);
    const url = canvas.toDataURL('image/png');
    return url && url.startsWith('data:image/png;base64,') ? url : null;
  } catch {
    return null;
  }
}

function drawCardFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  subtitle: string
) {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, 42);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(0, 40, w, 3);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px Calibri, Arial, sans-serif';
  ctx.fillText(title, 14, 19);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px Calibri, Arial, sans-serif';
  ctx.fillText(subtitle, 14, 34);
}

/**
 * Gráfico Tipo 1: Gráfico de Anillo (Donut Chart) — Distribución por Tipología / Estado
 */
function renderDonutChartPng(
  title: string,
  subtitle: string,
  items: DashboardChartSeriesItem[]
): string | null {
  return tryRenderCanvasPngBase64(480, 270, (ctx, w, h) => {
    drawCardFrame(ctx, w, h, title, subtitle);
    const total = items.reduce((acc, it) => acc + it.value, 0);
    const cx = 135;
    const cy = 156;
    const outerR = 76;
    const innerR = 44;

    if (total <= 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
    } else {
      let angle = -Math.PI / 2;
      for (const it of items) {
        if (it.value <= 0) continue;
        const slice = (it.value / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, outerR, angle, angle + slice);
        ctx.closePath();
        ctx.fillStyle = it.color;
        ctx.fill();
        angle += slice;
      }
    }

    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px Calibri, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(total), cx, cy + 4);
    ctx.font = '10px Calibri, Arial, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.fillText('TOTAL', cx, cy + 18);
    ctx.textAlign = 'left';

    // Leyenda derecha
    let ly = 74;
    for (const it of items.slice(0, 7)) {
      const pct = total > 0 ? Math.round((it.value / total) * 100) : 0;
      ctx.fillStyle = it.color;
      ctx.fillRect(245, ly - 9, 12, 12);
      ctx.fillStyle = '#1e293b';
      ctx.font = 'bold 11.5px Calibri, Arial, sans-serif';
      ctx.fillText(`${it.label.slice(0, 22)}`, 264, ly + 1);
      ctx.fillStyle = '#0f766e';
      ctx.fillText(`${it.value} (${pct}%)`, 412, ly + 1);
      ly += 25;
    }
  });
}

/**
 * Gráfico Tipo 2: Gráfico de Barras Horizontales — Top Dispositivos por Rol Técnico
 */
function renderHorizontalBarsChartPng(
  title: string,
  subtitle: string,
  items: DashboardChartSeriesItem[]
): string | null {
  return tryRenderCanvasPngBase64(480, 270, (ctx, w, h) => {
    drawCardFrame(ctx, w, h, title, subtitle);
    const top = items.slice(0, 6);
    const maxVal = Math.max(1, ...top.map((i) => i.value));

    let y = 66;
    for (const it of top) {
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 11px Calibri, Arial, sans-serif';
      ctx.fillText(it.label.slice(0, 22), 16, y + 12);

      const barX = 168;
      const maxBarW = 250;
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(barX, y, maxBarW, 17);

      const bw = Math.max(4, (it.value / maxVal) * maxBarW);
      ctx.fillStyle = it.color;
      ctx.fillRect(barX, y, bw, 17);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px Calibri, Arial, sans-serif';
      ctx.fillText(String(it.value), barX + bw + 8, y + 13);
      y += 32;
    }
  });
}

/**
 * Gráfico Tipo 3: Gráfico de Columnas Verticales — Direccionamiento IPv4 y Medios de Enlace
 */
function renderVerticalColumnsChartPng(
  title: string,
  subtitle: string,
  items: DashboardChartSeriesItem[]
): string | null {
  return tryRenderCanvasPngBase64(480, 270, (ctx, w, h) => {
    drawCardFrame(ctx, w, h, title, subtitle);
    const cols = items.slice(0, 6);
    const maxVal = Math.max(1, ...cols.map((i) => i.value));
    const baseLineY = 224;
    const maxColH = 140;

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(24, baseLineY);
    ctx.lineTo(w - 20, baseLineY);
    ctx.stroke();

    const stepX = (w - 60) / Math.max(1, cols.length);
    cols.forEach((it, idx) => {
      const colW = Math.min(44, stepX - 18);
      const x = 36 + idx * stepX + (stepX - colW) / 2;
      const ch = it.value > 0 ? Math.max(6, (it.value / maxVal) * maxColH) : 2;
      const y = baseLineY - ch;

      ctx.fillStyle = it.color;
      ctx.fillRect(x, y, colW, ch);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11px Calibri, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(it.value), x + colW / 2, y - 6);

      ctx.fillStyle = '#475569';
      ctx.font = '10px Calibri, Arial, sans-serif';
      ctx.fillText(it.label.slice(0, 12), x + colW / 2, baseLineY + 16);
    });
    ctx.textAlign = 'left';
  });
}

/**
 * Gráfico Tipo 4: Gráfico de Tarta Sectorial + Barra Apilada — Estado Documental y Tecnólogos Eólicos
 */
function renderStackedAndPieChartPng(
  title: string,
  subtitle: string,
  statusItems: DashboardChartSeriesItem[],
  techItems: DashboardChartSeriesItem[]
): string | null {
  return tryRenderCanvasPngBase64(480, 270, (ctx, w, h) => {
    drawCardFrame(ctx, w, h, title, subtitle);

    // Barra horizontal 100% apilada de estados de validación arriba
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 11px Calibri, Arial, sans-serif';
    ctx.fillText('Progreso de Validación Documental de Plantas:', 16, 66);

    const totalSt = Math.max(
      1,
      statusItems.reduce((a, b) => a + b.value, 0)
    );
    let curX = 16;
    const totalBarW = w - 32;
    for (const st of statusItems) {
      if (st.value <= 0) continue;
      const segW = (st.value / totalSt) * totalBarW;
      ctx.fillStyle = st.color;
      ctx.fillRect(curX, 74, segW, 20);
      curX += segW;
    }

    let lx = 16;
    for (const st of statusItems) {
      ctx.fillStyle = st.color;
      ctx.fillRect(lx, 102, 10, 10);
      ctx.fillStyle = '#334155';
      ctx.font = '10.5px Calibri, Arial, sans-serif';
      ctx.fillText(`${st.label}: ${st.value}`, lx + 14, 111);
      lx += 150;
    }

    // Mini gráfico de sectores (Pie) abajo para reparto de Aerogeneradores por Tecnólogo
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 11px Calibri, Arial, sans-serif';
    ctx.fillText('Reparto de Aerogeneradores por Tecnólogo:', 16, 136);

    const totalTb = techItems.reduce((a, b) => a + b.value, 0);
    const pcx = 92;
    const pcy = 198;
    const pr = 50;

    if (totalTb <= 0) {
      ctx.beginPath();
      ctx.arc(pcx, pcy, pr, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
    } else {
      let ang = -Math.PI / 2;
      for (const t of techItems) {
        if (t.value <= 0) continue;
        const sl = (t.value / totalTb) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(pcx, pcy);
        ctx.arc(pcx, pcy, pr, ang, ang + sl);
        ctx.closePath();
        ctx.fillStyle = t.color;
        ctx.fill();
        ang += sl;
      }
    }

    let ty = 156;
    for (const t of techItems.slice(0, 5)) {
      ctx.fillStyle = t.color;
      ctx.fillRect(172, ty - 9, 11, 11);
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 11px Calibri, Arial, sans-serif';
      ctx.fillText(`${t.label.slice(0, 20)}: ${t.value} aeros`, 189, ty);
      ty += 22;
    }
  });
}

export function buildConsolidatedMasterExcelWorkbook(params: {
  scopeLabel: string;
  installations: Installation[];
  devices: Device[];
  ipAddresses: IpAddress[];
  networks: Network[];
  connections: Connection[];
  windTurbines: WindTurbine[];
  roleLabelResolver: (role: DeviceRole | string) => string;
  allDataSheets: TabularSheetPayload[];
}): ExcelJS.Workbook {
  const {
    scopeLabel,
    installations,
    devices,
    ipAddresses,
    networks,
    connections,
    windTurbines,
    roleLabelResolver,
    allDataSheets,
  } = params;

  // Primero creamos un workbook base con Portada + Dashboard, y después volcamos todas las pestañas de datos con formato Ejecutivo!
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';
  const nowEs = formatDateTimeEs(new Date().toISOString());

  const realDevices = devices.filter((d) => d.role !== 'device_cluster');
  const totalNominalMw = installations.reduce(
    (acc, i) => acc + (i.nominalPowerMw ?? 0),
    0
  );

  // ==========================================================================
  // PESTAÑA 1: PORTADA (COVER) EJECUTIVA CON ÍNDICE HIPERVINCULADO
  // ==========================================================================
  const wsCover = wb.addWorksheet('Portada', {
    properties: { tabColor: { argb: 'FF0F172A' } },
    views: [{ showGridLines: false }],
  });

  wsCover.columns = [
    { width: 4 },
    { width: 28 },
    { width: 28 },
    { width: 28 },
    { width: 28 },
    { width: 34 },
    { width: 4 },
  ];

  // Banner principal de portada (B2:F6)
  wsCover.mergeCells('B2:F3');
  const heroTitle = wsCover.getCell('B2');
  heroTitle.value = 'PSPnet Manager — LIBRO MAESTRO CONSOLIDADO DE RED Y ACTIVOS RENOVABLES';
  heroTitle.font = {
    name: 'Calibri',
    bold: true,
    size: 16,
    color: { argb: 'FFFFFFFF' },
  };
  heroTitle.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  heroTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 2 };
  wsCover.getRow(2).height = 26;
  wsCover.getRow(3).height = 24;

  wsCover.mergeCells('B4:F5');
  const heroSub = wsCover.getCell('B4');
  heroSub.value = `Alcance del Paquete: ${scopeLabel}   |   Generado (Hora oficial España): ${nowEs}`;
  heroSub.font = {
    name: 'Calibri',
    bold: true,
    size: 11,
    color: { argb: 'FF10B981' },
  };
  heroSub.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' },
  };
  heroSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 2 };
  wsCover.getRow(4).height = 20;
  wsCover.getRow(5).height = 20;

  // Tarjetas KPI en Portada (Filas 7-8)
  const kpiCards = [
    { col: 'B', label: 'INSTALACIONES', val: installations.length, color: 'FF0F766E' },
    { col: 'C', label: 'POTENCIA NOMINAL', val: `${Math.round(totalNominalMw * 100) / 100} MW`, color: 'FF0284C7' },
    { col: 'D', label: 'DISPOSITIVOS RED', val: realDevices.length, color: 'FF4F46E5' },
    { col: 'E', label: 'DIRECCIONES IPv4', val: ipAddresses.length, color: 'FFD97706' },
    { col: 'F', label: 'AEROS / ENLACES', val: `${windTurbines.length} aeros · ${connections.length} enl.`, color: 'FF7C3AED' },
  ];

  wsCover.getRow(7).height = 19;
  wsCover.getRow(8).height = 28;
  for (const kpi of kpiCards) {
    const cTop = wsCover.getCell(`${kpi.col}7`);
    cTop.value = kpi.label;
    cTop.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FFFFFFFF' } };
    cTop.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: kpi.color } };
    cTop.alignment = { vertical: 'middle', horizontal: 'center' };

    const cVal = wsCover.getCell(`${kpi.col}8`);
    cVal.value = kpi.val;
    cVal.font = { name: 'Calibri', bold: true, size: 14, color: { argb: 'FF0F172A' } };
    cVal.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cVal.alignment = { vertical: 'middle', horizontal: 'center' };
    cVal.border = {
      bottom: { style: 'medium', color: { argb: kpi.color } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  }

  // Índice navegable de pestañas (a partir de B10)
  wsCover.mergeCells('B10:F10');
  const tocHdr = wsCover.getCell('B10');
  tocHdr.value = 'ÍNDICE NAVEGABLE DE PESTAÑAS DEL LIBRO MAESTRO (PULSA PARA IR A CADA HOJA)';
  tocHdr.font = { name: 'Calibri', bold: true, size: 10.5, color: { argb: 'FFFFFFFF' } };
  tocHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  tocHdr.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsCover.getRow(10).height = 24;

  const indexEntries = [
    {
      sheet: 'Dashboard',
      title: 'Cuadro de Mando Visual (Dashboard con Gráficos)',
      rowsCount: 'KPIs + 4 Gráficos',
    },
    ...allDataSheets.map((s) => ({
      sheet: s.sheetName.slice(0, 31),
      title: s.title,
      rowsCount: `${s.rows.length} registros`,
    })),
  ];

  indexEntries.forEach((entry, idx) => {
    const rNum = 11 + idx;
    wsCover.getRow(rNum).height = 21;
    const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';

    const cNum = wsCover.getCell(`B${rNum}`);
    cNum.value = {
      text: `➜  ${entry.sheet}`,
      hyperlink: `#'${entry.sheet}'!A1`,
    };
    cNum.font = {
      name: 'Calibri',
      bold: true,
      underline: true,
      size: 10,
      color: { argb: 'FF0284C7' },
    };
    cNum.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cNum.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    wsCover.mergeCells(`C${rNum}:E${rNum}`);
    const cDesc = wsCover.getCell(`C${rNum}`);
    cDesc.value = entry.title;
    cDesc.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
    cDesc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cDesc.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    const cCnt = wsCover.getCell(`F${rNum}`);
    cCnt.value = entry.rowsCount;
    cCnt.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF0F766E' } };
    cCnt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cCnt.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  // ==========================================================================
  // PESTAÑA 2: DASHBOARD EJECUTIVO CON GRÁFICOS DE DIFERENTES TIPOS + TABLAS KPI
  // ==========================================================================
  const wsDash = wb.addWorksheet('Dashboard', {
    properties: { tabColor: { argb: 'FF0284C7' } },
    views: [{ showGridLines: false }],
  });

  wsDash.columns = [
    { width: 3 },
    { width: 24 },
    { width: 14 },
    { width: 18 },
    { width: 22 },
    { width: 4 },
    { width: 24 },
    { width: 14 },
    { width: 18 },
    { width: 22 },
    { width: 3 },
  ];

  wsDash.mergeCells('B2:J2');
  wsDash.getRow(2).height = 28;
  const dashBanner = wsDash.getCell('B2');
  dashBanner.value = `DASHBOARD EJECUTIVO Y ANALÍTICA VISUAL DE RED — ${scopeLabel.toUpperCase()}`;
  dashBanner.font = { name: 'Calibri', bold: true, size: 13.5, color: { argb: 'FFFFFFFF' } };
  dashBanner.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  dashBanner.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  wsDash.mergeCells('B3:J3');
  wsDash.getRow(3).height = 19;
  const dashSub = wsDash.getCell('B3');
  dashSub.value = `Resumen consolidado: ${installations.length} planta(s) · ${realDevices.length} equipos · ${ipAddresses.length} IPs · ${networks.length} subredes CIDR · ${connections.length} enlaces · ${windTurbines.length} aerogeneradores`;
  dashSub.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF065F46' } };
  dashSub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  dashSub.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  // Preparar series para los 4 gráficos distintos
  const palette = [
    '#10b981',
    '#0284c7',
    '#f59e0b',
    '#8b5cf6',
    '#ec4899',
    '#14b8a6',
    '#ef4444',
  ];

  // Serie 1: Instalaciones por Tipología
  const byTypeMap = new Map<string, number>();
  for (const inst of installations) {
    const lbl = INSTALLATION_TYPE_LABELS[inst.type];
    byTypeMap.set(lbl, (byTypeMap.get(lbl) ?? 0) + 1);
  }
  const typeSeries: DashboardChartSeriesItem[] = Array.from(byTypeMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], i) => ({
      label,
      value,
      color: palette[i % palette.length],
    }));

  // Serie 2: Top Roles de Dispositivos
  const byRoleMap = new Map<string, number>();
  for (const d of realDevices) {
    const lbl = roleLabelResolver(d.role);
    byRoleMap.set(lbl, (byRoleMap.get(lbl) ?? 0) + 1);
  }
  const roleSeries: DashboardChartSeriesItem[] = Array.from(byRoleMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], i) => ({
      label,
      value,
      color: palette[i % palette.length],
    }));

  // Serie 3: Categorías IPv4 + Medios de Enlace
  const ipAndConnSeries: DashboardChartSeriesItem[] = [
    {
      label: 'IP Local',
      value: ipAddresses.filter((i) => i.category === 'local').length,
      color: '#eab308',
    },
    {
      label: 'IP Corp/NAT',
      value: ipAddresses.filter((i) => i.category === 'nat_corporate').length,
      color: '#0284c7',
    },
    {
      label: 'IP TSO/Gest.',
      value: ipAddresses.filter(
        (i) => i.category === 'tso_telecontrol' || i.category === 'management'
      ).length,
      color: '#8b5cf6',
    },
    {
      label: 'Enl. Cobre',
      value: connections.filter((c) => c.mediumType === 'ethernet').length,
      color: '#10b981',
    },
    {
      label: 'Enl. Fibra',
      value: connections.filter((c) => c.mediumType === 'fiber').length,
      color: '#ec4899',
    },
    {
      label: 'Enl. Serie',
      value: connections.filter((c) => c.mediumType === 'serial').length,
      color: '#64748b',
    },
  ];

  // Serie 4: Estado Documental + Tecnólogos Eólicos
  const statusSeries: DashboardChartSeriesItem[] = [
    {
      label: VALIDATION_STATUS_LABELS.validated,
      value: installations.filter((i) => i.status === 'validated').length,
      color: '#10b981',
    },
    {
      label: VALIDATION_STATUS_LABELS.pending_review,
      value: installations.filter((i) => i.status === 'pending_review').length,
      color: '#f59e0b',
    },
    {
      label: VALIDATION_STATUS_LABELS.in_preparation,
      value: installations.filter((i) => i.status === 'in_preparation').length,
      color: '#64748b',
    },
  ];

  const byTechMap = new Map<string, number>();
  for (const tb of windTurbines) {
    const tName = tb.technologist.trim() || 'Sin tecnólogo';
    byTechMap.set(tName, (byTechMap.get(tName) ?? 0) + 1);
  }
  const techSeries: DashboardChartSeriesItem[] = Array.from(byTechMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], i) => ({
      label,
      value,
      color: palette[i % palette.length],
    }));

  // Reservar alturas limpias para el mosaico 2x2 de gráficos visuales (filas 5..30)
  for (let r = 5; r <= 30; r += 1) {
    wsDash.getRow(r).height = 19;
  }

  const chart1Png = renderDonutChartPng(
    '1. Instalaciones por Tipología (Gráfico de Anillo)',
    'Distribución tecnológica de plantas en el alcance seleccionado',
    typeSeries
  );
  const chart2Png = renderHorizontalBarsChartPng(
    '2. Top Equipos de Red por Tipo (Barras Horizontales)',
    'Recuento de dispositivos activos por rol técnico',
    roleSeries
  );
  const chart3Png = renderVerticalColumnsChartPng(
    '3. Direccionamiento IPv4 y Medios Físicos (Columnas)',
    'Comparativa de IPs Locales/NAT y enlaces Ethernet/Fibra/Serie',
    ipAndConnSeries
  );
  const chart4Png = renderStackedAndPieChartPng(
    '4. Estado de Validación y Tecnólogos Eólicos (Apilado + Sectorial)',
    'Progreso documental y reparto de máquinas por fabricante',
    statusSeries,
    techSeries
  );

  if (chart1Png) {
    const id1 = wb.addImage({ base64: chart1Png, extension: 'png' });
    wsDash.addImage(id1, 'B5:E16');
  }
  if (chart2Png) {
    const id2 = wb.addImage({ base64: chart2Png, extension: 'png' });
    wsDash.addImage(id2, 'G5:J16');
  }
  if (chart3Png) {
    const id3 = wb.addImage({ base64: chart3Png, extension: 'png' });
    wsDash.addImage(id3, 'B18:E29');
  }
  if (chart4Png) {
    const id4 = wb.addImage({ base64: chart4Png, extension: 'png' });
    wsDash.addImage(id4, 'G18:J29');
  }

  // Tablas analíticas de respaldo con barras de datos Unicode debajo del mosaico de gráficos (a partir de fila 32)
  const writeMiniBarTable = (
    startColIdx: number,
    startRow: number,
    tableTitle: string,
    series: DashboardChartSeriesItem[]
  ) => {
    const maxV = Math.max(1, ...series.map((s) => s.value));
    const totalV = Math.max(
      1,
      series.reduce((a, b) => a + b.value, 0)
    );

    const hdrRow = wsDash.getRow(startRow);
    hdrRow.height = 22;
    const labels = [tableTitle, 'CANTIDAD', '% TOTAL', 'BARRA VISUAL'];
    labels.forEach((lbl, offset) => {
      const cell = hdrRow.getCell(startColIdx + offset);
      cell.value = lbl;
      cell.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: offset === 1 || offset === 2 ? 'right' : 'left', indent: 1 };
    });

    series.slice(0, 8).forEach((item, idx) => {
      const r = wsDash.getRow(startRow + 1 + idx);
      r.height = 19;
      const blocks = Math.max(1, Math.round((item.value / maxV) * 14));
      const barStr = '█'.repeat(blocks);
      const pctStr = `${Math.round((item.value / totalV) * 100)} %`;

      const c1 = r.getCell(startColIdx);
      c1.value = item.label;
      c1.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF1E293B' } };

      const c2 = r.getCell(startColIdx + 1);
      c2.value = item.value;
      c2.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF0F172A' } };
      c2.alignment = { horizontal: 'right' };

      const c3 = r.getCell(startColIdx + 2);
      c3.value = pctStr;
      c3.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF475569' } };
      c3.alignment = { horizontal: 'right' };

      const c4 = r.getCell(startColIdx + 3);
      c4.value = item.value > 0 ? barStr : '—';
      c4.font = {
        name: 'Calibri',
        bold: true,
        size: 9.5,
        color: { argb: `FF${item.color.replace('#', '').toUpperCase()}` },
      };

      for (let off = 0; off < 4; off += 1) {
        r.getCell(startColIdx + off).border = {
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
    });
  };

  writeMiniBarTable(2, 32, 'DESGLOSE POR TIPOLOGÍA', typeSeries);
  writeMiniBarTable(7, 32, 'TOP DISPOSITIVOS POR ROL', roleSeries);
  writeMiniBarTable(
    2,
    43,
    'DIRECCIONAMIENTO IP Y MEDIOS',
    [
      ...Object.entries(IP_CATEGORY_LABELS).map(([k, lbl], idx) => ({
        label: lbl,
        value: ipAddresses.filter((i) => i.category === k).length,
        color: palette[idx % palette.length],
      })),
      ...Object.entries(CONNECTION_MEDIUM_LABELS).map(([k, lbl], idx) => ({
        label: `Medio: ${lbl}`,
        value: connections.filter((c) => c.mediumType === k).length,
        color: palette[(idx + 3) % palette.length],
      })),
    ].filter((x) => x.value > 0)
  );
  writeMiniBarTable(
    7,
    43,
    'ESTADO DOCUMENTAL Y TECNÓLOGOS',
    [...statusSeries, ...techSeries.slice(0, 5)]
  );

  // ==========================================================================
  // PESTAÑAS 3..N: VOLCAR TODAS LAS HOJAS DEL RESTO DE EXCELS CON FORMATO EJECUTIVO
  // ==========================================================================
  const dataWb = createStyledOrRawWorkbook(allDataSheets, 'executive');
  for (const srcWs of dataWb.worksheets) {
    const dstWs = wb.addWorksheet(srcWs.name, {
      properties: srcWs.properties,
      views: srcWs.views,
    });

    dstWs.columns = srcWs.columns.map((c) => ({
      key: c.key,
      width: c.width,
    }));

    srcWs.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const dstRow = dstWs.getRow(rowNumber);
      dstRow.height = row.height;
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const dstCell = dstRow.getCell(colNumber);
        dstCell.value = cell.value;
        dstCell.style = { ...cell.style };
      });
    });

    // Replicar celdas combinadas de cabecera (A1:last1, A2:last2) y autofiltro en fila 4
    const colCount = Math.max(1, srcWs.columns.length);
    if (colCount > 1) {
      const lastLetter = dstWs.getColumn(colCount).letter;
      dstWs.mergeCells(`A1:${lastLetter}1`);
      dstWs.mergeCells(`A2:${lastLetter}2`);
      dstWs.autoFilter = `A4:${lastLetter}${Math.max(5, srcWs.rowCount)}`;
    }
  }

  return wb;
}
