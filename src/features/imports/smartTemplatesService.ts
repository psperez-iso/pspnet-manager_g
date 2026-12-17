import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import {
  computeNetworkFromIpAndPrefix,
  isValidIpv4,
  parseIpv4ToInt,
  parsePrefixOrMask,
  recoverExcelDotStrippedIpv4,
} from '../../domain/ipv4/ipv4Engine';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEVICE_ROLE_LABELS,
  SELECTABLE_DEVICE_ROLES,
  WIND_TECHNOLOGISTS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type {
  Device,
  Group,
  Installation,
  IpAddress,
  NetworkInterface,
  WindTurbine,
} from '../../domain/models/entities';
import type { CreateInstallationInput } from '../../domain/models/schemas';
import { db, type PSPnetDatabase } from '../../storage/db';
import { appActionUndoService } from '../../storage/appActionUndoService';
import { deletionUndoManager } from '../../storage/repositories/deletionUndoService';
import {
  installationRepository,
  type UpdateInstallationPatch,
} from '../../storage/repositories/installationRepository';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from '../../storage/repositories/versioningHelper';
import {
  extractTurbineOrdinal,
  formatCanonicalTurbineCode,
  normalizeTurbineUniqueKey,
  syncInstallationToWindTurbines,
  syncWindTurbinesToInstallation,
} from '../../storage/repositories/windFarmSyncHelper';
import { generateId, nowIso } from '../../utils/id';
import {
  getSpainFileTimestamp,
  normalizeForSearch,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';

export type InstallationTemplateKind = 'wind' | 'pv' | 'substation';

export type DuplicateResolutionMode =
  | 'block_until_resolved'
  | 'update_existing'
  | 'skip_row';

export interface DiffChangeEntry {
  key: string;
  rowIndex: number;
  action: 'add' | 'modify' | 'delete' | 'unchanged';
  title: string;
  detail: string;
  targetEntityId?: string;
  /** Si coincide con un elemento ya existente o está repetido dentro del propio Excel */
  duplicateKind?: 'existing_in_db' | 'duplicate_in_excel';
  duplicateResolution?: DuplicateResolutionMode;
  validationErrors: string[];
  validationWarnings?: string[];
  payload: Record<string, unknown>;
}

export interface SmartDiffPlan {
  domain: 'network' | 'installations' | 'turbines';
  installationKind?: InstallationTemplateKind;
  targetInstallationId?: string;
  targetInstallationName: string;
  targetInstallationExists: boolean;
  entries: DiffChangeEntry[];
  deleted: DiffChangeEntry[];
}

function prefixToDottedMask(prefixLength: number): string {
  const spec = computeNetworkFromIpAndPrefix(0, prefixLength);
  return spec.subnetMask;
}

export function normalizeEthPortLabel(raw: string | number | undefined | null): string | undefined {
  const clean = sanitizeText(String(raw ?? ''));
  if (!clean) return undefined;
  if (/^\d{1,2}$/.test(clean)) {
    return `ETH ${Number(clean)}`;
  }
  const ethM = clean.match(/^eth\s*0*(\d{1,2})$/i);
  if (ethM) {
    return `ETH ${Number(ethM[1])}`;
  }
  return clean.toUpperCase();
}

function portLabelToTemplateCellValue(portLabel?: string): number | string {
  if (!portLabel) return '';
  const m = portLabel.trim().match(/^eth\s*0*(\d{1,2})$/i);
  if (m) return Number(m[1]);
  if (/^\d{1,2}$/.test(portLabel.trim())) return Number(portLabel.trim());
  return portLabel.trim();
}

function getSafeRoleLabel(role: DeviceRole | string): string {
  return role in DEVICE_ROLE_LABELS
    ? DEVICE_ROLE_LABELS[role as DeviceRole]
    : role;
}

/**
 * Normaliza cabeceras de Excel limpiando asteriscos, símbolos ordinales (`º`, `°`), signos y espacios
 * para que `Nº Aeros*`, `N° Aeros`, `No. Aeros` coincidan siempre con `'n aeros'`.
 */
export function normalizeExcelHeaderKey(rawHeader: string): string {
  return normalizeForSearch(rawHeader)
    .replace(/[º°]/g, '')
    .replace(/[*.:()/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseNumericTurbineToAeCode(
  raw: string,
  totalHint = 99
): { canonicalCode: string; rawNumber?: number; error?: string } {
  const clean = sanitizeText(raw);
  if (!clean) {
    return {
      canonicalCode: '',
      error: 'Falta el campo numérico obligatorio «Nº Máquina*».',
    };
  }
  if (/^\d+$/.test(clean)) {
    const n = Number(clean);
    if (!Number.isInteger(n) || n < 1) {
      return {
        canonicalCode: clean,
        error: `«Nº Máquina*» debe ser un número entero mayor o igual a 1 (recibido: ${clean}).`,
      };
    }
    return {
      canonicalCode: formatCanonicalTurbineCode(n, Math.max(totalHint, n)),
      rawNumber: n,
    };
  }
  const ord = extractTurbineOrdinal(clean);
  if (ord !== null) {
    return {
      canonicalCode: formatCanonicalTurbineCode(ord, Math.max(totalHint, ord)),
      rawNumber: ord,
    };
  }
  return {
    canonicalCode: clean.toUpperCase(),
    error: `«Nº Máquina*» debe ser numérico (ej. 1 para AE01, 10 para AE10). Valor inválido: «${clean}».`,
  };
}

function triggerBlobDownload(buffer: ArrayBuffer, fileName: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function styleHeaderRow(ws: ExcelJS.Worksheet, colCount: number): void {
  ws.properties.tabColor = { argb: 'FF0284C7' };
  const headerRow = ws.getRow(1);
  headerRow.height = 26;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = headerRow.getCell(c);
    cell.font = {
      name: 'Calibri',
      bold: true,
      color: { argb: 'FFFFFFFF' },
      size: 10.5,
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    cell.border = {
      bottom: { style: 'medium', color: { argb: 'FF10B981' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

interface ManualFieldSpec {
  field: string;
  requirement: string;
  description: string;
  example: string;
}

/**
 * Construye una pestaña «Leyenda_y_Manual» con diseño editorial limpio, legible y estructurado:
 * - Cabecera corporativa con aviso destacado de pestaña ignorada al importar
 * - Tabla diccionario con píldoras de color según obligatoriedad, texto ajustado con altura dinámica, cebra suave y columna de ejemplos en monoespaciado
 * - Bloque inferior con guía rápida numerada paso a paso
 */
function buildStyledLegendAndManualSheet(
  wb: ExcelJS.Workbook,
  params: {
    title: string;
    subtitleNotice: string;
    fields: ManualFieldSpec[];
    workflowSteps: Array<{ stepTitle: string; detail: string }>;
  }
): ExcelJS.Worksheet {
  const ws = wb.addWorksheet('Leyenda_y_Manual', {
    properties: { tabColor: { argb: 'FF10B981' }, defaultRowHeight: 22 },
    views: [{ showGridLines: false, state: 'frozen', ySplit: 5 }],
  });

  ws.columns = [
    { key: 'margin', width: 3 },
    { key: 'field', width: 28 },
    { key: 'req', width: 25 },
    { key: 'desc', width: 68 },
    { key: 'example', width: 28 },
  ];

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  // Fila 1: Margen superior limpio
  ws.getRow(1).height = 10;

  // Fila 2: Banner principal corporativo (B2:E2)
  ws.mergeCells('B2:E2');
  const titleRow = ws.getRow(2);
  titleRow.height = 34;
  const titleCell = ws.getCell('B2');
  titleCell.value = `PSPnet Manager  ·  ${params.title}`;
  titleCell.font = {
    name: 'Calibri',
    bold: true,
    size: 13,
    color: { argb: 'FFFFFFFF' },
  };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' },
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  // Fila 3: Banda informativa esmeralda suave (B3:E3)
  ws.mergeCells('B3:E3');
  const subRow = ws.getRow(3);
  subRow.height = 25;
  const subCell = ws.getCell('B3');
  subCell.value = `ℹ  ${params.subtitleNotice}`;
  subCell.font = {
    name: 'Calibri',
    bold: true,
    size: 9.5,
    color: { argb: 'FF065F46' },
  };
  subCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFECFDF5' },
  };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  for (let c = 2; c <= 5; c += 1) {
    subRow.getCell(c).border = {
      top: { style: 'medium', color: { argb: 'FF10B981' } },
      bottom: { style: 'thin', color: { argb: 'FFA7F3D0' } },
      left: c === 2 ? { style: 'thin', color: { argb: 'FFA7F3D0' } } : undefined,
      right: c === 5 ? { style: 'thin', color: { argb: 'FFA7F3D0' } } : undefined,
    };
  }

  // Fila 4: Separador
  ws.getRow(4).height = 12;

  // Fila 5: Cabecera de la tabla de campos (B5:E5)
  const tblHeaderRow = ws.getRow(5);
  tblHeaderRow.height = 26;
  const colTitles = [
    'COLUMNA / CAMPO',
    'REQUISITO Y TIPO',
    'DESCRIPCIÓN Y REGLA DE RELLENADO',
    'EJEMPLO VÁLIDO',
  ];
  colTitles.forEach((txt, idx) => {
    const cell = tblHeaderRow.getCell(idx + 2);
    cell.value = txt;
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
    cell.alignment = {
      vertical: 'middle',
      horizontal: idx === 1 ? 'center' : 'left',
      indent: idx === 1 ? 0 : 1,
    };
    cell.border = thinBorder;
  });

  // Filas de campos con cebra, píldora de obligatoriedad y altura auto-ajustada
  let cursorRow = 6;
  params.fields.forEach((f, idx) => {
    const r = ws.getRow(cursorRow);
    const estLines = Math.max(
      1,
      Math.ceil(f.description.length / 60),
      Math.ceil(f.example.length / 24)
    );
    r.height = Math.max(26, estLines * 15 + 10);

    const zebraArgb = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    const reqUpper = f.requirement.toUpperCase();
    const isMandatory = reqUpper.startsWith('SÍ') || reqUpper.startsWith('SI');
    const isRecommended = reqUpper.includes('RECOMENDADO');

    const cField = r.getCell(2);
    cField.value = f.field;
    cField.font = {
      name: 'Calibri',
      bold: true,
      size: 10,
      color: { argb: isMandatory ? 'FF0F172A' : 'FF334155' },
    };
    cField.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: zebraArgb },
    };
    cField.alignment = {
      vertical: 'middle',
      horizontal: 'left',
      indent: 1,
      wrapText: true,
    };
    cField.border = thinBorder;

    const cReq = r.getCell(3);
    cReq.value = f.requirement;
    cReq.font = {
      name: 'Calibri',
      bold: isMandatory || isRecommended,
      size: 9.5,
      color: {
        argb: isMandatory
          ? 'FF065F46'
          : isRecommended
            ? 'FF075985'
            : 'FF475569',
      },
    };
    cReq.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: {
        argb: isMandatory
          ? 'FFD1FAE5'
          : isRecommended
            ? 'FFE0F2FE'
            : 'FFF1F5F9',
      },
    };
    cReq.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cReq.border = thinBorder;

    const cDesc = r.getCell(4);
    cDesc.value = f.description;
    cDesc.font = {
      name: 'Calibri',
      size: 10,
      color: { argb: 'FF1E293B' },
    };
    cDesc.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: zebraArgb },
    };
    cDesc.alignment = {
      vertical: 'middle',
      horizontal: 'left',
      indent: 1,
      wrapText: true,
    };
    cDesc.border = thinBorder;

    const cEx = r.getCell(5);
    cEx.value = f.example;
    cEx.font = {
      name: 'Consolas',
      size: 9.5,
      color: { argb: 'FF0F766E' },
    };
    cEx.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: zebraArgb },
    };
    cEx.alignment = {
      vertical: 'middle',
      horizontal: 'left',
      indent: 1,
      wrapText: true,
    };
    cEx.border = thinBorder;

    cursorRow += 1;
  });

  // Separador antes de la guía paso a paso
  ws.getRow(cursorRow).height = 16;
  cursorRow += 1;

  // Cabecera Guía Rápida Paso a Paso
  ws.mergeCells(`B${cursorRow}:E${cursorRow}`);
  const guideHdr = ws.getRow(cursorRow);
  guideHdr.height = 26;
  const ghCell = ws.getCell(`B${cursorRow}`);
  ghCell.value = 'GUÍA RÁPIDA DE USO, CONTROL DE DUPLICADOS Y CARGA DIFERENCIAL';
  ghCell.font = {
    name: 'Calibri',
    bold: true,
    size: 10,
    color: { argb: 'FFFFFFFF' },
  };
  ghCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF334155' },
  };
  ghCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  for (let c = 2; c <= 5; c += 1) {
    guideHdr.getCell(c).border = thinBorder;
  }
  cursorRow += 1;

  params.workflowSteps.forEach((st, idx) => {
    ws.mergeCells(`C${cursorRow}:E${cursorRow}`);
    const sr = ws.getRow(cursorRow);
    const stepLines = Math.max(1, Math.ceil(st.detail.length / 95));
    sr.height = Math.max(26, stepLines * 15 + 10);

    const stepTitleCell = sr.getCell(2);
    stepTitleCell.value = `${idx + 1}. ${st.stepTitle}`;
    stepTitleCell.font = {
      name: 'Calibri',
      bold: true,
      size: 9.5,
      color: { argb: 'FF1E3A8A' },
    };
    stepTitleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEFF6FF' },
    };
    stepTitleCell.alignment = {
      vertical: 'middle',
      horizontal: 'left',
      indent: 1,
      wrapText: true,
    };

    const stepDetailCell = sr.getCell(3);
    stepDetailCell.value = st.detail;
    stepDetailCell.font = {
      name: 'Calibri',
      size: 9.5,
      color: { argb: 'FF334155' },
    };
    stepDetailCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC' },
    };
    stepDetailCell.alignment = {
      vertical: 'middle',
      horizontal: 'left',
      indent: 1,
      wrapText: true,
    };

    for (let c = 2; c <= 5; c += 1) {
      sr.getCell(c).border = thinBorder;
    }
    cursorRow += 1;
  });

  return ws;
}

export function resolveRoleFromLabelOrKey(raw: string): DeviceRole {
  const norm = normalizeForSearch(raw);
  if (!norm) return 'other';

  for (const r of SELECTABLE_DEVICE_ROLES) {
    if (
      normalizeForSearch(r) === norm ||
      normalizeForSearch(DEVICE_ROLE_LABELS[r]) === norm
    ) {
      return r;
    }
  }
  if (norm.includes('firewall') || norm.includes('forti')) return 'firewall';
  if (norm.includes('switch') || norm.includes('sw')) return 'switch';
  if (norm.includes('vsat') || norm.includes('satelit')) return 'vsat_modem';
  if (norm.includes('router') || norm.includes('cisco')) return 'router';
  if (norm.includes('irmc') || norm.includes('ilo') || norm.includes('bmc')) return 'bmc_irmc';
  if (norm.includes('hyper') || norm.includes('esxi')) return 'hypervisor';
  if (norm.includes('virtual') || norm === 'vm') return 'vm';
  if (norm.includes('scada')) return 'scada';
  if (norm.includes('hmi')) return 'hmi';
  if (norm.includes('ppc')) return 'ppc';
  if (norm.includes('ucs')) return 'ucs';
  if (norm.includes('rtu')) return 'rtu';
  if (norm.includes('plc')) return 'plc';
  if (norm.includes('tecnolog')) return 'technologist';
  if (norm.includes('lonwork') || norm.includes('ilon') || norm.includes('u60') || norm.includes('smartserver') || norm.includes('loytec') || norm.includes('echelon')) return 'lonwork';
  if (norm.includes('switch embebido') || norm.includes('embedded switch')) return 'embedded_switch';
  if (norm.includes('servidor embebido') || norm.includes('embedded server')) return 'embedded_server';
  if (norm.includes('nport') || norm.includes('moxa') || norm.includes('conversor')) return 'nport_gateway';
  if (norm.includes('inversor') || norm.includes('inverter')) return 'inverter';
  if (norm.includes('tracker') || norm.includes('seguidor')) return 'tracker';
  if (norm.includes('contador') || norm.includes('meter')) return 'meter';
  if (norm.includes('meteo')) return 'weather_station';
  if (norm.includes('sai') || norm.includes('ups')) return 'ups';
  if (norm.includes('pc') || norm.includes('portatil')) return 'pc';
  if (norm.includes('servidor') || norm.includes('server')) return 'server';
  if (norm.includes('reserva')) return 'reserve';
  return 'other';
}

/**
 * 1. PLANTILLA DE RED (.xlsx): Vacía o rellena con los equipos e IPs de una instalación seleccionada.
 */
const FULL_NETWORK_LEGEND_SPEC = {
  title: 'Manual de Uso y Leyenda — Plantilla de Red, Direccionamiento IP, Bocas ETH y NAT',
  subtitleNotice:
    'Esta segunda pestaña («Leyenda_y_Manual») es sólo de ayuda visual; PSPnet Manager la ignora automáticamente al cargar el archivo.',
  fields: [
    {
      field: 'Dispositivo*',
      requirement: 'SÍ (Obligatorio)',
      description:
        'Nombre identificativo del equipo en la planta y en los esquemas de red. Sirve de clave para detectar modificaciones si recargas una plantilla rellena.',
      example: 'Firewall / Switch Principal / UCS',
    },
    {
      field: 'Tipo*',
      requirement: 'SÍ (Desplegable)',
      description:
        'Rol técnico del equipo. Haz clic en la celda de la pestaña «Plantilla_Red» y utiliza la flecha desplegable para elegir el tipo oficial.',
      example: 'Switch / Router / Firewall',
    },
    {
      field: 'Proveedor',
      requirement: 'Opcional',
      description: 'Fabricante o marca del hardware o sistema.',
      example: 'Cisco / Fortinet / Ingeteam',
    },
    {
      field: 'Modelo',
      requirement: 'Opcional',
      description: 'Modelo comercial o referencia técnica del fabricante.',
      example: 'FortiGate 60F / 2911',
    },
    {
      field: 'Nº Serie',
      requirement: 'Opcional',
      description: 'Número de serie físico del chasis para inventario y mantenimiento.',
      example: 'FGT60FTK21094812',
    },
    {
      field: 'Armario',
      requirement: 'Opcional',
      description:
        'Armario, bastidor, caseta o CT donde se aloja el dispositivo. Si aún no existe en la instalación, la aplicación lo creará automáticamente.',
      example: 'ARMARIO ISOTROL / Armario Teleco',
    },
    {
      field: 'IP CORP',
      requirement: 'Opcional (IPv4)',
      description:
        'Dirección IPv4 de red corporativa, NAT o Telecontrol (EXP). Admite IP limpia (usando la columna Mask) o formato con prefijo CIDR.',
      example: '10.205.33.7',
    },
    {
      field: 'Mask',
      requirement: 'Opcional (Máscara)',
      description:
        'Máscara de subred asociada a la IP CORP en formato decimal punteado o prefijo CIDR (formateada en texto para conservar todos los puntos).',
      example: '255.255.255.240  ó  28',
    },
    {
      field: 'Gateway',
      requirement: 'Opcional (IPv4)',
      description: 'Puerta de enlace predeterminada del segmento corporativo.',
      example: '10.205.33.1',
    },
    {
      field: 'IP Local',
      requirement: 'Opcional (IPv4)',
      description: 'Dirección IPv4 perteneciente a la red local de planta.',
      example: '10.223.78.100',
    },
    {
      field: 'Mask Local',
      requirement: 'Opcional (Máscara)',
      description: 'Máscara de subred correspondiente a la IP Local.',
      example: '255.255.255.0  ó  24',
    },
    {
      field: 'GW Local',
      requirement: 'Opcional (IPv4)',
      description: 'Puerta de enlace predeterminada de la red local de planta.',
      example: '10.223.78.1',
    },
    {
      field: 'Boca ETH',
      requirement: 'Opcional (Desplegable 1..48)',
      description:
        'Número de boca Ethernet en este propio equipo (selecciona 1..48 en el desplegable numérico o escribe ETH 1, FO 1) que se conecta con el equipo indicado en «Conectado a».',
      example: '1   (crea ETH 1)',
    },
    {
      field: 'Conectado a',
      requirement: 'Opcional',
      description:
        'Nombre exacto del otro dispositivo (del mismo Excel o de la instalación) al que va unido físicamente este equipo para trazar automáticamente su línea y boca en Esquemas.',
      example: 'Switch',
    },
    {
      field: 'Boca ETH Destino',
      requirement: 'Opcional (Desplegable 1..48)',
      description:
        'Número de boca Ethernet en el dispositivo destino («Conectado a») donde entra el cable (desplegable numérico 1..48).',
      example: '8   (crea ETH 8 en destino)',
    },
    {
      field: 'Unificado en Equipo',
      requirement: 'Opcional',
      description:
        'Nombre del Servidor físico anfitrión dentro del cual se aloja e integra este elemento (útil para tarjetas iRMC/iLO o Máquinas Virtuales como Core).',
      example: 'Hyper-V',
    },
    {
      field: 'NAT (SI/NO)',
      requirement: 'Opcional (Desplegable)',
      description:
        'Indica SI cuando otro equipo (por ejemplo un Firewall o Router) realiza traducción NAT externa para acceder a este dispositivo, o NO si no aplica.',
      example: 'SI  ó  NO',
    },
    {
      field: 'Dispositivo NAT',
      requirement: 'Opcional',
      description:
        'Nombre del Firewall o Router (presente en la plantilla o en la instalación) al que está vinculado y que realiza el NAT para este equipo.',
      example: 'Firewall',
    },
    {
      field: 'Observaciones',
      requirement: 'Opcional',
      description: 'Notas libres de ingeniería, ubicación en U o comentarios operativos.',
      example: 'Equipo perimetral principal',
    },
  ],
  workflowSteps: [
    {
      stepTitle: 'Rellenado en primera pestaña, Bocas ETH y NAT',
      detail:
        'Introduce un dispositivo por fila en «Plantilla_Red». Si rellenas «Boca ETH», «Conectado a» y «Boca ETH Destino» (y/o «NAT (SI/NO)» + «Dispositivo NAT»), PSPnet Manager creará automáticamente las bocas, enlaces físicos y relaciones NAT.',
    },
    {
      stepTitle: 'Detección previa y Edición en Vivo antes de Cargar',
      detail:
        'Al analizar el Excel en la app, la ventana emergente verifica armarios, bocas ETH duplicadas o equipos destino ausentes y te permite editar cualquier campo en línea antes de confirmar.',
    },
    {
      stepTitle: 'Revisión de Altas, Cambios y Bajas',
      detail:
        'Al cargar sobre una instalación seleccionada, la ventana emergente mostrará cada alta (+), modificación (~) y baja (-), requiriendo código de seguridad para eliminaciones.',
    },
  ],
};

export async function downloadNetworkSmartTemplateExcel(
  installationId?: string,
  database: PSPnetDatabase = db
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';

  const ws = wb.addWorksheet('Plantilla_Red');
  const headers = [
    'Dispositivo*',
    'Tipo*',
    'Proveedor',
    'Modelo',
    'Nº Serie',
    'Armario',
    'IP CORP',
    'Mask',
    'Gateway',
    'IP Local',
    'Mask Local',
    'GW Local',
    'Boca ETH',
    'Conectado a',
    'Boca ETH Destino',
    'Unificado en Equipo',
    'NAT (SI/NO)',
    'Dispositivo NAT',
    'Observaciones',
  ];

  ws.columns = [
    { header: headers[0], key: 'deviceName', width: 24 },
    { header: headers[1], key: 'roleLabel', width: 34 },
    { header: headers[2], key: 'vendor', width: 16 },
    { header: headers[3], key: 'model', width: 16 },
    { header: headers[4], key: 'serialNumber', width: 16 },
    { header: headers[5], key: 'cabinet', width: 22 },
    { header: headers[6], key: 'ipCorp', width: 16, style: { numFmt: '@' } },
    { header: headers[7], key: 'maskCorp', width: 17, style: { numFmt: '@' } },
    { header: headers[8], key: 'gwCorp', width: 16, style: { numFmt: '@' } },
    { header: headers[9], key: 'ipLocal', width: 16, style: { numFmt: '@' } },
    { header: headers[10], key: 'maskLocal', width: 17, style: { numFmt: '@' } },
    { header: headers[11], key: 'gwLocal', width: 16, style: { numFmt: '@' } },
    { header: headers[12], key: 'ethLocal', width: 13 },
    { header: headers[13], key: 'connectedTo', width: 22 },
    { header: headers[14], key: 'ethRemote', width: 16 },
    { header: headers[15], key: 'unifyHost', width: 22 },
    { header: headers[16], key: 'hasNat', width: 14 },
    { header: headers[17], key: 'natDevice', width: 22 },
    { header: headers[18], key: 'notes', width: 28 },
  ];
  styleHeaderRow(ws, headers.length);

  const wsCat = wb.addWorksheet('_Catalogos');
  wsCat.state = 'veryHidden';
  const roleOptions = SELECTABLE_DEVICE_ROLES.map((r) => DEVICE_ROLE_LABELS[r]).sort(
    (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })
  );
  roleOptions.forEach((lbl, idx) => {
    wsCat.getCell(idx + 1, 1).value = lbl;
  });
  for (let portNum = 1; portNum <= 48; portNum += 1) {
    wsCat.getCell(portNum, 2).value = portNum;
  }
  wsCat.getCell(1, 3).value = 'NO';
  wsCat.getCell(2, 3).value = 'SI';

  let instSlug = 'Vacia';

  if (installationId) {
    const [inst, devices, groups, ips, connections] = await Promise.all([
      database.installations.get(installationId),
      database.devices.where('installationId').equals(installationId).toArray(),
      database.groups.where('installationId').equals(installationId).toArray(),
      database.ipAddresses.where('installationId').equals(installationId).toArray(),
      database.connections.where('installationId').equals(installationId).toArray(),
    ]);

    if (inst) {
      instSlug = inst.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    }
    const grpMap = new Map(groups.map((g) => [g.id, g.name]));
    const devNameById = new Map(devices.map((d) => [d.id, d.name]));
    const ipsByDev = new Map<string, IpAddress[]>();
    for (const ip of ips) {
      const list = ipsByDev.get(ip.deviceId) ?? [];
      list.push(ip);
      ipsByDev.set(ip.deviceId, list);
    }

    const physicalConns = connections.filter((c) => !c.isNatLink);
    const exportableDevs = devices
      .filter((d) => d.role !== 'device_cluster')
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

    for (const d of exportableDevs) {
      const devIps = ipsByDev.get(d.id) ?? [];
      const corpIp = devIps.find(
        (i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
      );
      const locIp = devIps.find(
        (i) =>
          i.category === 'local' ||
          i.category === 'management' ||
          i.category === 'additional'
      );

      const primaryConn = physicalConns.find(
        (c) => c.sourceDeviceId === d.id || c.targetDeviceId === d.id
      );
      let ethLocalVal: number | string = '';
      let connectedToVal = '';
      let ethRemoteVal: number | string = '';
      if (primaryConn) {
        if (primaryConn.sourceDeviceId === d.id) {
          ethLocalVal = portLabelToTemplateCellValue(primaryConn.sourcePortLabel);
          connectedToVal = devNameById.get(primaryConn.targetDeviceId) ?? '';
          ethRemoteVal = portLabelToTemplateCellValue(primaryConn.targetPortLabel);
        } else {
          ethLocalVal = portLabelToTemplateCellValue(primaryConn.targetPortLabel);
          connectedToVal = devNameById.get(primaryConn.sourceDeviceId) ?? '';
          ethRemoteVal = portLabelToTemplateCellValue(primaryConn.sourcePortLabel);
        }
      }

      const natPeerName = d.natFirewallDeviceId
        ? devNameById.get(d.natFirewallDeviceId) ?? ''
        : '';

      ws.addRow({
        deviceName: d.name,
        roleLabel: getSafeRoleLabel(d.role),
        vendor: d.vendor ?? '',
        model: d.model ?? '',
        serialNumber: d.serialNumber ?? '',
        cabinet: d.groupId ? grpMap.get(d.groupId) ?? '' : '',
        ipCorp: corpIp?.address ?? '',
        maskCorp: corpIp ? prefixToDottedMask(corpIp.prefixLength) : '',
        gwCorp: corpIp?.gateway ?? '',
        ipLocal: locIp?.address ?? '',
        maskLocal: locIp ? prefixToDottedMask(locIp.prefixLength) : '',
        gwLocal: locIp?.gateway ?? '',
        ethLocal: ethLocalVal,
        connectedTo: connectedToVal,
        ethRemote: ethRemoteVal,
        unifyHost: d.parentDeviceId ? devNameById.get(d.parentDeviceId) ?? '' : '',
        hasNat: natPeerName ? 'SI' : 'NO',
        natDevice: natPeerName,
        notes: d.notes ?? '',
      });
    }
  }

  const maxValidationRows = Math.max(500, ws.rowCount + 100);
  for (let r = 2; r <= maxValidationRows; r += 1) {
    ws.getCell(r, 2).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [`'_Catalogos'!$A$1:$A$${roleOptions.length}`],
      showErrorMessage: true,
      errorTitle: 'Tipo inválido',
      error: 'Selecciona uno de los tipos técnicos de dispositivo del desplegable.',
    };
    for (const cIdx of [7, 8, 9, 10, 11, 12]) {
      ws.getCell(r, cIdx).numFmt = '@';
    }
    for (const portCol of [13, 15]) {
      ws.getCell(r, portCol).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'_Catalogos'!$B$1:$B$48`],
        showErrorMessage: false,
        showInputMessage: true,
        promptTitle: 'Nº de Boca ETH (1..48)',
        prompt: 'Elige el número de boca ETH (1 a 48) en el desplegable o escribe una etiqueta (ej. ETH 3, FO 1).',
      };
    }
    ws.getCell(r, 17).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'_Catalogos'!$C$1:$C$2`],
      showErrorMessage: false,
      showInputMessage: true,
      promptTitle: 'NAT (SI / NO)',
      prompt: 'Indica SI cuando otro equipo (Firewall/Router) realiza NAT para este dispositivo.',
    };
  }

  buildStyledLegendAndManualSheet(wb, FULL_NETWORK_LEGEND_SPEC);

  const stamp = getSpainFileTimestamp(false);
  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    buffer as ArrayBuffer,
    `Plantilla_Red_${instSlug}_${stamp}.xlsx`
  );
}

export async function downloadInstallationsTemplateExcel(
  kind: InstallationTemplateKind,
  sourceScope: 'empty' | 'all' | string = 'empty',
  database: PSPnetDatabase = db
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';

  const sheetTitle =
    kind === 'wind'
      ? 'Instalaciones_Eolica'
      : kind === 'pv'
        ? 'Instalaciones_Solar_FV'
        : 'Instalaciones_SET';

  const ws = wb.addWorksheet(sheetTitle);
  const wsCat = wb.addWorksheet('_Catalogos');
  wsCat.state = 'veryHidden';

  const existingSubstations = (
    await database.installations.where('type').equals('substation').toArray()
  ).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  let sourceInstallations: Installation[] = [];
  let slug = 'Vacia';
  if (sourceScope !== 'empty') {
    const all = await database.installations
      .where('type')
      .equals(kind)
      .toArray();
    all.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    if (sourceScope === 'all') {
      sourceInstallations = all;
      slug = 'Todas';
    } else {
      sourceInstallations = all.filter((i) => i.id === sourceScope);
      if (sourceInstallations[0]) {
        slug = sourceInstallations[0].name.replace(/[^a-zA-Z0-9_-]+/g, '_');
      }
    }
  }

  if (kind === 'wind') {
    const headers = [
      'Nombre*',
      'Siglas',
      'Nominal Mw',
      'Liberada Mw',
      'Ubicación',
      'SET Asociada',
      'Nº Aeros*',
      'Tecnólogo*',
      'Avifauna M',
      'Avifauna A',
      'Quirópteros',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], key: 'name', width: 26 },
      { header: headers[1], key: 'code', width: 12 },
      { header: headers[2], key: 'nomMw', width: 14 },
      { header: headers[3], key: 'relMw', width: 14 },
      { header: headers[4], key: 'loc', width: 20 },
      { header: headers[5], key: 'evacSet', width: 24 },
      { header: headers[6], key: 'aeros', width: 13 },
      { header: headers[7], key: 'tech', width: 24 },
      { header: headers[8], key: 'aviM', width: 18 },
      { header: headers[9], key: 'aviA', width: 18 },
      { header: headers[10], key: 'chiro', width: 18 },
      { header: headers[11], key: 'notes', width: 28 },
    ];
    styleHeaderRow(ws, headers.length);

    const setNameById = new Map(existingSubstations.map((s) => [s.id, s.name]));

    for (const inst of sourceInstallations) {
      const tbs = await database.windTurbines
        .where('installationId')
        .equals(inst.id)
        .toArray();
      const count = inst.turbineCount ?? tbs.length;
      const aviM = inst.avifaunaConfig?.enabled
        ? inst.avifaunaConfig.allTurbinesManual
          ? 'ALL'
          : inst.avifaunaConfig.manualTurbinesList || ''
        : '';
      const aviA = inst.avifaunaConfig?.enabled
        ? inst.avifaunaConfig.allTurbinesAuto
          ? 'ALL'
          : inst.avifaunaConfig.autoTurbinesList || ''
        : '';
      const chiro = inst.chiropteraConfig?.enabled
        ? inst.chiropteraConfig.allTurbinesAuto
          ? 'ALL'
          : inst.chiropteraConfig.autoTurbinesList || ''
        : '';
      const evacSetName =
        inst.evacuationSubstationName ||
        (inst.evacuationSubstationId
          ? setNameById.get(inst.evacuationSubstationId) ?? ''
          : '');

      ws.addRow({
        name: inst.name,
        code: inst.code ?? '',
        nomMw: inst.nominalPowerMw ?? '',
        relMw: inst.releasedPowerMw ?? '',
        loc: inst.location ?? '',
        evacSet: evacSetName,
        aeros: count,
        tech: (inst.turbineTechnologists ?? []).join(', '),
        aviM,
        aviA,
        chiro,
        notes: inst.notes ?? '',
      });
    }

    const sortedTechs = [...WIND_TECHNOLOGISTS].sort((a, b) =>
      a.localeCompare(b, 'es')
    );
    sortedTechs.forEach((t, idx) => {
      wsCat.getCell(idx + 1, 1).value = t;
    });
    existingSubstations.forEach((s, idx) => {
      wsCat.getCell(idx + 1, 2).value = s.name;
    });

    const maxR = Math.max(300, ws.rowCount + 50);
    for (let r = 2; r <= maxR; r += 1) {
      for (const colIdx of [3, 4]) {
        ws.getCell(r, colIdx).dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          allowBlank: true,
          formulae: [0],
          showErrorMessage: true,
          errorTitle: 'Sólo números',
          error: 'Introduce únicamente números (ej. 50 o 48.5).',
        };
      }
      if (existingSubstations.length > 0) {
        ws.getCell(r, 6).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Catalogos'!$B$1:$B$${existingSubstations.length}`],
          showErrorMessage: false,
          showInputMessage: true,
          promptTitle: 'SET Asociada',
          prompt:
            'Elige una Subestación (SET) registrada en la app o escribe el nombre de la SET de evacuación.',
        };
      }
      ws.getCell(r, 7).dataValidation = {
        type: 'whole',
        operator: 'greaterThanOrEqual',
        allowBlank: false,
        formulae: [1],
        showErrorMessage: true,
        errorTitle: 'Número entero',
        error: 'Introduce el número entero de aerogeneradores (>= 1).',
      };
      ws.getCell(r, 8).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: [`'_Catalogos'!$A$1:$A$${sortedTechs.length}`],
        showErrorMessage: false,
        showInputMessage: true,
        promptTitle: 'Tecnólogo(s)',
        prompt:
          'Elige un tecnólogo del desplegable o escribe varios separados por comas (ej. Gamesa, Vestas).',
      };
    }

    buildStyledLegendAndManualSheet(wb, {
      title: 'Manual de Uso y Leyenda — Plantilla de Instalaciones Eólicas',
      subtitleNotice:
        'Esta pestaña es informativa y se ignora al importar. La tipología «Planta eólica» y todos sus aerogeneradores (AE01..AEN) se crean automáticamente.',
      fields: [
        {
          field: 'Nombre*',
          requirement: 'SÍ (Único)',
          description:
            'Nombre oficial y único del parque eólico. No se permiten dos instalaciones con el mismo nombre.',
          example: 'PE Saso Plano',
        },
        {
          field: 'Siglas',
          requirement: 'Opcional',
          description: 'Código corto o acrónimo técnico de identificación de la planta.',
          example: 'ESP',
        },
        {
          field: 'Nominal Mw',
          requirement: 'Opcional (Numérico)',
          description: 'Potencia nominal instalada en megavatios (admite enteros o decimales).',
          example: '50',
        },
        {
          field: 'Liberada Mw',
          requirement: 'Opcional (Numérico)',
          description: 'Potencia liberada / evacuable autorizada en megavatios (sólo números).',
          example: '48.5',
        },
        {
          field: 'Ubicación',
          requirement: 'Opcional',
          description: 'Término municipal, provincia o zona geográfica del parque.',
          example: 'Almudévar (Huesca)',
        },
        {
          field: 'SET Asociada',
          requirement: 'Opcional (Desplegable / Texto)',
          description:
            'Subestación eléctrica (SET) de evacuación asociada al parque eólico. Si coincide con una SET ya creada en la app se vinculará automáticamente su referencia.',
          example: 'SET Saso Plano',
        },
        {
          field: 'Nº Aeros*',
          requirement: 'SÍ (Entero >= 1)',
          description:
            'Número total de aerogeneradores del parque. Al importar, PSPnet Manager genera automáticamente todas las máquinas (AE01..AEN) en la ficha y en la pestaña Aerogeneradores.',
          example: '16',
        },
        {
          field: 'Tecnólogo*',
          requirement: 'SÍ (Desplegable / Múltiple)',
          description:
            'Fabricante(s) de los aerogeneradores. Puedes elegir uno del desplegable o escribir varios separados por comas; si indicas varios, el asistente te dejará elegir qué aeros son de cada uno al importar.',
          example: 'Gamesa   ó   Gamesa, Vestas',
        },
        {
          field: 'Avifauna M',
          requirement: 'Opcional',
          description:
            'Aeros equipados con sistema de Avifauna Manual: escribe sus números separados por comas, ALL si aplica a todos los aeros del parque, o déjalo vacío si no aplica.',
          example: '1, 2, 3, 4   ó   ALL',
        },
        {
          field: 'Avifauna A',
          requirement: 'Opcional',
          description:
            'Aeros equipados con sistema de Avifauna Automática: números separados por comas, ALL para todos, o vacío.',
          example: '5, 6, 11, 16   ó   ALL',
        },
        {
          field: 'Quirópteros',
          requirement: 'Opcional',
          description:
            'Aeros equipados con detección de Quirópteros: números separados por comas, ALL para todos, o vacío.',
          example: 'ALL   ó   1, 4, 8',
        },
        {
          field: 'Observaciones',
          requirement: 'Opcional',
          description: 'Comentarios técnicos o notas documentales del parque eólico.',
          example: 'Parque con parada automática DTBird',
        },
      ],
      workflowSteps: [
        {
          stepTitle: 'Control previo Anti-Duplicados y SET Asociada',
          detail:
            'El análisis vincula automáticamente la «SET Asociada» si existe en la app (o guarda su nombre) y bloquea duplicados en ámbar permitiéndote corregir el nombre, actualizar u omitir.',
        },
        {
          stepTitle: 'Reparto Multi-Tecnólogo asistido',
          detail:
            'Cuando una fila incluya 2 o más tecnólogos en «Tecnólogo*», aparecerá automáticamente en la ventana de análisis el botón «Asignar aeros…» con casillas de verificación.',
        },
        {
          stepTitle: 'Generación integral de máquinas',
          detail:
            'Al confirmar la importación, cada parque nuevo se crea en estado «En preparación» con todos sus aerogeneradores individuales, tecnólogos y modos de Avifauna/Quirópteros sincronizados.',
        },
      ],
    });
  } else if (kind === 'pv') {
    const headers = [
      'Nombre*',
      'Siglas',
      'Nominal Mw',
      'Liberada Mw',
      'Ubicación',
      'SET Asociada',
      'Nº CTs',
      'Nº Trackers',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], key: 'name', width: 28 },
      { header: headers[1], key: 'code', width: 12 },
      { header: headers[2], key: 'nomMw', width: 14 },
      { header: headers[3], key: 'relMw', width: 14 },
      { header: headers[4], key: 'loc', width: 22 },
      { header: headers[5], key: 'evacSet', width: 24 },
      { header: headers[6], key: 'cts', width: 14 },
      { header: headers[7], key: 'trackers', width: 15 },
      { header: headers[8], key: 'notes', width: 30 },
    ];
    styleHeaderRow(ws, headers.length);

    const setNameById = new Map(existingSubstations.map((s) => [s.id, s.name]));
    existingSubstations.forEach((s, idx) => {
      wsCat.getCell(idx + 1, 1).value = s.name;
    });

    for (const inst of sourceInstallations) {
      const evacSetName =
        inst.evacuationSubstationName ||
        (inst.evacuationSubstationId
          ? setNameById.get(inst.evacuationSubstationId) ?? ''
          : '');

      ws.addRow({
        name: inst.name,
        code: inst.code ?? '',
        nomMw: inst.nominalPowerMw ?? '',
        relMw: inst.releasedPowerMw ?? '',
        loc: inst.location ?? '',
        evacSet: evacSetName,
        cts: inst.pvConfig?.ctCount ?? '',
        trackers: inst.pvConfig?.trackersCount ?? '',
        notes: inst.notes ?? '',
      });
    }

    const maxR = Math.max(300, ws.rowCount + 50);
    for (let r = 2; r <= maxR; r += 1) {
      for (const colIdx of [3, 4]) {
        ws.getCell(r, colIdx).dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          allowBlank: true,
          formulae: [0],
          showErrorMessage: true,
          errorTitle: 'Sólo números',
          error: 'Introduce únicamente valores numéricos en MW.',
        };
      }
      if (existingSubstations.length > 0) {
        ws.getCell(r, 6).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Catalogos'!$A$1:$A$${existingSubstations.length}`],
          showErrorMessage: false,
          showInputMessage: true,
          promptTitle: 'SET Asociada',
          prompt:
            'Elige una Subestación (SET) registrada en la app o escribe el nombre de la SET de evacuación.',
        };
      }
      for (const colIdx of [7, 8]) {
        ws.getCell(r, colIdx).dataValidation = {
          type: 'whole',
          operator: 'greaterThanOrEqual',
          allowBlank: true,
          formulae: [0],
          showErrorMessage: true,
          errorTitle: 'Número entero',
          error: 'Introduce un número entero mayor o igual a 0.',
        };
      }
    }

    buildStyledLegendAndManualSheet(wb, {
      title: 'Manual de Uso y Leyenda — Plantilla de Instalaciones Fotovoltaicas (Solar FV)',
      subtitleNotice:
        'Esta pestaña es informativa y se ignora automáticamente al cargar. La tipología «Planta fotovoltaica» se asigna de oficio.',
      fields: [
        {
          field: 'Nombre*',
          requirement: 'SÍ (Único)',
          description: 'Nombre oficial y único de la planta solar fotovoltaica.',
          example: 'PFV Aljarafe Solar',
        },
        {
          field: 'Siglas',
          requirement: 'Opcional',
          description: 'Código abreviado o siglas identificativas de la planta.',
          example: 'ALJ',
        },
        {
          field: 'Nominal Mw',
          requirement: 'Opcional (Numérico)',
          description: 'Potencia nominal instalada en MW (únicamente valores numéricos >= 0).',
          example: '49.9',
        },
        {
          field: 'Liberada Mw',
          requirement: 'Opcional (Numérico)',
          description: 'Potencia liberada en MW (únicamente valores numéricos >= 0).',
          example: '45.0',
        },
        {
          field: 'Ubicación',
          requirement: 'Opcional',
          description: 'Municipio, provincia o emplazamiento de la planta solar.',
          example: 'Sanlúcar la Mayor (Sevilla)',
        },
        {
          field: 'SET Asociada',
          requirement: 'Opcional (Desplegable / Texto)',
          description:
            'Subestación eléctrica (SET) de evacuación asociada a la planta solar. Si coincide con una SET ya creada en la app se vinculará automáticamente su referencia.',
          example: 'SET Aljarafe 220 kV',
        },
        {
          field: 'Nº CTs',
          requirement: 'Opcional (Entero)',
          description: 'Cantidad total de Centros de Transformación (CTs / Power Stations) del campo solar.',
          example: '8',
        },
        {
          field: 'Nº Trackers',
          requirement: 'Opcional (Entero)',
          description: 'Cantidad total de Trackers / seguidores solares gestionados en planta.',
          example: '420',
        },
        {
          field: 'Observaciones',
          requirement: 'Opcional',
          description: 'Notas técnicas adicionales de la instalación fotovoltaica.',
          example: 'Seguimiento monoeje con PPC central',
        },
      ],
      workflowSteps: [
        {
          stepTitle: 'Plantilla vacía o rellena con SET Asociada',
          detail:
            'Puedes rellenar plantas nuevas desde una plantilla vacía o descargar las plantas actuales desde la app para actualizar potencias, SET asociada, CTs o Trackers en bloque.',
        },
        {
          stepTitle: 'Validación y Anti-Duplicados',
          detail:
            'El análisis previo verifica que los MW, CTs y Trackers sean numéricos válidos y bloquea nombres duplicados permitiendo corregirlos antes de importar.',
        },
      ],
    });
  } else {
    // PLANTILLA SET SIN CAMPO LIBERADA MW (eliminado según requerimiento)
    const headers = [
      'Nombre*',
      'Siglas',
      'Nominal Mw',
      'Ubicación',
      'Cabecera*',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], key: 'name', width: 28 },
      { header: headers[1], key: 'code', width: 12 },
      { header: headers[2], key: 'nomMw', width: 14 },
      { header: headers[3], key: 'loc', width: 22 },
      { header: headers[4], key: 'headerSet', width: 14 },
      { header: headers[5], key: 'notes', width: 30 },
    ];
    styleHeaderRow(ws, headers.length);

    for (const inst of sourceInstallations) {
      ws.addRow({
        name: inst.name,
        code: inst.code ?? '',
        nomMw: inst.nominalPowerMw ?? '',
        loc: inst.location ?? '',
        headerSet: inst.isHeaderSubstation ? 'SI' : 'NO',
        notes: inst.notes ?? '',
      });
    }

    wsCat.getCell(1, 1).value = 'SI';
    wsCat.getCell(2, 1).value = 'NO';

    const maxR = Math.max(300, ws.rowCount + 50);
    for (let r = 2; r <= maxR; r += 1) {
      ws.getCell(r, 3).dataValidation = {
        type: 'decimal',
        operator: 'greaterThanOrEqual',
        allowBlank: true,
        formulae: [0],
        showErrorMessage: true,
        errorTitle: 'Sólo números',
        error: 'Introduce únicamente valores numéricos en MW.',
      };
      ws.getCell(r, 5).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: ["'_Catalogos'!$A$1:$A$2"],
        showErrorMessage: true,
        errorTitle: 'Valor inválido',
        error: 'Selecciona únicamente SI o NO en el desplegable.',
      };
    }

    buildStyledLegendAndManualSheet(wb, {
      title: 'Manual de Uso y Leyenda — Plantilla de Subestaciones Eléctricas (SET)',
      subtitleNotice:
        'Esta pestaña es informativa y se ignora al cargar. La tipología «Subestación eléctrica» se asigna automáticamente (sin campo Potencia Liberada).',
      fields: [
        {
          field: 'Nombre*',
          requirement: 'SÍ (Único)',
          description: 'Nombre oficial y único de la subestación eléctrica.',
          example: 'SET Promotores 220kV',
        },
        {
          field: 'Siglas',
          requirement: 'Opcional',
          description: 'Código o siglas cortas de la subestación.',
          example: 'SET-PRO',
        },
        {
          field: 'Nominal Mw',
          requirement: 'Opcional (Numérico)',
          description: 'Potencia nominal de transformación en MW (sólo números).',
          example: '150',
        },
        {
          field: 'Ubicación',
          requirement: 'Opcional',
          description: 'Municipio, provincia o nudo eléctrico de conexión.',
          example: 'Medinaceli (Soria)',
        },
        {
          field: 'Cabecera*',
          requirement: 'SÍ (Desplegable SI/NO)',
          description:
            'Indica mediante el desplegable obligatorio si es una Subestación (SET) de Cabecera (SI) o una subestación de planta/evacuación (NO).',
          example: 'SI   ó   NO',
        },
        {
          field: 'Observaciones',
          requirement: 'Opcional',
          description: 'Notas adicionales sobre posiciones, tensión o evacuación.',
          example: 'Posición REE 220kV compartida',
        },
      ],
      workflowSteps: [
        {
          stepTitle: 'Selección SI / NO en Cabecera*',
          detail:
            'Usa el desplegable de la columna E («Cabecera*») en la pestaña «Instalaciones_SET» para garantizar valores válidos SI o NO.',
        },
        {
          stepTitle: 'Asociación de parques evacuados',
          detail:
            'Una vez creadas las SETs (cuando «Cabecera*» es NO), puedes vincular los parques que evacúan en ellas tanto desde la ficha de la SET como desde cada parque.',
        },
      ],
    });
  }

  const stamp = getSpainFileTimestamp(false);
  const buffer = await wb.xlsx.writeBuffer();
  const suffix =
    kind === 'wind' ? 'Eolica' : kind === 'pv' ? 'Fotovoltaica' : 'SET';
  triggerBlobDownload(
    buffer as ArrayBuffer,
    `Plantilla_Instalaciones_${suffix}_${slug}_${stamp}.xlsx`
  );
}

/**
 * 3. PLANTILLA DE AEROGENERADORES (.xlsx): Vacía o rellena con los aerogeneradores actuales de un parque eólico.
 */
export async function downloadTurbinesSmartTemplateExcel(
  installationId?: string,
  database: PSPnetDatabase = db
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';

  const ws = wb.addWorksheet('Aerogeneradores');
  const headers = [
    'Nº Máquina*',
    'Tecnólogo',
    'Modelo',
    'Tipo de PLC',
    'Versión SW',
    'Versión Alarmas',
    'Avifauna',
    'Tecnólogo Avifauna',
    'Quirópteros',
    'Tecnólogo Quirópteros',
    'Observaciones',
  ];

  ws.columns = [
    { header: headers[0], key: 'num', width: 15 },
    { header: headers[1], key: 'tech', width: 18 },
    { header: headers[2], key: 'model', width: 16 },
    { header: headers[3], key: 'plc', width: 18 },
    { header: headers[4], key: 'sw', width: 15 },
    { header: headers[5], key: 'alarms', width: 17 },
    { header: headers[6], key: 'aviMode', width: 15 },
    { header: headers[7], key: 'aviTech', width: 20 },
    { header: headers[8], key: 'chiro', width: 14 },
    { header: headers[9], key: 'chiroTech', width: 22 },
    { header: headers[10], key: 'notes', width: 28 },
  ];
  styleHeaderRow(ws, headers.length);

  const wsCat = wb.addWorksheet('_Catalogos');
  wsCat.state = 'veryHidden';
  [...WIND_TECHNOLOGISTS].sort((a, b) => a.localeCompare(b, 'es')).forEach((t, i) => {
    wsCat.getCell(i + 1, 1).value = t;
  });
  ['Ninguna', 'Automática', 'Manual'].forEach((m, i) => {
    wsCat.getCell(i + 1, 2).value = m;
  });
  ['NO', 'SI'].forEach((c, i) => {
    wsCat.getCell(i + 1, 3).value = c;
  });
  [...DEFAULT_AVIFAUNA_TECHNOLOGISTS].sort((a, b) => a.localeCompare(b, 'es')).forEach((ft, i) => {
    wsCat.getCell(i + 1, 4).value = ft;
  });

  let slug = 'Vacia';
  if (installationId) {
    const [inst, turbines] = await Promise.all([
      database.installations.get(installationId),
      database.windTurbines
        .where('installationId')
        .equals(installationId)
        .toArray(),
    ]);
    if (inst) {
      slug = inst.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    }
    turbines.sort((a, b) =>
      a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
    );
    for (const t of turbines) {
      ws.addRow({
        num: extractTurbineOrdinal(t.turbineNumber) ?? t.turbineNumber,
        tech: t.technologist ?? '',
        model: t.model ?? '',
        plc: t.plcType ?? '',
        sw: t.swVersion ?? '',
        alarms: t.alarmsVersion ?? '',
        aviMode:
          t.avifaunaMode === 'auto'
            ? 'Automática'
            : t.avifaunaMode === 'manual'
              ? 'Manual'
              : 'Ninguna',
        aviTech:
          t.avifaunaTechnologist ??
          (t.avifaunaMode === 'auto' ? t.faunaTechnologist ?? '' : ''),
        chiro: t.hasChiroptera ? 'SI' : 'NO',
        chiroTech:
          t.chiropteraTechnologist ??
          (t.hasChiroptera ? t.faunaTechnologist ?? '' : ''),
        notes: t.notes ?? '',
      });
    }
  }

  const maxR = Math.max(400, ws.rowCount + 80);
  for (let r = 2; r <= maxR; r += 1) {
    ws.getCell(r, 1).dataValidation = {
      type: 'whole',
      operator: 'greaterThanOrEqual',
      allowBlank: false,
      formulae: [1],
      showErrorMessage: true,
      errorTitle: 'Número entero obligatorio',
      error:
        'Escribe únicamente el número entero de la máquina (ej. 1, 2, 10). Al importar, el sistema le asignará AE01, AE02, AE10…',
    };
    ws.getCell(r, 2).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'_Catalogos'!$A$1:$A$${WIND_TECHNOLOGISTS.length}`],
      showErrorMessage: false,
    };
    ws.getCell(r, 7).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ["'_Catalogos'!$B$1:$B$3"],
      showErrorMessage: true,
      errorTitle: 'Valor Avifauna',
      error: 'Elige Ninguna, Automática o Manual.',
    };
    ws.getCell(r, 8).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'_Catalogos'!$D$1:$D$${DEFAULT_AVIFAUNA_TECHNOLOGISTS.length}`],
      showErrorMessage: false,
    };
    ws.getCell(r, 9).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ["'_Catalogos'!$C$1:$C$2"],
      showErrorMessage: true,
      errorTitle: 'Valor Quirópteros',
      error: 'Elige SI o NO.',
    };
    ws.getCell(r, 10).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'_Catalogos'!$D$1:$D$${DEFAULT_AVIFAUNA_TECHNOLOGISTS.length}`],
      showErrorMessage: false,
    };
  }

  buildStyledLegendAndManualSheet(wb, {
    title: 'Manual de Uso y Leyenda — Plantilla de Aerogeneradores',
    subtitleNotice:
      'Esta pestaña es informativa y se ignora automáticamente al cargar. Los cambios se sincronizan con la ficha general del parque eólico.',
    fields: [
      {
        field: 'Nº Máquina*',
        requirement: 'SÍ (Numérico entero >= 1)',
        description:
          'Escribe únicamente el número entero del aerogenerador. Al cargar la plantilla, PSPnet Manager le asigna automáticamente el prefijo AE + número formateado (1 → AE01, 2 → AE02, 10 → AE10) e impide duplicados.',
        example: '1, 2, 10  (crea AE01, AE02, AE10)',
      },
      {
        field: 'Tecnólogo',
        requirement: 'Recomendado',
        description: 'Fabricante principal del aerogenerador (seleccionable en desplegable o texto libre).',
        example: 'Gamesa / Vestas / Nordex',
      },
      {
        field: 'Modelo',
        requirement: 'Opcional',
        description: 'Modelo comercial y rotor/potencia unitaria de la máquina.',
        example: 'G87-2.0MW / V110',
      },
      {
        field: 'Tipo de PLC',
        requirement: 'Opcional',
        description: 'Familia o modelo del autómata de control del aerogenerador.',
        example: 'Bachmann M1 / Siemens S7',
      },
      {
        field: 'Versión SW',
        requirement: 'Opcional',
        description: 'Versión activa del firmware o software de control en máquina.',
        example: 'v4.12.0',
      },
      {
        field: 'Versión Alarmas',
        requirement: 'Opcional',
        description: 'Versión del listado o mapa de alarmas cargado.',
        example: 'ALM_2026_R1',
      },
      {
        field: 'Avifauna',
        requirement: 'Opcional (Desplegable)',
        description: 'Modo de protección de avifauna en este aerogenerador: Ninguna, Automática o Manual.',
        example: 'Automática / Manual / Ninguna',
      },
      {
        field: 'Tecnólogo Avifauna',
        requirement: 'Opcional',
        description: 'Proveedor independiente del sistema de Avifauna Automática (cuando Avifauna = Automática).',
        example: 'DTBird / Artificial Vision',
      },
      {
        field: 'Quirópteros',
        requirement: 'Opcional (SI / NO)',
        description: 'Indica con SI o NO en el desplegable si el aerogenerador cuenta con sistema de Quirópteros.',
        example: 'SI   ó   NO',
      },
      {
        field: 'Tecnólogo Quirópteros',
        requirement: 'Opcional',
        description: 'Proveedor independiente del sistema de detección de Quirópteros (cuando Quirópteros = SI).',
        example: 'Biodiv / Bioseco',
      },
      {
        field: 'Observaciones',
        requirement: 'Opcional',
        description: 'Notas particulares de operación, mantenimiento o condicionantes ambientales.',
        example: 'Revisión anual cámara sector norte',
      },
    ],
    workflowSteps: [
      {
        stepTitle: 'Actualización masiva de SW / PLC',
        detail:
          'Descarga la plantilla rellena de un parque eólico existente, actualiza versiones de SW, PLC o tecnólogos ambientales en Excel y vuelve a subirla.',
      },
      {
        stepTitle: 'Numeración automática AE + número y Anti-duplicados',
        detail:
          'Introduce sólo números en «Nº Máquina*» (ej. 1, 2, 10); el análisis previo te mostrará el total de aeros a añadir junto con ejemplos del nombre final (AE01, AE02, AE10) y permitirá editar y pulsar «Aplicar» si hubiera algún duplicado.',
      },
    ],
  });

  const stamp = getSpainFileTimestamp(false);
  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    buffer as ArrayBuffer,
    `Plantilla_Aerogeneradores_${slug}_${stamp}.xlsx`
  );
}

/**
 * Autodetecta la familia y tipología de una hoja Excel subida.
 */
export function detectTemplateKindFromSheet(
  sheetName: string,
  headers: string[]
):
  | { family: 'installations'; kind: InstallationTemplateKind }
  | { family: 'network' }
  | { family: 'turbines' } {
  const normSheet = normalizeExcelHeaderKey(sheetName);
  const normHeaders = headers.map((h) => normalizeExcelHeaderKey(h));

  if (
    normSheet.includes('instalaciones eolica') ||
    normHeaders.some((h) => h === 'n aeros' || h === 'avifauna m')
  ) {
    return { family: 'installations', kind: 'wind' };
  }
  if (
    normSheet.includes('instalaciones solar') ||
    normHeaders.some((h) => h === 'n cts' || h === 'n trackers')
  ) {
    return { family: 'installations', kind: 'pv' };
  }
  if (
    normSheet.includes('instalaciones set') ||
    normHeaders.some((h) => h === 'cabecera')
  ) {
    return { family: 'installations', kind: 'substation' };
  }
  if (
    normSheet.includes('aerogenerador') ||
    normHeaders.some((h) => h === 'n maquina' || h === 'tipo de plc')
  ) {
    return { family: 'turbines' };
  }
  return { family: 'network' };
}

function getCellByAliases(
  row: Record<string, string>,
  aliases: string[]
): string {
  const normAliases = aliases.map((a) => normalizeExcelHeaderKey(a));
  for (const [k, val] of Object.entries(row)) {
    const nk = normalizeExcelHeaderKey(k);
    if (normAliases.includes(nk)) {
      return sanitizeText(val);
    }
  }
  return '';
}

function parseFaunaCodesField(
  raw: string,
  totalCount: number
): { all: boolean; listStr: string } {
  const clean = sanitizeText(raw);
  if (!clean) return { all: false, listStr: '' };
  if (clean.toUpperCase() === 'ALL' || clean.toUpperCase() === 'TODOS') {
    return { all: true, listStr: '' };
  }
  const tokens = clean
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const formatted = tokens.map((tok) => {
    if (/^\d+$/.test(tok)) {
      return formatCanonicalTurbineCode(Number(tok), totalCount || 99);
    }
    return tok.toUpperCase();
  });
  return { all: false, listStr: formatted.join(', ') };
}

function parseStrictNonNegativeNumber(
  raw: string,
  fieldLabel: string,
  integerOnly: boolean,
  errors: string[]
): number | undefined {
  if (!raw) return undefined;
  const normalized = raw.replace(',', '.');
  const num = Number(normalized);
  if (Number.isNaN(num) || num < 0) {
    errors.push(`«${fieldLabel}» tiene un valor numérico inválido (${raw}).`);
    return undefined;
  }
  if (integerOnly && !Number.isInteger(num)) {
    errors.push(`«${fieldLabel}» debe ser un número entero (${raw}).`);
    return Math.round(num);
  }
  return num;
}

/**
 * ANÁLISIS PREVIO DE PLANTILLA DE INSTALACIONES (Eólica, Solar FV, SET):
 * - Comprueba errores de campos obligatorios y formatos numéricos / SI-NO.
 * - Comprueba duplicados dentro del propio Excel y contra instalaciones ya existentes en la App:
 *   Permite corregir el nombre ahí mismo, actualizar la existente (si vienes de plantilla rellena) o rechazar/omitir la fila.
 * - Prepara el reparto interactivo de aerogeneradores cuando hay 2 o más tecnólogos en un parque eólico.
 */
export async function buildInstallationsDiffPlan(
  rows: Array<Record<string, string>>,
  kind: InstallationTemplateKind,
  database: PSPnetDatabase = db
): Promise<SmartDiffPlan> {
  const existingAll = await database.installations.toArray();
  const byNormName = new Map(
    existingAll.map((i) => [normalizeForSearch(i.name), i])
  );
  const byNormCode = new Map(
    existingAll
      .filter((i) => Boolean(i.code))
      .map((i) => [normalizeForSearch(i.code!), i])
  );

  const seenExcelNames = new Set<string>();
  const seenExistingIdsInExcel = new Set<string>();
  const entries: DiffChangeEntry[] = [];
  const deleted: DiffChangeEntry[] = [];

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const name = getCellByAliases(row, ['nombre', 'instalacion', 'parque']);
    const code = getCellByAliases(row, ['siglas', 'codigo']) || undefined;
    const actionCol = getCellByAliases(row, ['accion', 'operacion']).toUpperCase();

    if (!name && !code) return;

    const existing =
      (name ? byNormName.get(normalizeForSearch(name)) : undefined) ??
      (code ? byNormCode.get(normalizeForSearch(code)) : undefined);

    if (existing) {
      seenExistingIdsInExcel.add(existing.id);
    }

    if (actionCol === 'ELIMINAR' || actionCol === 'BORRAR' || actionCol === 'DELETE') {
      if (existing) {
        deleted.push({
          key: `del::${existing.id}`,
          rowIndex: rowNumber,
          action: 'delete',
          title: existing.name,
          detail: 'Marcada explícitamente con ELIMINAR en la plantilla.',
          targetEntityId: existing.id,
          validationErrors: [],
          payload: {},
        });
      }
      return;
    }

    const errors: string[] = [];
    if (!name || name.length < 2) {
      errors.push('Falta el campo obligatorio «Nombre*» (mínimo 2 caracteres).');
    }

    const normName = normalizeForSearch(name);
    const isDupInExcel = Boolean(normName && seenExcelNames.has(normName));
    if (normName) seenExcelNames.add(normName);

    const nomRaw = getCellByAliases(row, ['nominal mw', 'potencia nominal']);
    const relRaw = getCellByAliases(row, ['liberada mw', 'potencia liberada']);
    const location = getCellByAliases(row, ['ubicacion', 'localizacion']);
    const evacSetRaw =
      kind !== 'substation'
        ? getCellByAliases(row, [
            'set asociada',
            'set evacuacion',
            'subestacion asociada',
            'subestacion evacuacion',
            'set de evacuacion',
          ])
        : '';
    const matchedEvacSet = evacSetRaw
      ? existingAll.find(
          (i) =>
            i.type === 'substation' &&
            normalizeForSearch(i.name) === normalizeForSearch(evacSetRaw)
        )
      : undefined;
    const notes = sanitizeMultilineText(
      getCellByAliases(row, ['observaciones', 'notas'])
    );

    const nominalPowerMw = parseStrictNonNegativeNumber(
      nomRaw,
      'Nominal Mw',
      false,
      errors
    );
    const releasedPowerMw =
      kind !== 'substation'
        ? parseStrictNonNegativeNumber(relRaw, 'Liberada Mw', false, errors)
        : undefined;

    const payload: Record<string, unknown> = {
      name: name || `Fila_${rowNumber}`,
      code,
      type: kind,
      location,
      evacuationSubstationId: matchedEvacSet?.id,
      evacuationSubstationName:
        matchedEvacSet?.name ?? (evacSetRaw || undefined),
      nominalPowerMw,
      releasedPowerMw,
      notes,
    };

    if (kind === 'wind') {
      const aerosRaw = getCellByAliases(row, ['n aeros', 'no aeros', 'aeros']);
      const parsedAeros = parseStrictNonNegativeNumber(
        aerosRaw,
        'Nº Aeros*',
        true,
        errors
      );
      if (parsedAeros === undefined || parsedAeros < 1) {
        errors.push('«Nº Aeros*» es obligatorio y debe ser al menos 1.');
      }
      const turbineCount = parsedAeros ?? 0;

      const techRaw = getCellByAliases(row, ['tecnologo', 'tecnologos']);
      const turbineTechnologists = techRaw
        .split(/[,;/]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (turbineTechnologists.length === 0) {
        errors.push('«Tecnólogo*» es obligatorio.');
      }

      const aviM = parseFaunaCodesField(
        getCellByAliases(row, ['avifauna m', 'avifauna manual']),
        turbineCount
      );
      const aviA = parseFaunaCodesField(
        getCellByAliases(row, ['avifauna a', 'avifauna auto', 'avifauna automatica']),
        turbineCount
      );
      const chiro = parseFaunaCodesField(
        getCellByAliases(row, ['quiropteros', 'quiroptero']),
        turbineCount
      );

      payload.turbineCount = turbineCount;
      payload.turbineTechnologists = turbineTechnologists;
      if (existing?.turbineTechAssignments && turbineTechnologists.length > 1) {
        payload.turbineTechAssignments = { ...existing.turbineTechAssignments };
      }
      payload.avifaunaConfig =
        aviM.all || aviA.all || aviM.listStr || aviA.listStr
          ? {
              enabled: true,
              allTurbinesAuto: aviA.all,
              allTurbinesManual: !aviA.all && aviM.all,
              autoTurbinesList: aviA.listStr,
              manualTurbinesList: aviM.listStr,
              autoTechnologist: existing?.avifaunaConfig?.autoTechnologist,
            }
          : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };
      payload.chiropteraConfig =
        chiro.all || chiro.listStr
          ? {
              enabled: true,
              allTurbinesAuto: chiro.all,
              autoTurbinesList: chiro.listStr,
              technologist: existing?.chiropteraConfig?.technologist,
            }
          : { enabled: false, autoTurbinesList: '' };
    } else if (kind === 'pv') {
      const ctsRaw = getCellByAliases(row, ['n cts', 'no cts', 'cts']);
      const trkRaw = getCellByAliases(row, ['n trackers', 'no trackers', 'trackers']);
      const ctCount = parseStrictNonNegativeNumber(
        ctsRaw,
        'Nº CTs',
        true,
        errors
      );
      const trackersCount = parseStrictNonNegativeNumber(
        trkRaw,
        'Nº Trackers',
        true,
        errors
      );
      payload.pvConfig = {
        ...(existing?.pvConfig ?? {}),
        ctCount,
        trackersCount,
      };
    } else {
      const cabRaw = getCellByAliases(row, ['cabecera']).toUpperCase();
      if (!cabRaw || !['SI', 'SÍ', 'NO', 'YES', 'TRUE', 'FALSE'].includes(cabRaw)) {
        errors.push('«Cabecera*» es obligatorio y debe ser SI o NO.');
      }
      payload.isHeaderSubstation =
        cabRaw === 'SI' || cabRaw === 'SÍ' || cabRaw === 'YES' || cabRaw === 'TRUE';
    }

    if (isDupInExcel) {
      entries.push({
        key: `row::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'add',
        title: String(payload.name),
        detail: `Fila ${rowNumber}: Nombre repetido dentro del mismo archivo Excel. Corrígelo o descarta la fila.`,
        duplicateKind: 'duplicate_in_excel',
        duplicateResolution: 'block_until_resolved',
        validationErrors: errors,
        payload,
      });
      return;
    }

    if (!existing) {
      entries.push({
        key: `row::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'add',
        title: String(payload.name),
        detail:
          kind === 'wind'
            ? `Nueva planta eólica (En preparación) · ${payload.turbineCount ?? 0} aeros · ${(payload.turbineTechnologists as string[]).join(', ') || 'Sin tecnólogo'}`
            : kind === 'pv'
              ? `Nueva planta fotovoltaica (En preparación) · ${(payload.pvConfig as { ctCount?: number })?.ctCount ?? 0} CTs · ${(payload.pvConfig as { trackersCount?: number })?.trackersCount ?? 0} Trackers`
              : `Nueva SET (En preparación) · Cabecera: ${payload.isHeaderSubstation ? 'SÍ' : 'NO'}`,
        validationErrors: errors,
        payload,
      });
      return;
    }

    // Ya existe en la base de datos: calcular si trae modificaciones respecto al parque guardado
    const diffs: string[] = [];
    if ((code ?? '') !== (existing.code ?? '')) {
      diffs.push(`Siglas: ${existing.code || '—'} → ${code || '—'}`);
    }
    if (nominalPowerMw !== existing.nominalPowerMw) {
      diffs.push(`Nominal: ${existing.nominalPowerMw ?? '—'} → ${nominalPowerMw ?? '—'} MW`);
    }
    if (kind !== 'substation' && releasedPowerMw !== existing.releasedPowerMw) {
      diffs.push(`Liberada: ${existing.releasedPowerMw ?? '—'} → ${releasedPowerMw ?? '—'} MW`);
    }
    if (location !== existing.location) {
      diffs.push(`Ubicación: ${existing.location || '—'} → ${location || '—'}`);
    }
    if (
      kind !== 'substation' &&
      ((payload.evacuationSubstationName as string | undefined) ?? '') !==
        (existing.evacuationSubstationName ?? '')
    ) {
      diffs.push(
        `SET Asociada: ${existing.evacuationSubstationName || '—'} → ${(payload.evacuationSubstationName as string | undefined) || '—'}`
      );
    }
    if (kind === 'wind') {
      if (payload.turbineCount !== existing.turbineCount) {
        diffs.push(`Nº Aeros: ${existing.turbineCount ?? 0} → ${payload.turbineCount}`);
      }
      const nextTechsStr = (payload.turbineTechnologists as string[]).join(', ');
      const curTechsStr = (existing.turbineTechnologists ?? []).join(', ');
      if (nextTechsStr !== curTechsStr) {
        diffs.push(`Tecnólogos: ${curTechsStr || '—'} → ${nextTechsStr}`);
      }
    }
    if (kind === 'pv') {
      const nextPv = payload.pvConfig as { ctCount?: number; trackersCount?: number };
      if (
        nextPv.ctCount !== existing.pvConfig?.ctCount ||
        nextPv.trackersCount !== existing.pvConfig?.trackersCount
      ) {
        diffs.push(
          `CTs/Trackers: ${existing.pvConfig?.ctCount ?? 0}/${existing.pvConfig?.trackersCount ?? 0} → ${nextPv.ctCount ?? 0}/${nextPv.trackersCount ?? 0}`
        );
      }
    }
    if (
      kind === 'substation' &&
      Boolean(payload.isHeaderSubstation) !== Boolean(existing.isHeaderSubstation)
    ) {
      diffs.push(
        `Cabecera: ${existing.isHeaderSubstation ? 'SÍ' : 'NO'} → ${payload.isHeaderSubstation ? 'SÍ' : 'NO'}`
      );
    }
    if (notes !== existing.notes) {
      diffs.push('Observaciones modificadas');
    }

    // Por defecto BLOQUEA el duplicado (`block_until_resolved`) para impedir duplicar instalaciones por error,
    // permitiendo al usuario: 1) Corregir el nombre en vivo, 2) Autorizar actualizar la existente (si venía de plantilla rellena), o 3) Omitirla!
    entries.push({
      key: `row::${rowNumber}`,
      rowIndex: rowNumber,
      action: diffs.length > 0 ? 'modify' : 'unchanged',
      title: existing.name,
      detail:
        diffs.length > 0
          ? `Ya existe «${existing.name}». Diferencias detectadas: ${diffs.join(' · ')}`
          : `Ya existe «${existing.name}» con idénticos datos (duplicado exacto).`,
      targetEntityId: existing.id,
      duplicateKind: 'existing_in_db',
      duplicateResolution: 'block_until_resolved',
      validationErrors: errors,
      payload,
    });
  });

  // Instalaciones de esa misma tipología ausentes en la hoja (por si cargó una plantilla rellena de "Todas" tras borrar alguna fila)
  const existingOfSameKind = existingAll.filter((i) => i.type === kind);
  for (const inst of existingOfSameKind) {
    if (!seenExistingIdsInExcel.has(inst.id)) {
      deleted.push({
        key: `missing::${inst.id}`,
        rowIndex: 0,
        action: 'delete',
        title: inst.name,
        detail: 'Presente en la app pero ausente en las filas de esta plantilla.',
        targetEntityId: inst.id,
        validationErrors: [],
        payload: {},
      });
    }
  }

  return {
    domain: 'installations',
    installationKind: kind,
    targetInstallationName:
      kind === 'wind'
        ? 'Instalaciones Eólicas'
        : kind === 'pv'
          ? 'Instalaciones Fotovoltaicas'
          : 'Subestaciones (SET)',
    targetInstallationExists: existingOfSameKind.length > 0,
    entries,
    deleted,
  };
}

/**
 * Ejecuta el plan validado de Instalaciones creando TODOS sus elementos (incluidos todos los aerogeneradores AE01..AEN y reparto por tecnólogo).
 */
export async function applyInstallationsDiffPlan(
  plan: SmartDiffPlan,
  includeDeletions: boolean,
  database: PSPnetDatabase = db
): Promise<{ created: number; updated: number; deleted: number; skipped: number }> {
  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      'Importación de plantilla de instalaciones'
    );
  }

  let created = 0;
  let updated = 0;
  let deletedCnt = 0;
  let skipped = 0;

  for (const item of plan.entries) {
    if (item.duplicateResolution === 'skip_row') {
      skipped += 1;
      continue;
    }
    if (item.duplicateResolution === 'block_until_resolved') {
      throw new Error(
        `Resuelve o descarta primero el duplicado en «${item.title}» antes de aplicar la carga.`
      );
    }
    if (item.validationErrors.length > 0) {
      throw new Error(
        `Corrige los errores de «${item.title}»: ${item.validationErrors.join(' ')}`
      );
    }

    const p = item.payload;

    if (
      item.duplicateKind === 'existing_in_db' &&
      item.duplicateResolution === 'update_existing' &&
      item.targetEntityId
    ) {
      if (database === db) {
        await installationRepository.update(
          item.targetEntityId,
          p as UpdateInstallationPatch
        );
      } else {
        const cur = await database.installations.get(item.targetEntityId);
        if (cur) {
          const merged: Installation = {
            ...cur,
            ...(p as Partial<Installation>),
            updatedAt: nowIso(),
          };
          await database.installations.put(merged);
          await syncInstallationToWindTurbines(database, merged);
        }
      }
      updated += 1;
      continue;
    }

    // Alta de nueva instalación (creando también su esquema primario y TODOS sus aerogeneradores en `windTurbines`!)
    if (database === db) {
      await installationRepository.create({
        ...(p as unknown as CreateInstallationInput),
        status: 'in_preparation',
      });
    } else {
      const now = nowIso();
      const id = generateId();
      const inst: Installation = {
        id,
        name: String(p.name),
        code: p.code ? String(p.code) : undefined,
        type: (p.type as Installation['type']) ?? 'wind',
        location: String(p.location ?? ''),
        status: 'in_preparation',
        nominalPowerMw: p.nominalPowerMw as number | undefined,
        releasedPowerMw: p.releasedPowerMw as number | undefined,
        isHeaderSubstation: Boolean(p.isHeaderSubstation),
        evacuationSubstationId: p.evacuationSubstationId as string | undefined,
        evacuationSubstationName: p.evacuationSubstationName as string | undefined,
        turbineCount: p.turbineCount as number | undefined,
        turbineTechnologists: (p.turbineTechnologists as string[]) ?? [],
        turbineTechAssignments: p.turbineTechAssignments as
          | Record<string, string>
          | undefined,
        pvConfig: p.pvConfig as Installation['pvConfig'],
        avifaunaConfig: p.avifaunaConfig as Installation['avifaunaConfig'],
        chiropteraConfig: p.chiropteraConfig as Installation['chiropteraConfig'],
        notes: String(p.notes ?? ''),
        customFields: {},
        createdAt: now,
        updatedAt: now,
      };
      await database.installations.add(inst);
      await syncInstallationToWindTurbines(database, inst);
    }
    created += 1;
  }

  if (includeDeletions) {
    for (const item of plan.deleted) {
      if (!item.targetEntityId) continue;
      if (database === db) {
        await installationRepository.deleteCascade(item.targetEntityId);
      } else {
        await database.installations.delete(item.targetEntityId);
      }
      deletedCnt += 1;
    }
  }

  return { created, updated, deleted: deletedCnt, skipped };
}

/**
 * ANÁLISIS PREVIO DE PLANTILLA DE AEROGENERADORES (Vacía o Rellena):
 * - Impide duplicados de Nº Máquina tanto dentro del Excel como contra máquinas existentes del parque.
 * - Permite corregir el número de aero ahí mismo, actualizar la máquina existente (cuando viene de plantilla rellena) o rechazar/omitir la fila.
 * - Detecta eliminaciones de aerogeneradores ausentes si se desea sincronización completa con código aleatorio.
 */
export async function buildTurbinesSmartDiffPlan(params: {
  rows: Array<Record<string, string>>;
  targetInstallationId?: string;
  newInstallationName?: string;
  database?: PSPnetDatabase;
}): Promise<SmartDiffPlan> {
  const {
    rows,
    targetInstallationId,
    newInstallationName,
    database = db,
  } = params;

  const existingInst = targetInstallationId
    ? await database.installations.get(targetInstallationId)
    : undefined;

  const existingTurbines = existingInst
    ? await database.windTurbines
        .where('installationId')
        .equals(existingInst.id)
        .toArray()
    : [];

  const byUniqueKey = new Map<string, WindTurbine>();
  for (const tb of existingTurbines) {
    byUniqueKey.set(normalizeTurbineUniqueKey(tb.turbineNumber), tb);
  }

  let maxOrdHint = existingTurbines.length;
  for (const r of rows) {
    const nr = getCellByAliases(r, [
      'n maquina',
      'no maquina',
      'maquina',
      'numero',
      'aerogenerador',
      'aero',
    ]);
    const ord = extractTurbineOrdinal(nr);
    if (ord !== null && ord > maxOrdHint) maxOrdHint = ord;
  }

  const seenExcelKeys = new Set<string>();
  const seenExistingIds = new Set<string>();
  const entries: DiffChangeEntry[] = [];
  const deleted: DiffChangeEntry[] = [];

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const numRaw = getCellByAliases(row, [
      'n maquina',
      'no maquina',
      'maquina',
      'numero',
      'aerogenerador',
      'aero',
    ]);
    const actionCol = getCellByAliases(row, ['accion', 'operacion']).toUpperCase();
    if (!numRaw) return;

    const parsedCode = parseNumericTurbineToAeCode(numRaw, maxOrdHint);
    const canonicalCode = parsedCode.canonicalCode || numRaw;
    const uKey = normalizeTurbineUniqueKey(canonicalCode);
    const matched = byUniqueKey.get(uKey);
    if (matched) seenExistingIds.add(matched.id);

    if (actionCol === 'ELIMINAR' || actionCol === 'BORRAR' || actionCol === 'DELETE') {
      if (matched) {
        deleted.push({
          key: `del::${matched.id}`,
          rowIndex: rowNumber,
          action: 'delete',
          title: matched.turbineNumber,
          detail: 'Marcado con ELIMINAR en la plantilla.',
          targetEntityId: matched.id,
          validationErrors: [],
          payload: {},
        });
      }
      return;
    }

    const errors: string[] = [];
    if (parsedCode.error) {
      errors.push(parsedCode.error);
    }

    const isDupInExcel = seenExcelKeys.has(uKey);
    seenExcelKeys.add(uKey);

    const technologist = getCellByAliases(row, ['tecnologo']);
    const model = getCellByAliases(row, ['modelo']);
    const plcType = getCellByAliases(row, ['tipo de plc', 'plc']);
    const swVersion = getCellByAliases(row, ['version sw', 'sw']);
    const alarmsVersion = getCellByAliases(row, ['version alarmas', 'alarmas']);

    const aviRaw = normalizeForSearch(getCellByAliases(row, ['avifauna']));
    const avifaunaMode: 'none' | 'auto' | 'manual' =
      aviRaw.startsWith('auto')
        ? 'auto'
        : aviRaw.startsWith('man')
          ? 'manual'
          : 'none';
    const avifaunaTechnologist =
      avifaunaMode === 'auto'
        ? getCellByAliases(row, ['tecnologo avifauna']) || undefined
        : undefined;

    const chiroRaw = getCellByAliases(row, ['quiropteros', 'quiroptero']).toUpperCase();
    const hasChiroptera =
      chiroRaw === 'SI' || chiroRaw === 'SÍ' || chiroRaw === 'YES' || chiroRaw === 'TRUE';
    const chiropteraTechnologist = hasChiroptera
      ? getCellByAliases(row, ['tecnologo quiropteros']) || undefined
      : undefined;

    const notes = sanitizeMultilineText(
      getCellByAliases(row, ['observaciones', 'notas'])
    );

    const payload = {
      rawExcelNumber: numRaw,
      turbineNumber: canonicalCode,
      technologist,
      model,
      plcType,
      swVersion,
      alarmsVersion,
      avifaunaMode,
      avifaunaTechnologist,
      hasChiroptera,
      chiropteraTechnologist,
      notes,
    };

    if (isDupInExcel) {
      entries.push({
        key: `tbrow::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'add',
        title: canonicalCode,
        detail: `Fila ${rowNumber} (valor Excel «${numRaw}» → ${canonicalCode}): Número de aerogenerador repetido dentro del mismo Excel.`,
        duplicateKind: 'duplicate_in_excel',
        duplicateResolution: 'block_until_resolved',
        validationErrors: errors,
        payload,
      });
      return;
    }

    if (!matched) {
      entries.push({
        key: `tbrow::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'add',
        title: canonicalCode,
        detail: [
          `Excel «${numRaw}» → ${canonicalCode}`,
          technologist || 'Sin tecnólogo',
          model,
          plcType,
          swVersion,
          avifaunaMode !== 'none' ? `Avifauna ${avifaunaMode}` : '',
          hasChiroptera ? 'Quirópteros' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        validationErrors: errors,
        payload,
      });
      return;
    }

    const diffs: string[] = [];
    if (matched.technologist !== technologist) {
      diffs.push(`Tecnólogo: ${matched.technologist || '—'} → ${technologist || '—'}`);
    }
    if (matched.model !== model) {
      diffs.push(`Modelo: ${matched.model || '—'} → ${model || '—'}`);
    }
    if (matched.plcType !== plcType) {
      diffs.push(`PLC: ${matched.plcType || '—'} → ${plcType || '—'}`);
    }
    if (matched.swVersion !== swVersion) {
      diffs.push(`SW: ${matched.swVersion || '—'} → ${swVersion || '—'}`);
    }
    if (matched.alarmsVersion !== alarmsVersion) {
      diffs.push(`Alarmas: ${matched.alarmsVersion || '—'} → ${alarmsVersion || '—'}`);
    }
    if ((matched.avifaunaMode ?? 'none') !== avifaunaMode) {
      diffs.push(`Avifauna: ${matched.avifaunaMode ?? 'none'} → ${avifaunaMode}`);
    }
    if (Boolean(matched.hasChiroptera) !== hasChiroptera) {
      diffs.push(`Quirópteros: ${matched.hasChiroptera ? 'SÍ' : 'NO'} → ${hasChiroptera ? 'SÍ' : 'NO'}`);
    }
    if (
      (matched.avifaunaTechnologist ?? '') !== (avifaunaTechnologist ?? '') ||
      (matched.chiropteraTechnologist ?? '') !== (chiropteraTechnologist ?? '')
    ) {
      diffs.push('Tecnólogo ambiental actualizado');
    }
    if (matched.notes !== notes) {
      diffs.push('Observaciones modificadas');
    }

    entries.push({
      key: `tbrow::${rowNumber}`,
      rowIndex: rowNumber,
      action: diffs.length > 0 ? 'modify' : 'unchanged',
      title: matched.turbineNumber,
      detail:
        diffs.length > 0
          ? `Ya existe «${matched.turbineNumber}». Cambios: ${diffs.join(' · ')}`
          : `Ya existe «${matched.turbineNumber}» con los mismos datos (duplicado).`,
      targetEntityId: matched.id,
      duplicateKind: 'existing_in_db',
      duplicateResolution: 'block_until_resolved',
      validationErrors: errors,
      payload,
    });
  });

  for (const tb of existingTurbines) {
    if (!seenExistingIds.has(tb.id)) {
      deleted.push({
        key: `tbmissing::${tb.id}`,
        rowIndex: 0,
        action: 'delete',
        title: tb.turbineNumber,
        detail: 'Presente en el parque pero eliminado de las filas de la plantilla.',
        targetEntityId: tb.id,
        validationErrors: [],
        payload: {},
      });
    }
  }

  return {
    domain: 'turbines',
    targetInstallationId: existingInst?.id,
    targetInstallationName:
      existingInst?.name ?? (newInstallationName?.trim() || 'Nuevo Parque Eólico'),
    targetInstallationExists: Boolean(existingInst),
    entries,
    deleted,
  };
}

/**
 * Aplica el plan validado de Aerogeneradores (creando parque si no existe, altas sin duplicar, modificaciones y bajas con deshacer).
 */
export async function applyTurbinesSmartDiffPlan(params: {
  plan: SmartDiffPlan;
  applyDeletions: boolean;
  newInstallationParams?: CreateInstallationInput;
  database?: PSPnetDatabase;
}): Promise<{
  installationId: string;
  added: number;
  modified: number;
  deleted: number;
  skipped: number;
}> {
  const { plan, applyDeletions, newInstallationParams, database = db } = params;

  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Carga de Plantilla de Aerogeneradores en «${plan.targetInstallationName}»`
    );
  }

  let installationId = plan.targetInstallationId ?? '';
  if (!installationId) {
    const createPayload: CreateInstallationInput = newInstallationParams
      ? {
          ...newInstallationParams,
          name: newInstallationParams.name || plan.targetInstallationName,
          type: 'wind',
        }
      : {
          name: plan.targetInstallationName,
          type: 'wind',
          status: 'in_preparation',
        };
    if (database === db) {
      const created = await installationRepository.create(createPayload);
      installationId = created.installation.id;
    } else {
      const tempRepo = new (installationRepository.constructor as new (
        d: PSPnetDatabase
      ) => typeof installationRepository)(database);
      const created = await tempRepo.create(createPayload);
      installationId = created.installation.id;
    }
  }

  let added = 0;
  let modified = 0;
  let deletedCnt = 0;
  let skipped = 0;

  await database.transaction(
    'rw',
    getSnapshotTransactionTables(database),
    async () => {
      await markPendingReviewIfValidated(
        database,
        installationId,
        'Carga de Plantilla de Aerogeneradores'
      );

      const now = nowIso();
      const currentInPark = await database.windTurbines
        .where('installationId')
        .equals(installationId)
        .toArray();
      const occupiedKeys = new Map(
        currentInPark.map((t) => [normalizeTurbineUniqueKey(t.turbineNumber), t.id])
      );

      for (const item of plan.entries) {
        if (item.duplicateResolution === 'skip_row') {
          skipped += 1;
          continue;
        }
        if (item.duplicateResolution === 'block_until_resolved') {
          throw new Error(
            `Resuelve o descarta primero el duplicado «${item.title}» antes de importar.`
          );
        }
        if (item.validationErrors.length > 0) {
          throw new Error(item.validationErrors.join(' '));
        }

        const p = item.payload as {
          turbineNumber: string;
          technologist: string;
          model: string;
          plcType: string;
          swVersion: string;
          alarmsVersion: string;
          avifaunaMode: 'none' | 'auto' | 'manual';
          avifaunaTechnologist?: string;
          hasChiroptera: boolean;
          chiropteraTechnologist?: string;
          notes: string;
        };

        if (
          item.duplicateKind === 'existing_in_db' &&
          item.duplicateResolution === 'update_existing' &&
          item.targetEntityId
        ) {
          const cur = await database.windTurbines.get(item.targetEntityId);
          if (cur) {
            await database.windTurbines.put({
              ...cur,
              turbineNumber: p.turbineNumber,
              technologist: p.technologist,
              model: p.model,
              plcType: p.plcType,
              swVersion: p.swVersion,
              alarmsVersion: p.alarmsVersion,
              avifaunaMode: p.avifaunaMode,
              avifaunaTechnologist: p.avifaunaTechnologist,
              hasChiroptera: p.hasChiroptera,
              chiropteraTechnologist: p.chiropteraTechnologist,
              notes: p.notes,
              updatedAt: now,
            });
            modified += 1;
          }
          continue;
        }

        const wantedKey = normalizeTurbineUniqueKey(p.turbineNumber);
        if (occupiedKeys.has(wantedKey)) {
          throw new Error(
            `El número de máquina «${p.turbineNumber}» sigue estando duplicado en el parque.`
          );
        }

        const newId = generateId();
        await database.windTurbines.add({
          id: newId,
          installationId,
          turbineNumber: p.turbineNumber,
          technologist: p.technologist,
          model: p.model,
          plcType: p.plcType,
          swVersion: p.swVersion,
          alarmsVersion: p.alarmsVersion,
          avifaunaMode: p.avifaunaMode,
          avifaunaTechnologist: p.avifaunaTechnologist,
          hasChiroptera: p.hasChiroptera,
          chiropteraTechnologist: p.chiropteraTechnologist,
          notes: p.notes,
          createdAt: now,
          updatedAt: now,
        });
        occupiedKeys.set(wantedKey, newId);
        added += 1;
      }

      if (applyDeletions && plan.deleted.length > 0) {
        const idsToDel = plan.deleted
          .map((d) => d.targetEntityId)
          .filter((id): id is string => Boolean(id));
        if (idsToDel.length > 0) {
          const removedItems = (
            await Promise.all(idsToDel.map((id) => database.windTurbines.get(id)))
          ).filter((t): t is WindTurbine => Boolean(t));
          if (removedItems.length > 0) {
            deletionUndoManager.push({
              label: `${removedItems.length} aerogenerador(es) eliminados por Plantilla Excel`,
              payload: { windTurbines: removedItems },
            });
            await database.windTurbines.bulkDelete(idsToDel);
            deletedCnt = removedItems.length;
          }
        }
      }

      await syncWindTurbinesToInstallation(database, installationId);
    }
  );

  return { installationId, added, modified, deleted: deletedCnt, skipped };
}

function parseIpWithSeparateMask(
  rawIp: string,
  rawMask: string,
  defaultPrefix: number,
  fieldName: string,
  errors: string[]
): { address: string; prefixLength: number } | null {
  const clean = sanitizeText(rawIp);
  if (!clean) return null;
  if (clean.includes('/')) {
    const [ipPart, prefPart] = clean.split('/');
    const ipClean = sanitizeText(ipPart);
    if (!isValidIpv4(ipClean)) {
      errors.push(`«${fieldName}» no es una IPv4 válida (${rawIp}).`);
      return null;
    }
    const p = parsePrefixOrMask(prefPart);
    if (p === null) {
      errors.push(`Prefijo inválido en «${fieldName}» (${rawIp}).`);
      return null;
    }
    return { address: ipClean, prefixLength: p };
  }
  if (!isValidIpv4(clean)) {
    errors.push(`«${fieldName}» no es una IPv4 válida (${rawIp}).`);
    return null;
  }
  if (rawMask) {
    const parsedM = parsePrefixOrMask(rawMask);
    if (parsedM === null) {
      errors.push(`Máscara inválida para «${fieldName}» (${rawMask}).`);
      return { address: clean, prefixLength: defaultPrefix };
    }
    return { address: clean, prefixLength: parsedM };
  }
  return { address: clean, prefixLength: defaultPrefix };
}

/**
 * ANÁLISIS DIFERENCIAL DE PLANTILLA DE RED:
 */
export interface NetworkRowPayload {
  name: string;
  role: DeviceRole;
  vendor: string;
  model?: string;
  serialNumber?: string;
  cabinetName?: string;
  ipCorp?: { address: string; prefixLength: number } | null;
  gwCorp?: string;
  ipLocal?: { address: string; prefixLength: number } | null;
  gwLocal?: string;
  ethLocalPort?: string;
  connectedToDeviceName?: string;
  ethRemotePort?: string;
  unifyHostName?: string;
  hasNat?: boolean;
  natDeviceName?: string;
  notes: string;
}

export function refreshNetworkDiffPlanValidations(
  plan: SmartDiffPlan,
  existingDevNames: string[],
  existingCabinetNames: string[]
): SmartDiffPlan {
  if (plan.domain !== 'network') return plan;

  const knownDevNorms = new Set<string>(
    existingDevNames.map((n) => normalizeForSearch(n))
  );
  for (const e of plan.entries) {
    if (e.duplicateResolution !== 'skip_row') {
      const nm = String((e.payload as unknown as NetworkRowPayload).name || e.title);
      if (nm) knownDevNorms.add(normalizeForSearch(nm));
    }
  }

  const knownCabNorms = new Set<string>(
    existingCabinetNames.map((c) => normalizeForSearch(c))
  );

  const remotePortUsage = new Map<string, string[]>();
  for (const e of plan.entries) {
    if (e.duplicateResolution === 'skip_row') continue;
    const p = e.payload as unknown as NetworkRowPayload;
    if (p.connectedToDeviceName && p.ethRemotePort) {
      const k = `${normalizeForSearch(p.connectedToDeviceName)}::${normalizeForSearch(p.ethRemotePort)}`;
      const arr = remotePortUsage.get(k) ?? [];
      arr.push(p.name || e.title);
      remotePortUsage.set(k, arr);
    }
  }

  const nextEntries = plan.entries.map((entry) => {
    const p = entry.payload as unknown as NetworkRowPayload;
    const warnings: string[] = [];

    if (p.cabinetName && !knownCabNorms.has(normalizeForSearch(p.cabinetName))) {
      warnings.push(`Armario nuevo: se creará «${p.cabinetName}» automáticamente.`);
    }
    if ((p.ethLocalPort || p.ethRemotePort) && !p.connectedToDeviceName) {
      warnings.push(
        `Has indicado boca ETH (${p.ethLocalPort || p.ethRemotePort}) pero falta indicar «Conectado a».`
      );
    }
    if (p.connectedToDeviceName) {
      const targetNorm = normalizeForSearch(p.connectedToDeviceName);
      if (targetNorm === normalizeForSearch(p.name)) {
        warnings.push('«Conectado a» apunta al mismo dispositivo.');
      } else if (!knownDevNorms.has(targetNorm)) {
        warnings.push(
          `El dispositivo destino «${p.connectedToDeviceName}» no figura en la plantilla ni en la instalación destino.`
        );
      }
      if (p.ethRemotePort) {
        const k = `${targetNorm}::${normalizeForSearch(p.ethRemotePort)}`;
        const users = remotePortUsage.get(k) ?? [];
        if (users.length > 1) {
          warnings.push(
            `Conflicto de boca destino: «${p.ethRemotePort}» en «${p.connectedToDeviceName}» está repetida en (${users.join(', ')}).`
          );
        }
      }
    }
    if (p.unifyHostName && !knownDevNorms.has(normalizeForSearch(p.unifyHostName))) {
      warnings.push(
        `El equipo físico anfitrión «${p.unifyHostName}» no existe en la plantilla ni en la instalación.`
      );
    }
    if (p.hasNat) {
      if (!p.natDeviceName) {
        warnings.push('NAT marcado como SI pero falta elegir el «Dispositivo NAT» (ej. Firewall).');
      } else if (!knownDevNorms.has(normalizeForSearch(p.natDeviceName))) {
        warnings.push(
          `El Dispositivo NAT «${p.natDeviceName}» no figura en la plantilla ni en la instalación.`
        );
      }
    }

    const ipDesc = [
      p.ipCorp ? `CORP ${p.ipCorp.address}/${p.ipCorp.prefixLength}` : '',
      p.ipLocal ? `LOCAL ${p.ipLocal.address}/${p.ipLocal.prefixLength}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const ethDesc = p.connectedToDeviceName
      ? `${p.ethLocalPort ? `${p.ethLocalPort} ` : ''}↔ ${p.connectedToDeviceName}${p.ethRemotePort ? ` (${p.ethRemotePort})` : ''}`
      : p.ethLocalPort
        ? `Boca ${p.ethLocalPort}`
        : '';

    const natDesc =
      p.hasNat || p.natDeviceName
        ? `NAT vía ${p.natDeviceName || '(sin asignar)'}`
        : '';

    const summaryParts = [
      DEVICE_ROLE_LABELS[p.role] ?? p.role,
      p.cabinetName ? `Armario: ${p.cabinetName}` : '',
      ipDesc,
      ethDesc ? `Enlace: ${ethDesc}` : '',
      natDesc,
      p.unifyHostName ? `Unificado en: ${p.unifyHostName}` : '',
    ].filter(Boolean);

    return {
      ...entry,
      title: p.name || entry.title,
      detail: summaryParts.join(' · '),
      validationWarnings: warnings,
    };
  });

  return {
    ...plan,
    entries: nextEntries,
  };
}

export async function buildNetworkSmartDiffPlan(params: {
  rows: Array<Record<string, string>>;
  targetInstallationId?: string;
  newInstallationName?: string;
  database?: PSPnetDatabase;
}): Promise<SmartDiffPlan> {
  const {
    rows,
    targetInstallationId,
    newInstallationName,
    database = db,
  } = params;

  const existingInst = targetInstallationId
    ? await database.installations.get(targetInstallationId)
    : undefined;

  const existingDevs = existingInst
    ? (
        await database.devices
          .where('installationId')
          .equals(existingInst.id)
          .toArray()
      ).filter((d) => d.role !== 'device_cluster')
    : [];
  const existingGroups = existingInst
    ? await database.groups
        .where('installationId')
        .equals(existingInst.id)
        .toArray()
    : [];
  const existingIps = existingInst
    ? await database.ipAddresses
        .where('installationId')
        .equals(existingInst.id)
        .toArray()
    : [];

  const grpNameById = new Map(existingGroups.map((g) => [g.id, g.name]));
  const devNameById = new Map(existingDevs.map((d) => [d.id, d.name]));
  const ipsByDev = new Map<string, IpAddress[]>();
  for (const ip of existingIps) {
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push(ip);
    ipsByDev.set(ip.deviceId, arr);
  }

  const devByNormName = new Map<string, Device>();
  for (const d of existingDevs) {
    devByNormName.set(normalizeForSearch(d.name), d);
  }

  const seenExistingIds = new Set<string>();
  const explicitlyDeletedIds = new Set<string>();
  const entries: DiffChangeEntry[] = [];
  const deleted: DiffChangeEntry[] = [];

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const devName = getCellByAliases(row, [
      'dispositivo',
      'equipo',
      'nombre',
      'hostname',
    ]);
    if (!devName) return;

    const actionCol = getCellByAliases(row, ['accion', 'operacion']).toUpperCase();
    const matched = devByNormName.get(normalizeForSearch(devName));

    if (actionCol === 'ELIMINAR' || actionCol === 'BORRAR' || actionCol === 'DELETE') {
      if (matched) {
        explicitlyDeletedIds.add(matched.id);
        seenExistingIds.add(matched.id);
        deleted.push({
          key: `del::${matched.id}`,
          rowIndex: rowNumber,
          action: 'delete',
          title: matched.name,
          detail: 'Marcado con acción ELIMINAR en la plantilla.',
          targetEntityId: matched.id,
          validationErrors: [],
          payload: {},
        });
      }
      return;
    }

    const errors: string[] = [];
    const roleRaw = getCellByAliases(row, ['tipo', 'rol']);
    const role = resolveRoleFromLabelOrKey(roleRaw || devName);
    const vendor = getCellByAliases(row, ['proveedor', 'fabricante', 'marca']);
    const model = getCellByAliases(row, ['modelo']);
    const serialNumber = getCellByAliases(row, ['n serie', 'no serie', 'serie']);
    const cabinetName = getCellByAliases(row, ['armario', 'ubicacion', 'grupo']);

    const ipCorpParsed = parseIpWithSeparateMask(
      getCellByAliases(row, ['ip corp', 'ip nat', 'ip corporativa']),
      getCellByAliases(row, ['mask', 'mascara']),
      28,
      'IP CORP',
      errors
    );
    const gwCorpRaw = getCellByAliases(row, ['gateway', 'gw']);
    if (gwCorpRaw && !isValidIpv4(gwCorpRaw)) {
      errors.push(`«Gateway» no es una IPv4 válida (${gwCorpRaw}).`);
    }
    const gwCorp = gwCorpRaw && isValidIpv4(gwCorpRaw) ? gwCorpRaw : undefined;

    const ipLocalParsed = parseIpWithSeparateMask(
      getCellByAliases(row, ['ip local', 'ip planta']),
      getCellByAliases(row, ['mask local', 'mascara local']),
      24,
      'IP Local',
      errors
    );
    const gwLocalRaw = getCellByAliases(row, ['gw local', 'gateway local']);
    if (gwLocalRaw && !isValidIpv4(gwLocalRaw)) {
      errors.push(`«GW Local» no es una IPv4 válida (${gwLocalRaw}).`);
    }
    const gwLocal = gwLocalRaw && isValidIpv4(gwLocalRaw) ? gwLocalRaw : undefined;

    const ethLocalPort = normalizeEthPortLabel(
      getCellByAliases(row, [
        'boca eth',
        'boca eth propia',
        'eth origen',
        'puerto eth',
        'boca propia',
      ])
    );
    const connectedToDeviceName =
      getCellByAliases(row, [
        'conectado a',
        'conectado a dispositivo',
        'dispositivo destino',
        'equipo destino',
      ]) || undefined;
    const ethRemotePort = normalizeEthPortLabel(
      getCellByAliases(row, [
        'boca eth destino',
        'eth destino',
        'puerto destino',
        'boca destino',
      ])
    );
    const unifyHostName =
      getCellByAliases(row, [
        'unificado en equipo',
        'equipo fisico',
        'host fisico',
        'unificar en',
      ]) || undefined;

    const natRaw = getCellByAliases(row, [
      'nat (si/no)',
      'nat si/no',
      'tiene nat',
      'nat',
    ]).toUpperCase();
    const natDeviceName =
      getCellByAliases(row, [
        'dispositivo nat',
        'equipo nat',
        'firewall nat',
        'nat contra',
      ]) || undefined;
    const hasNat =
      natRaw === 'SI' ||
      natRaw === 'SÍ' ||
      natRaw === 'YES' ||
      natRaw === 'TRUE' ||
      natRaw === '1' ||
      Boolean(natDeviceName);

    const notes = sanitizeMultilineText(
      getCellByAliases(row, ['observaciones', 'notas'])
    );

    const rowPayload: NetworkRowPayload = {
      name: devName,
      role,
      vendor,
      model: model || undefined,
      serialNumber: serialNumber || undefined,
      cabinetName: cabinetName || undefined,
      ipCorp: ipCorpParsed,
      gwCorp,
      ipLocal: ipLocalParsed,
      gwLocal,
      ethLocalPort,
      connectedToDeviceName,
      ethRemotePort,
      unifyHostName,
      hasNat,
      natDeviceName,
      notes,
    };

    if (!matched) {
      entries.push({
        key: `netrow::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'add',
        title: devName,
        detail: DEVICE_ROLE_LABELS[role],
        validationErrors: errors,
        payload: rowPayload as unknown as Record<string, unknown>,
      });
      return;
    }

    seenExistingIds.add(matched.id);
    const curCabinet = matched.groupId ? grpNameById.get(matched.groupId) ?? '' : '';
    const curNatDev = matched.natFirewallDeviceId
      ? devNameById.get(matched.natFirewallDeviceId) ?? ''
      : '';
    const curIps = ipsByDev.get(matched.id) ?? [];
    const curCorp = curIps.find(
      (i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
    );
    const curLoc = curIps.find(
      (i) =>
        i.category === 'local' ||
        i.category === 'management' ||
        i.category === 'additional'
    );

    const diffs: string[] = [];
    if (matched.role !== role) {
      diffs.push(`Tipo: ${getSafeRoleLabel(matched.role)} → ${DEVICE_ROLE_LABELS[role]}`);
    }
    if ((matched.vendor ?? '') !== vendor) {
      diffs.push(`Proveedor: ${matched.vendor || '—'} → ${vendor || '—'}`);
    }
    if ((matched.model ?? '') !== (model || '')) {
      diffs.push(`Modelo: ${matched.model || '—'} → ${model || '—'}`);
    }
    if ((matched.serialNumber ?? '') !== (serialNumber || '')) {
      diffs.push(`Serie: ${matched.serialNumber || '—'} → ${serialNumber || '—'}`);
    }
    if (normalizeForSearch(curCabinet) !== normalizeForSearch(cabinetName)) {
      diffs.push(`Armario: ${curCabinet || 'Sin armario'} → ${cabinetName || 'Sin armario'}`);
    }

    const curCorpStr = curCorp
      ? `${curCorp.address}/${curCorp.prefixLength} (${curCorp.gateway ?? ''})`
      : '';
    const nextCorpStr = ipCorpParsed
      ? `${ipCorpParsed.address}/${ipCorpParsed.prefixLength} (${gwCorp ?? ''})`
      : '';
    if (curCorpStr !== nextCorpStr) {
      diffs.push(
        `IP CORP: ${curCorp ? `${curCorp.address}/${curCorp.prefixLength}` : '—'} → ${ipCorpParsed ? `${ipCorpParsed.address}/${ipCorpParsed.prefixLength}` : '—'}`
      );
    }

    const curLocStr = curLoc
      ? `${curLoc.address}/${curLoc.prefixLength} (${curLoc.gateway ?? ''})`
      : '';
    const nextLocStr = ipLocalParsed
      ? `${ipLocalParsed.address}/${ipLocalParsed.prefixLength} (${gwLocal ?? ''})`
      : '';
    if (curLocStr !== nextLocStr) {
      diffs.push(
        `IP Local: ${curLoc ? `${curLoc.address}/${curLoc.prefixLength}` : '—'} → ${ipLocalParsed ? `${ipLocalParsed.address}/${ipLocalParsed.prefixLength}` : '—'}`
      );
    }

    if ((matched.notes ?? '') !== notes) {
      diffs.push('Observaciones actualizadas');
    }
    if (connectedToDeviceName) {
      diffs.push(`Enlace ETH: ${ethLocalPort || ''} ↔ ${connectedToDeviceName}`);
    }
    if (unifyHostName) {
      diffs.push(`Unificado en: ${unifyHostName}`);
    }
    if (normalizeForSearch(curNatDev) !== normalizeForSearch(hasNat ? natDeviceName ?? '' : '')) {
      diffs.push(`NAT: ${curNatDev || 'NO'} → ${hasNat ? natDeviceName || 'SI' : 'NO'}`);
    }

    if (diffs.length > 0) {
      entries.push({
        key: `netrow::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'modify',
        title: matched.name,
        detail: diffs.join(' · '),
        targetEntityId: matched.id,
        validationErrors: errors,
        payload: rowPayload as unknown as Record<string, unknown>,
      });
    }
  });

  for (const d of existingDevs) {
    if (!seenExistingIds.has(d.id) && !explicitlyDeletedIds.has(d.id)) {
      deleted.push({
        key: `netmissing::${d.id}`,
        rowIndex: 0,
        action: 'delete',
        title: d.name,
        detail: 'Presente actualmente en el parque pero eliminado de las filas de la plantilla.',
        targetEntityId: d.id,
        validationErrors: [],
        payload: {},
      });
    }
  }

  const basePlan: SmartDiffPlan = {
    domain: 'network',
    targetInstallationId: existingInst?.id,
    targetInstallationName:
      existingInst?.name ?? (newInstallationName?.trim() || 'Nueva Instalación'),
    targetInstallationExists: Boolean(existingInst),
    entries,
    deleted,
  };

  return refreshNetworkDiffPlanValidations(
    basePlan,
    existingDevs.map((d) => d.name),
    existingGroups.map((g) => g.name)
  );
}

export async function applyNetworkSmartDiffPlan(params: {
  plan: SmartDiffPlan;
  applyDeletions: boolean;
  newInstallationType?: Installation['type'];
  newInstallationParams?: CreateInstallationInput;
  database?: PSPnetDatabase;
}): Promise<{
  installationId: string;
  added: number;
  modified: number;
  deleted: number;
}> {
  const {
    plan,
    applyDeletions,
    newInstallationType = 'wind',
    newInstallationParams,
    database = db,
  } = params;

  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Carga diferencial de Plantilla de Red en «${plan.targetInstallationName}»`
    );
  }

  let installationId = plan.targetInstallationId ?? '';
  if (!installationId) {
    const createPayload: CreateInstallationInput = newInstallationParams
      ? {
          ...newInstallationParams,
          name: newInstallationParams.name || plan.targetInstallationName,
          type: newInstallationParams.type ?? newInstallationType,
        }
      : {
          name: plan.targetInstallationName,
          type: newInstallationType,
          status: 'in_preparation',
        };
    if (database === db) {
      const created = await installationRepository.create(createPayload);
      installationId = created.installation.id;
    } else {
      const tempRepo = new (installationRepository.constructor as new (
        d: PSPnetDatabase
      ) => typeof installationRepository)(database);
      const created = await tempRepo.create(createPayload);
      installationId = created.installation.id;
    }
  }

  let addedCnt = 0;
  let modifiedCnt = 0;
  let deletedCnt = 0;

  await database.transaction(
    'rw',
    getSnapshotTransactionTables(database),
    async () => {
      await markPendingReviewIfValidated(
        database,
        installationId,
        'Actualización por Plantilla de Red Excel'
      );

      const now = nowIso();
      const groups = await database.groups
        .where('installationId')
        .equals(installationId)
        .toArray();
      const groupByNorm = new Map(
        groups.map((g) => [normalizeForSearch(g.name), g])
      );

      const ensureCabinetId = async (
        cabinetName?: string
      ): Promise<string | undefined> => {
        if (!cabinetName) return undefined;
        const n = normalizeForSearch(cabinetName);
        const found = groupByNorm.get(n);
        if (found) return found.id;
        const g: Group = {
          id: generateId(),
          installationId,
          name: cabinetName,
          type: 'cabinet',
          collapsed: false,
          hidden: false,
          sortOrder: groupByNorm.size,
          notes: '',
          createdAt: now,
          updatedAt: now,
        };
        await database.groups.add(g);
        groupByNorm.set(n, g);
        return g.id;
      };

      const upsertDeviceIps = async (
        deviceId: string,
        ipCorp?: { address: string; prefixLength: number } | null,
        gwCorp?: string,
        ipLocal?: { address: string; prefixLength: number } | null,
        gwLocal?: string
      ) => {
        const curIps = await database.ipAddresses
          .where('deviceId')
          .equals(deviceId)
          .toArray();
        const curCorp = curIps.find(
          (i) =>
            i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
        );
        const curLoc = curIps.find(
          (i) =>
            i.category === 'local' ||
            i.category === 'management' ||
            i.category === 'additional'
        );

        let localIpId = curLoc?.id;
        if (ipLocal) {
          const ipInt = parseIpv4ToInt(ipLocal.address);
          if (ipInt !== null) {
            if (curLoc) {
              await database.ipAddresses.put({
                ...curLoc,
                address: ipLocal.address,
                ipInt,
                prefixLength: ipLocal.prefixLength,
                gateway: gwLocal,
                updatedAt: now,
              });
            } else {
              localIpId = generateId();
              await database.ipAddresses.add({
                id: localIpId,
                installationId,
                deviceId,
                category: 'local',
                address: ipLocal.address,
                ipInt,
                prefixLength: ipLocal.prefixLength,
                gateway: gwLocal,
                notes: '',
                createdAt: now,
                updatedAt: now,
              });
            }
          }
        } else if (curLoc) {
          await database.ipAddresses.delete(curLoc.id);
          localIpId = undefined;
        }

        if (ipCorp) {
          const ipInt = parseIpv4ToInt(ipCorp.address);
          if (ipInt !== null) {
            if (curCorp) {
              await database.ipAddresses.put({
                ...curCorp,
                linkedLocalIpId: localIpId,
                address: ipCorp.address,
                ipInt,
                prefixLength: ipCorp.prefixLength,
                gateway: gwCorp,
                updatedAt: now,
              });
            } else {
              await database.ipAddresses.add({
                id: generateId(),
                installationId,
                deviceId,
                linkedLocalIpId: localIpId,
                category: 'nat_corporate',
                vrfScope: 'EXP',
                address: ipCorp.address,
                ipInt,
                prefixLength: ipCorp.prefixLength,
                gateway: gwCorp,
                notes: '',
                createdAt: now,
                updatedAt: now,
              });
            }
          }
        } else if (curCorp) {
          await database.ipAddresses.delete(curCorp.id);
        }
      };

      const existingDevsInInst = await database.devices
        .where('installationId')
        .equals(installationId)
        .toArray();
      const devIdByNormName = new Map<string, string>(
        existingDevsInInst.map((d) => [normalizeForSearch(d.name), d.id])
      );

      interface PendingPostRelation {
        deviceId: string;
        unifyHostName?: string;
        hasNat?: boolean;
        natDeviceName?: string;
        ethLocalPort?: string;
        connectedToDeviceName?: string;
        ethRemotePort?: string;
      }
      const pendingRelations: PendingPostRelation[] = [];

      for (const item of plan.entries) {
        if (item.duplicateResolution === 'skip_row') continue;
        if (item.validationErrors.length > 0) {
          throw new Error(item.validationErrors.join(' '));
        }

        const p = item.payload as unknown as NetworkRowPayload;

        if (item.action === 'add') {
          const groupId = await ensureCabinetId(p.cabinetName);
          const devId = generateId();
          await database.devices.add({
            id: devId,
            installationId,
            groupId,
            name: p.name,
            role: p.role,
            vendor: p.vendor,
            model: p.model,
            serialNumber: p.serialNumber,
            isHidden: false,
            isVirtual: p.role === 'vm',
            customFields: {},
            notes: p.notes,
            createdAt: now,
            updatedAt: now,
          });
          devIdByNormName.set(normalizeForSearch(p.name), devId);
          await upsertDeviceIps(devId, p.ipCorp, p.gwCorp, p.ipLocal, p.gwLocal);
          pendingRelations.push({
            deviceId: devId,
            unifyHostName: p.unifyHostName,
            hasNat: p.hasNat,
            natDeviceName: p.natDeviceName,
            ethLocalPort: p.ethLocalPort,
            connectedToDeviceName: p.connectedToDeviceName,
            ethRemotePort: p.ethRemotePort,
          });
          addedCnt += 1;
        } else if (item.action === 'modify' && item.targetEntityId) {
          const curDev = await database.devices.get(item.targetEntityId);
          if (!curDev) continue;
          const groupId = await ensureCabinetId(p.cabinetName);
          await database.devices.put({
            ...curDev,
            name: p.name || curDev.name,
            groupId,
            role: p.role,
            vendor: p.vendor,
            model: p.model,
            serialNumber: p.serialNumber,
            notes: p.notes,
            updatedAt: now,
          });
          devIdByNormName.set(normalizeForSearch(p.name || curDev.name), curDev.id);
          await upsertDeviceIps(curDev.id, p.ipCorp, p.gwCorp, p.ipLocal, p.gwLocal);
          pendingRelations.push({
            deviceId: curDev.id,
            unifyHostName: p.unifyHostName,
            hasNat: p.hasNat,
            natDeviceName: p.natDeviceName,
            ethLocalPort: p.ethLocalPort,
            connectedToDeviceName: p.connectedToDeviceName,
            ethRemotePort: p.ethRemotePort,
          });
          modifiedCnt += 1;
        }
      }

      const curConns = await database.connections
        .where('installationId')
        .equals(installationId)
        .toArray();
      const seenPairKeys = new Set<string>(
        curConns.map((c) => {
          const [a, b] = [c.sourceDeviceId, c.targetDeviceId].sort();
          return `${a}::${b}::${c.sourcePortLabel ?? ''}::${c.targetPortLabel ?? ''}::${c.isNatLink ? 'nat' : 'phy'}`;
        })
      );

      for (const rel of pendingRelations) {
        if (rel.unifyHostName !== undefined) {
          const cleanHost = rel.unifyHostName.trim();
          const hostId = cleanHost
            ? devIdByNormName.get(normalizeForSearch(cleanHost))
            : undefined;
          if (hostId && hostId !== rel.deviceId) {
            const childDev = await database.devices.get(rel.deviceId);
            const hostDev = await database.devices.get(hostId);
            if (childDev && hostDev) {
              await database.devices.put({
                ...childDev,
                parentDeviceId: hostId,
                groupId: childDev.groupId ?? hostDev.groupId,
                updatedAt: now,
              });
            }
          } else if (!cleanHost) {
            const childDev = await database.devices.get(rel.deviceId);
            if (childDev && childDev.parentDeviceId) {
              await database.devices.put({
                ...childDev,
                parentDeviceId: undefined,
                updatedAt: now,
              });
            }
          }
        }

        if (rel.hasNat !== undefined) {
          const curDev = await database.devices.get(rel.deviceId);
          if (curDev) {
            const natPeerId =
              rel.hasNat && rel.natDeviceName
                ? devIdByNormName.get(normalizeForSearch(rel.natDeviceName))
                : undefined;
            if (natPeerId && natPeerId !== rel.deviceId) {
              await database.devices.put({
                ...curDev,
                natFirewallDeviceId: natPeerId,
                updatedAt: now,
              });
              const [na, nb] = [rel.deviceId, natPeerId].sort();
              const natKey = `${na}::${nb}::::::nat`;
              if (!seenPairKeys.has(natKey)) {
                seenPairKeys.add(natKey);
                await database.connections.add({
                  id: generateId(),
                  installationId,
                  sourceDeviceId: natPeerId,
                  targetDeviceId: rel.deviceId,
                  mediumType: 'ethernet',
                  protocolLabel: 'NAT',
                  isNatLink: true,
                  validationState: 'confirmed',
                  notes: 'Enlace NAT creado desde Plantilla de Red',
                  createdAt: now,
                  updatedAt: now,
                });
              }
            } else if (!rel.hasNat && curDev.natFirewallDeviceId) {
              await database.devices.put({
                ...curDev,
                natFirewallDeviceId: undefined,
                updatedAt: now,
              });
            }
          }
        }

        if (rel.connectedToDeviceName) {
          const targetId = devIdByNormName.get(
            normalizeForSearch(rel.connectedToDeviceName)
          );
          if (targetId && targetId !== rel.deviceId) {
            const [a, b] = [rel.deviceId, targetId].sort();
            const pairKey = `${a}::${b}::${rel.ethLocalPort ?? ''}::${rel.ethRemotePort ?? ''}::phy`;
            if (!seenPairKeys.has(pairKey)) {
              seenPairKeys.add(pairKey);
              let srcIfaceId: string | undefined;
              let dstIfaceId: string | undefined;

              if (rel.ethLocalPort) {
                const ifA: NetworkInterface = {
                  id: generateId(),
                  deviceId: rel.deviceId,
                  installationId,
                  name: rel.ethLocalPort,
                  kind: 'physical',
                  portLabel: rel.ethLocalPort,
                  hidden: false,
                  notes: '',
                  createdAt: now,
                  updatedAt: now,
                };
                await database.interfaces.add(ifA);
                srcIfaceId = ifA.id;
              }
              if (rel.ethRemotePort) {
                const ifB: NetworkInterface = {
                  id: generateId(),
                  deviceId: targetId,
                  installationId,
                  name: rel.ethRemotePort,
                  kind: 'physical',
                  portLabel: rel.ethRemotePort,
                  hidden: false,
                  notes: '',
                  createdAt: now,
                  updatedAt: now,
                };
                await database.interfaces.add(ifB);
                dstIfaceId = ifB.id;
              }

              await database.connections.add({
                id: generateId(),
                installationId,
                sourceDeviceId: rel.deviceId,
                sourceInterfaceId: srcIfaceId,
                sourcePortLabel: rel.ethLocalPort,
                targetDeviceId: targetId,
                targetInterfaceId: dstIfaceId,
                targetPortLabel: rel.ethRemotePort,
                mediumType: 'ethernet',
                validationState: 'confirmed',
                notes: 'Creado desde Plantilla de Red',
                createdAt: now,
                updatedAt: now,
              });
            }
          }
        }
      }

      if (applyDeletions && plan.deleted.length > 0) {
        const idsToRemove = plan.deleted
          .map((d) => d.targetEntityId)
          .filter((id): id is string => Boolean(id));
        if (idsToRemove.length > 0) {
          const removedDevs = (
            await Promise.all(idsToRemove.map((id) => database.devices.get(id)))
          ).filter((d): d is Device => Boolean(d));
          const removedIps = await database.ipAddresses
            .where('deviceId')
            .anyOf(idsToRemove)
            .toArray();
          const removedIfaces = await database.interfaces
            .where('deviceId')
            .anyOf(idsToRemove)
            .toArray();
          const allConns = await database.connections
            .where('installationId')
            .equals(installationId)
            .toArray();
          const removedConns = allConns.filter(
            (c) =>
              idsToRemove.includes(c.sourceDeviceId) ||
              idsToRemove.includes(c.targetDeviceId)
          );

          deletionUndoManager.push({
            label: `${removedDevs.length} equipo(s) eliminados por Plantilla Excel`,
            payload: {
              devices: removedDevs,
              ipAddresses: removedIps,
              interfaces: removedIfaces,
              connections: removedConns,
            },
          });

          await database.devices.bulkDelete(idsToRemove);
          await database.ipAddresses.bulkDelete(removedIps.map((i) => i.id));
          await database.interfaces.bulkDelete(removedIfaces.map((i) => i.id));
          await database.connections.bulkDelete(removedConns.map((c) => c.id));
          deletedCnt = removedDevs.length;
        }
      }
    }
  );

  return {
    installationId,
    added: addedCnt,
    modified: modifiedCnt,
    deleted: deletedCnt,
  };
}

export interface TemplateUpgradeOutcome {
  status: 'upgraded' | 'already_up_to_date';
  templateLabel: string;
  outFileName?: string;
}

/**
 * Revisa cualquiera de las 5 Plantillas Oficiales de PSPnet Manager (Red, Instalaciones Eólica,
 * Instalaciones Solar FV, Instalaciones SET y Aerogeneradores):
 * - Si ya contiene todas las columnas vigentes de esta versión, tiene su pestaña `Leyenda_y_Manual`
 *   completa y no presenta máscaras/IPs sin puntos, devuelve `status: 'already_up_to_date'` sin descargar ni alterar nada.
 * - Si proviene de una versión anterior o le faltan columnas/leyenda o tiene máscaras numéricas sin puntos,
 *   migra el libro respetando todas sus filas y descarga el `_Actualizada.xlsx` con su leyenda íntegra.
 */
export async function upgradeLegacyTemplateWorkbookAndLegend(
  rawBuffer: ArrayBuffer,
  originalFileName: string,
  database: PSPnetDatabase = db
): Promise<TemplateUpgradeOutcome> {
  const parsedIn = XLSX.read(rawBuffer, { type: 'array' });
  const dataSheetName =
    parsedIn.SheetNames.find((sn) => {
      const n = normalizeForSearch(sn);
      return (
        !sn.startsWith('_') &&
        !n.includes('catalogo') &&
        !n.includes('leyenda') &&
        !n.includes('manual')
      );
    }) ?? parsedIn.SheetNames[0];

  if (!dataSheetName) {
    throw new Error('El archivo Excel no contiene ninguna hoja de datos.');
  }

  const wsIn = parsedIn.Sheets[dataSheetName];
  const headerMatrix = XLSX.utils.sheet_to_json<unknown[]>(wsIn, {
    header: 1,
    defval: '',
  });
  const firstHeaderRow = (headerMatrix[0] ?? []).map((c) =>
    sanitizeText(String(c ?? ''))
  );
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wsIn, {
    defval: '',
    raw: false,
  });
  const headersIn =
    firstHeaderRow.filter(Boolean).length > 0
      ? firstHeaderRow.filter(Boolean)
      : rawRows.length > 0
        ? Object.keys(rawRows[0])
        : [];

  let hadDotStrippedMask = false;
  const normalizedRows: Array<Record<string, string>> = rawRows.map((r) => {
    const cleanRec: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) {
      let s = sanitizeText(String(v ?? ''));
      if (s && /\b(ip|mask|mascara|gw|gateway)\b/i.test(k)) {
        const recovered = recoverExcelDotStrippedIpv4(s);
        if (recovered !== s) {
          hadDotStrippedMask = true;
        }
        s = recovered;
      }
      cleanRec[k] = s;
    }
    return cleanRec;
  });

  const detected = detectTemplateKindFromSheet(dataSheetName, headersIn);
  const normHeadersSet = new Set(
    headersIn.map((h) => normalizeExcelHeaderKey(h))
  );

  // Inspeccionar si ya existe la pestaña `Leyenda_y_Manual` con todas sus filas de leyenda y la hoja `_Catalogos`
  const legendSheetName = parsedIn.SheetNames.find((sn) => {
    const n = normalizeForSearch(sn);
    return n.includes('leyenda') || n.includes('manual');
  });
  const hasCatalogSheet = parsedIn.SheetNames.some((sn) =>
    normalizeForSearch(sn).includes('catalogo')
  );
  const legendRowCount = legendSheetName
    ? XLSX.utils
        .sheet_to_json<unknown[]>(parsedIn.Sheets[legendSheetName], {
          header: 1,
          blankrows: false,
        })
        .filter((r) => (r ?? []).some((cell) => String(cell ?? '').trim() !== ''))
        .length
    : 0;

  const checkAllRequiredCols = (reqCols: string[]): boolean =>
    reqCols.every((rc) => normHeadersSet.has(normalizeExcelHeaderKey(rc)));

  let requiredCols: string[] = [];
  let minExpectedLegendNonBlankRows = 10;
  let templateLabel = 'Plantilla de Red';

  if (detected.family === 'network') {
    templateLabel = 'Plantilla de Red';
    requiredCols = [
      'Dispositivo*',
      'Tipo*',
      'Proveedor',
      'Modelo',
      'Nº Serie',
      'Armario',
      'IP CORP',
      'Mask',
      'Gateway',
      'IP Local',
      'Mask Local',
      'GW Local',
      'Boca ETH',
      'Conectado a',
      'Boca ETH Destino',
      'Unificado en Equipo',
      'NAT (SI/NO)',
      'Dispositivo NAT',
      'Observaciones',
    ];
    minExpectedLegendNonBlankRows = 22;
  } else if (detected.family === 'installations') {
    if (detected.kind === 'wind') {
      templateLabel = 'Plantilla de Instalaciones Eólicas';
      requiredCols = [
        'Nombre*',
        'Siglas',
        'Nominal Mw',
        'Liberada Mw',
        'Ubicación',
        'SET Asociada',
        'Nº Aeros*',
        'Tecnólogo*',
        'Avifauna M',
        'Avifauna A',
        'Quirópteros',
        'Observaciones',
      ];
      minExpectedLegendNonBlankRows = 16;
    } else if (detected.kind === 'pv') {
      templateLabel = 'Plantilla de Instalaciones Solar FV';
      requiredCols = [
        'Nombre*',
        'Siglas',
        'Nominal Mw',
        'Liberada Mw',
        'Ubicación',
        'SET Asociada',
        'Nº CTs',
        'Nº Trackers',
        'Observaciones',
      ];
      minExpectedLegendNonBlankRows = 12;
    } else {
      templateLabel = 'Plantilla de Subestaciones (SET)';
      requiredCols = [
        'Nombre*',
        'Siglas',
        'Nominal Mw',
        'Ubicación',
        'Cabecera',
        'Observaciones',
      ];
      minExpectedLegendNonBlankRows = 9;
    }
  } else {
    templateLabel = 'Plantilla de Aerogeneradores';
    requiredCols = [
      'Nº Máquina*',
      'Tecnólogo',
      'Modelo',
      'Tipo de PLC',
      'Versión SW',
      'Versión Alarmas',
      'Avifauna',
      'Tecnólogo Avifauna',
      'Quirópteros',
      'Tecnólogo Quirópteros',
      'Observaciones',
    ];
    minExpectedLegendNonBlankRows = 14;
  }

  const hasAllCurrentCols = checkAllRequiredCols(requiredCols);
  const hasCompleteLegend =
    Boolean(legendSheetName) && legendRowCount >= minExpectedLegendNonBlankRows;

  // Si ya está 100% actualizada, no aplicar ningún cambio ni descargar archivo duplicado
  if (
    hasAllCurrentCols &&
    hasCompleteLegend &&
    hasCatalogSheet &&
    !hadDotStrippedMask
  ) {
    return {
      status: 'already_up_to_date',
      templateLabel,
    };
  }

  const wbOut = new ExcelJS.Workbook();
  wbOut.creator = 'PSPnet Manager';
  const baseSlug = originalFileName.replace(/\.(xlsx|xls|csv)$/i, '');

  if (detected.family === 'network') {
    const ws = wbOut.addWorksheet('Plantilla_Red');
    const headers = [
      'Dispositivo*',
      'Tipo*',
      'Proveedor',
      'Modelo',
      'Nº Serie',
      'Armario',
      'IP CORP',
      'Mask',
      'Gateway',
      'IP Local',
      'Mask Local',
      'GW Local',
      'Boca ETH',
      'Conectado a',
      'Boca ETH Destino',
      'Unificado en Equipo',
      'NAT (SI/NO)',
      'Dispositivo NAT',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], key: 'deviceName', width: 24 },
      { header: headers[1], key: 'roleLabel', width: 34 },
      { header: headers[2], key: 'vendor', width: 16 },
      { header: headers[3], key: 'model', width: 16 },
      { header: headers[4], key: 'serialNumber', width: 16 },
      { header: headers[5], key: 'cabinet', width: 22 },
      { header: headers[6], key: 'ipCorp', width: 16, style: { numFmt: '@' } },
      { header: headers[7], key: 'maskCorp', width: 17, style: { numFmt: '@' } },
      { header: headers[8], key: 'gwCorp', width: 16, style: { numFmt: '@' } },
      { header: headers[9], key: 'ipLocal', width: 16, style: { numFmt: '@' } },
      { header: headers[10], key: 'maskLocal', width: 17, style: { numFmt: '@' } },
      { header: headers[11], key: 'gwLocal', width: 16, style: { numFmt: '@' } },
      { header: headers[12], key: 'ethLocal', width: 13 },
      { header: headers[13], key: 'connectedTo', width: 22 },
      { header: headers[14], key: 'ethRemote', width: 16 },
      { header: headers[15], key: 'unifyHost', width: 22 },
      { header: headers[16], key: 'hasNat', width: 14 },
      { header: headers[17], key: 'natDevice', width: 22 },
      { header: headers[18], key: 'notes', width: 28 },
    ];
    styleHeaderRow(ws, headers.length);

    const wsCat = wbOut.addWorksheet('_Catalogos');
    wsCat.state = 'veryHidden';
    const roleOptions = SELECTABLE_DEVICE_ROLES.map(
      (r) => DEVICE_ROLE_LABELS[r]
    ).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    roleOptions.forEach((lbl, idx) => {
      wsCat.getCell(idx + 1, 1).value = lbl;
    });
    for (let portNum = 1; portNum <= 48; portNum += 1) {
      wsCat.getCell(portNum, 2).value = portNum;
    }
    wsCat.getCell(1, 3).value = 'NO';
    wsCat.getCell(2, 3).value = 'SI';

    for (const row of normalizedRows) {
      const natDev = getCellByAliases(row, ['dispositivo nat', 'equipo nat', 'firewall nat']);
      const natFlag = getCellByAliases(row, ['nat (si/no)', 'nat si/no', 'tiene nat', 'nat']).toUpperCase();
      ws.addRow({
        deviceName: getCellByAliases(row, ['dispositivo', 'equipo', 'nombre']),
        roleLabel:
          getCellByAliases(row, ['tipo', 'rol']) || DEVICE_ROLE_LABELS.other,
        vendor: getCellByAliases(row, ['proveedor', 'fabricante']),
        model: getCellByAliases(row, ['modelo']),
        serialNumber: getCellByAliases(row, ['n serie', 'no serie', 'serie']),
        cabinet: getCellByAliases(row, ['armario', 'ubicacion']),
        ipCorp: getCellByAliases(row, ['ip corp', 'ip nat']),
        maskCorp: recoverExcelDotStrippedIpv4(
          getCellByAliases(row, ['mask', 'mascara'])
        ),
        gwCorp: getCellByAliases(row, ['gateway', 'gw']),
        ipLocal: getCellByAliases(row, ['ip local', 'ip planta']),
        maskLocal: recoverExcelDotStrippedIpv4(
          getCellByAliases(row, ['mask local', 'mascara local'])
        ),
        gwLocal: getCellByAliases(row, ['gw local', 'gateway local']),
        ethLocal: portLabelToTemplateCellValue(
          getCellByAliases(row, ['boca eth', 'boca eth propia', 'eth origen'])
        ),
        connectedTo: getCellByAliases(row, [
          'conectado a',
          'conectado a dispositivo',
        ]),
        ethRemote: portLabelToTemplateCellValue(
          getCellByAliases(row, ['boca eth destino', 'eth destino'])
        ),
        unifyHost: getCellByAliases(row, [
          'unificado en equipo',
          'equipo fisico',
        ]),
        hasNat: natFlag === 'SI' || natFlag === 'SÍ' || natDev ? 'SI' : natFlag === 'NO' ? 'NO' : '',
        natDevice: natDev,
        notes: getCellByAliases(row, ['observaciones', 'notas']),
      });
    }

    const maxR = Math.max(300, ws.rowCount + 50);
    for (let r = 2; r <= maxR; r += 1) {
      ws.getCell(r, 2).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: [`'_Catalogos'!$A$1:$A$${roleOptions.length}`],
      };
      for (const cIdx of [7, 8, 9, 10, 11, 12]) {
        ws.getCell(r, cIdx).numFmt = '@';
      }
      for (const pCol of [13, 15]) {
        ws.getCell(r, pCol).dataValidation = {
          type: 'list',
          allowBlank: true,
          formulae: [`'_Catalogos'!$B$1:$B$48`],
          showErrorMessage: false,
        };
      }
      ws.getCell(r, 17).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'_Catalogos'!$C$1:$C$2`],
        showErrorMessage: false,
      };
    }

    buildStyledLegendAndManualSheet(wbOut, FULL_NETWORK_LEGEND_SPEC);
  } else if (detected.family === 'installations') {
    const kind = detected.kind;
    const existingSubstations = (
      await database.installations.where('type').equals('substation').toArray()
    ).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

    if (kind === 'wind') {
      const ws = wbOut.addWorksheet('Instalaciones_Eolica');
      const headers = [
        'Nombre*',
        'Siglas',
        'Nominal Mw',
        'Liberada Mw',
        'Ubicación',
        'SET Asociada',
        'Nº Aeros*',
        'Tecnólogo*',
        'Avifauna M',
        'Avifauna A',
        'Quirópteros',
        'Observaciones',
      ];
      ws.columns = headers.map((h, idx) => ({
        header: h,
        key: `c${idx}`,
        width: idx === 0 || idx === 5 || idx === 7 ? 25 : 16,
      }));
      styleHeaderRow(ws, headers.length);

      const wsCat = wbOut.addWorksheet('_Catalogos');
      wsCat.state = 'veryHidden';
      const sortedTechs = [...WIND_TECHNOLOGISTS].sort((a, b) =>
        a.localeCompare(b, 'es')
      );
      sortedTechs.forEach((t, idx) => {
        wsCat.getCell(idx + 1, 1).value = t;
      });
      existingSubstations.forEach((s, idx) => {
        wsCat.getCell(idx + 1, 2).value = s.name;
      });

      for (const row of normalizedRows) {
        ws.addRow({
          c0: getCellByAliases(row, ['nombre', 'parque']),
          c1: getCellByAliases(row, ['siglas', 'codigo']),
          c2: getCellByAliases(row, ['nominal mw']),
          c3: getCellByAliases(row, ['liberada mw']),
          c4: getCellByAliases(row, ['ubicacion']),
          c5: getCellByAliases(row, ['set asociada', 'set evacuacion']),
          c6: getCellByAliases(row, ['n aeros', 'no aeros', 'aeros']),
          c7: getCellByAliases(row, ['tecnologo', 'tecnologos']),
          c8: getCellByAliases(row, ['avifauna m']),
          c9: getCellByAliases(row, ['avifauna a']),
          c10: getCellByAliases(row, ['quiropteros']),
          c11: getCellByAliases(row, ['observaciones', 'notas']),
        });
      }

      const maxR = Math.max(300, ws.rowCount + 50);
      for (let r = 2; r <= maxR; r += 1) {
        if (existingSubstations.length > 0) {
          ws.getCell(r, 6).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`'_Catalogos'!$B$1:$B$${existingSubstations.length}`],
            showErrorMessage: false,
          };
        }
        ws.getCell(r, 8).dataValidation = {
          type: 'list',
          allowBlank: false,
          formulae: [`'_Catalogos'!$A$1:$A$${sortedTechs.length}`],
          showErrorMessage: false,
        };
      }

      buildStyledLegendAndManualSheet(wbOut, {
        title: 'Manual de Uso y Leyenda — Plantilla de Instalaciones Eólicas',
        subtitleNotice:
          'Esta pestaña es informativa y se ignora al importar. La tipología «Planta eólica» y todos sus aerogeneradores (AE01..AEN) se crean automáticamente.',
        fields: [
          { field: 'Nombre*', requirement: 'SÍ (Único)', description: 'Nombre oficial y único del parque eólico. No se permiten dos instalaciones con el mismo nombre.', example: 'PE Saso Plano' },
          { field: 'Siglas', requirement: 'Opcional', description: 'Código corto o acrónimo técnico de identificación de la planta.', example: 'ESP' },
          { field: 'Nominal Mw', requirement: 'Opcional (Numérico)', description: 'Potencia nominal instalada en megavatios (admite enteros o decimales).', example: '50' },
          { field: 'Liberada Mw', requirement: 'Opcional (Numérico)', description: 'Potencia liberada / evacuable autorizada en megavatios (sólo números).', example: '48.5' },
          { field: 'Ubicación', requirement: 'Opcional', description: 'Término municipal, provincia o zona geográfica del parque.', example: 'Almudévar (Huesca)' },
          { field: 'SET Asociada', requirement: 'Opcional (Desplegable / Texto)', description: 'Subestación eléctrica (SET) de evacuación asociada al parque eólico. Si coincide con una SET ya creada en la app se vinculará automáticamente su referencia.', example: 'SET Saso Plano' },
          { field: 'Nº Aeros*', requirement: 'SÍ (Entero >= 1)', description: 'Número total de aerogeneradores del parque. Al importar, PSPnet Manager genera automáticamente todas las máquinas (AE01..AEN) en la ficha y en la pestaña Aerogeneradores.', example: '16' },
          { field: 'Tecnólogo*', requirement: 'SÍ (Desplegable / Múltiple)', description: 'Fabricante(s) de los aerogeneradores. Puedes elegir uno del desplegable o escribir varios separados por comas; si indicas varios, el asistente te dejará elegir qué aeros son de cada uno al importar.', example: 'Gamesa   ó   Gamesa, Vestas' },
          { field: 'Avifauna M', requirement: 'Opcional', description: 'Aeros equipados con sistema de Avifauna Manual: escribe sus números separados por comas, ALL si aplica a todos los aeros del parque, o déjalo vacío si no aplica.', example: '1, 2, 3, 4   ó   ALL' },
          { field: 'Avifauna A', requirement: 'Opcional', description: 'Aeros equipados con sistema de Avifauna Automática: números separados por comas, ALL para todos, o vacío.', example: '5, 6, 11, 16   ó   ALL' },
          { field: 'Quirópteros', requirement: 'Opcional', description: 'Aeros equipados con detección de Quirópteros: números separados por comas, ALL para todos, o vacío.', example: 'ALL   ó   1, 4, 8' },
          { field: 'Observaciones', requirement: 'Opcional', description: 'Comentarios técnicos o notas documentales del parque eólico.', example: 'Parque con parada automática DTBird' },
        ],
        workflowSteps: [
          { stepTitle: 'Control previo Anti-Duplicados y SET Asociada', detail: 'El análisis vincula automáticamente la «SET Asociada» si existe en la app (o guarda su nombre) y bloquea duplicados en ámbar permitiéndote corregir el nombre, actualizar u omitir.' },
          { stepTitle: 'Reparto Multi-Tecnólogo asistido', detail: 'Cuando una fila incluya 2 o más tecnólogos en «Tecnólogo*», aparecerá automáticamente en la ventana de análisis el botón «Asignar aeros…» con casillas de verificación.' },
          { stepTitle: 'Generación integral de máquinas', detail: 'Al confirmar la importación, cada parque nuevo se crea en estado «En preparación» con todos sus aerogeneradores individuales, tecnólogos y modos de Avifauna/Quirópteros sincronizados.' },
        ],
      });
    } else if (kind === 'pv') {
      const ws = wbOut.addWorksheet('Instalaciones_Solar_FV');
      const headers = [
        'Nombre*',
        'Siglas',
        'Nominal Mw',
        'Liberada Mw',
        'Ubicación',
        'SET Asociada',
        'Nº CTs',
        'Nº Trackers',
        'Observaciones',
      ];
      ws.columns = headers.map((h, idx) => ({
        header: h,
        key: `c${idx}`,
        width: idx === 0 || idx === 5 ? 26 : 16,
      }));
      styleHeaderRow(ws, headers.length);

      const wsCat = wbOut.addWorksheet('_Catalogos');
      wsCat.state = 'veryHidden';
      existingSubstations.forEach((s, idx) => {
        wsCat.getCell(idx + 1, 1).value = s.name;
      });

      for (const row of normalizedRows) {
        ws.addRow({
          c0: getCellByAliases(row, ['nombre', 'planta']),
          c1: getCellByAliases(row, ['siglas', 'codigo']),
          c2: getCellByAliases(row, ['nominal mw']),
          c3: getCellByAliases(row, ['liberada mw']),
          c4: getCellByAliases(row, ['ubicacion']),
          c5: getCellByAliases(row, ['set asociada', 'set evacuacion']),
          c6: getCellByAliases(row, ['n cts', 'cts']),
          c7: getCellByAliases(row, ['n trackers', 'trackers']),
          c8: getCellByAliases(row, ['observaciones', 'notas']),
        });
      }

      const maxR = Math.max(300, ws.rowCount + 50);
      if (existingSubstations.length > 0) {
        for (let r = 2; r <= maxR; r += 1) {
          ws.getCell(r, 6).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`'_Catalogos'!$A$1:$A$${existingSubstations.length}`],
            showErrorMessage: false,
          };
        }
      }

      buildStyledLegendAndManualSheet(wbOut, {
        title: 'Manual de Uso y Leyenda — Plantilla de Instalaciones Fotovoltaicas (Solar FV)',
        subtitleNotice:
          'Esta pestaña es informativa y se ignora automáticamente al cargar. La tipología «Planta fotovoltaica» se asigna de oficio.',
        fields: [
          { field: 'Nombre*', requirement: 'SÍ (Único)', description: 'Nombre oficial y único de la planta solar fotovoltaica.', example: 'PFV Aljarafe Solar' },
          { field: 'Siglas', requirement: 'Opcional', description: 'Código abreviado o siglas identificativas de la planta.', example: 'ALJ' },
          { field: 'Nominal Mw', requirement: 'Opcional (Numérico)', description: 'Potencia nominal instalada en MW (únicamente valores numéricos >= 0).', example: '49.9' },
          { field: 'Liberada Mw', requirement: 'Opcional (Numérico)', description: 'Potencia liberada en MW (únicamente valores numéricos >= 0).', example: '45.0' },
          { field: 'Ubicación', requirement: 'Opcional', description: 'Municipio, provincia o emplazamiento de la planta solar.', example: 'Sanlúcar la Mayor (Sevilla)' },
          { field: 'SET Asociada', requirement: 'Opcional (Desplegable / Texto)', description: 'Subestación eléctrica (SET) de evacuación asociada a la planta solar. Si coincide con una SET ya creada en la app se vinculará automáticamente su referencia.', example: 'SET Aljarafe 220 kV' },
          { field: 'Nº CTs', requirement: 'Opcional (Entero)', description: 'Cantidad total de Centros de Transformación (CTs / Power Stations) del campo solar.', example: '8' },
          { field: 'Nº Trackers', requirement: 'Opcional (Entero)', description: 'Cantidad total de Trackers / seguidores solares gestionados en planta.', example: '420' },
          { field: 'Observaciones', requirement: 'Opcional', description: 'Notas técnicas adicionales de la instalación fotovoltaica.', example: 'Seguimiento monoeje con PPC central' },
        ],
        workflowSteps: [
          { stepTitle: 'Plantilla vacía o rellena con SET Asociada', detail: 'Puedes rellenar plantas nuevas desde una plantilla vacía o descargar las plantas actuales desde la app para actualizar potencias, SET asociada, CTs o Trackers en bloque.' },
          { stepTitle: 'Validación y Anti-Duplicados', detail: 'El análisis previo verifica que los MW, CTs y Trackers sean numéricos válidos y bloquea nombres duplicados permitiendo corregirlos antes de importar.' },
        ],
      });
    } else {
      // RAMA EXCLUSIVA PARA SUBESTACIONES (SET) — Respetando sus 6 columnas exactas (Cabecera* SI/NO y sin Liberada Mw)
      const ws = wbOut.addWorksheet('Instalaciones_SET');
      const headers = [
        'Nombre*',
        'Siglas',
        'Nominal Mw',
        'Ubicación',
        'Cabecera*',
        'Observaciones',
      ];
      ws.columns = [
        { header: headers[0], key: 'name', width: 28 },
        { header: headers[1], key: 'code', width: 12 },
        { header: headers[2], key: 'nomMw', width: 14 },
        { header: headers[3], key: 'loc', width: 22 },
        { header: headers[4], key: 'headerSet', width: 14 },
        { header: headers[5], key: 'notes', width: 30 },
      ];
      styleHeaderRow(ws, headers.length);

      const wsCat = wbOut.addWorksheet('_Catalogos');
      wsCat.state = 'veryHidden';
      wsCat.getCell(1, 1).value = 'SI';
      wsCat.getCell(2, 1).value = 'NO';

      for (const row of normalizedRows) {
        const cabRaw = getCellByAliases(row, ['cabecera']).toUpperCase();
        ws.addRow({
          name: getCellByAliases(row, ['nombre', 'subestacion', 'set']),
          code: getCellByAliases(row, ['siglas', 'codigo']),
          nomMw: getCellByAliases(row, ['nominal mw', 'potencia nominal']),
          loc: getCellByAliases(row, ['ubicacion', 'localizacion']),
          headerSet:
            cabRaw === 'NO' || cabRaw === 'FALSE'
              ? 'NO'
              : cabRaw === 'SI' || cabRaw === 'SÍ' || cabRaw === 'TRUE'
                ? 'SI'
                : 'NO',
          notes: getCellByAliases(row, ['observaciones', 'notas']),
        });
      }

      const maxR = Math.max(300, ws.rowCount + 50);
      for (let r = 2; r <= maxR; r += 1) {
        ws.getCell(r, 3).dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          allowBlank: true,
          formulae: [0],
          showErrorMessage: true,
        };
        ws.getCell(r, 5).dataValidation = {
          type: 'list',
          allowBlank: false,
          formulae: ["'_Catalogos'!$A$1:$A$2"],
          showErrorMessage: true,
        };
      }

      buildStyledLegendAndManualSheet(wbOut, {
        title: 'Manual de Uso y Leyenda — Plantilla de Subestaciones Eléctricas (SET)',
        subtitleNotice:
          'Esta pestaña es informativa y se ignora al cargar. La tipología «Subestación eléctrica» se asigna automáticamente (sin campo Potencia Liberada).',
        fields: [
          { field: 'Nombre*', requirement: 'SÍ (Único)', description: 'Nombre oficial y único de la subestación eléctrica.', example: 'SET Promotores 220kV' },
          { field: 'Siglas', requirement: 'Opcional', description: 'Código o siglas cortas de la subestación.', example: 'SET-PRO' },
          { field: 'Nominal Mw', requirement: 'Opcional (Numérico)', description: 'Potencia nominal de transformación en MW (sólo números).', example: '150' },
          { field: 'Ubicación', requirement: 'Opcional', description: 'Municipio, provincia o nudo eléctrico de conexión.', example: 'Medinaceli (Soria)' },
          { field: 'Cabecera*', requirement: 'SÍ (Desplegable SI/NO)', description: 'Indica mediante el desplegable obligatorio si es una Subestación (SET) de Cabecera (SI) o una subestación de planta/evacuación (NO).', example: 'SI   ó   NO' },
          { field: 'Observaciones', requirement: 'Opcional', description: 'Notas adicionales sobre posiciones, tensión o evacuación.', example: 'Posición REE 220kV compartida' },
        ],
        workflowSteps: [
          { stepTitle: 'Selección SI / NO en Cabecera*', detail: 'Usa el desplegable de la columna E («Cabecera*») en la pestaña «Instalaciones_SET» para garantizar valores válidos SI o NO.' },
          { stepTitle: 'Asociación de parques evacuados', detail: 'Una vez creadas las SETs (cuando «Cabecera*» es NO), puedes vincular los parques que evacúan en ellas tanto desde la ficha de la SET como desde cada parque.' },
        ],
      });
    }
  } else {
    // RAMA COMPLETA PARA PLANTILLA DE AEROGENERADORES (por si proviene de un Excel sin _Catalogos o con leyenda incompleta)
    const ws = wbOut.addWorksheet('Aerogeneradores');
    const headers = [
      'Nº Máquina*',
      'Tecnólogo',
      'Modelo',
      'Tipo de PLC',
      'Versión SW',
      'Versión Alarmas',
      'Avifauna',
      'Tecnólogo Avifauna',
      'Quirópteros',
      'Tecnólogo Quirópteros',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], key: 'num', width: 15 },
      { header: headers[1], key: 'tech', width: 18 },
      { header: headers[2], key: 'model', width: 16 },
      { header: headers[3], key: 'plc', width: 18 },
      { header: headers[4], key: 'sw', width: 15 },
      { header: headers[5], key: 'alarms', width: 17 },
      { header: headers[6], key: 'aviMode', width: 15 },
      { header: headers[7], key: 'aviTech', width: 20 },
      { header: headers[8], key: 'chiro', width: 14 },
      { header: headers[9], key: 'chiroTech', width: 22 },
      { header: headers[10], key: 'notes', width: 28 },
    ];
    styleHeaderRow(ws, headers.length);

    const wsCat = wbOut.addWorksheet('_Catalogos');
    wsCat.state = 'veryHidden';
    const sortedTechs = [...WIND_TECHNOLOGISTS].sort((a, b) =>
      a.localeCompare(b, 'es')
    );
    sortedTechs.forEach((t, i) => {
      wsCat.getCell(i + 1, 1).value = t;
    });
    ['Ninguna', 'Automática', 'Manual'].forEach((m, i) => {
      wsCat.getCell(i + 1, 2).value = m;
    });
    ['NO', 'SI'].forEach((c, i) => {
      wsCat.getCell(i + 1, 3).value = c;
    });
    const sortedFaunaTechs = [...DEFAULT_AVIFAUNA_TECHNOLOGISTS].sort((a, b) =>
      a.localeCompare(b, 'es')
    );
    sortedFaunaTechs.forEach((ft, i) => {
      wsCat.getCell(i + 1, 4).value = ft;
    });

    for (const row of normalizedRows) {
      ws.addRow({
        num: getCellByAliases(row, ['n maquina', 'no maquina', 'maquina', 'aero']),
        tech: getCellByAliases(row, ['tecnologo']),
        model: getCellByAliases(row, ['modelo']),
        plc: getCellByAliases(row, ['tipo de plc', 'plc']),
        sw: getCellByAliases(row, ['version sw', 'sw']),
        alarms: getCellByAliases(row, ['version alarmas', 'alarmas']),
        aviMode: getCellByAliases(row, ['avifauna']) || 'Ninguna',
        aviTech: getCellByAliases(row, ['tecnologo avifauna']),
        chiro: getCellByAliases(row, ['quiropteros']) || 'NO',
        chiroTech: getCellByAliases(row, ['tecnologo quiropteros']),
        notes: getCellByAliases(row, ['observaciones', 'notas']),
      });
    }

    const maxR = Math.max(400, ws.rowCount + 80);
    for (let r = 2; r <= maxR; r += 1) {
      ws.getCell(r, 2).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'_Catalogos'!$A$1:$A$${sortedTechs.length}`],
        showErrorMessage: false,
      };
      ws.getCell(r, 7).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ["'_Catalogos'!$B$1:$B$3"],
        showErrorMessage: true,
      };
      ws.getCell(r, 8).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'_Catalogos'!$D$1:$D$${sortedFaunaTechs.length}`],
        showErrorMessage: false,
      };
      ws.getCell(r, 9).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ["'_Catalogos'!$C$1:$C$2"],
        showErrorMessage: true,
      };
      ws.getCell(r, 10).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'_Catalogos'!$D$1:$D$${sortedFaunaTechs.length}`],
        showErrorMessage: false,
      };
    }

    buildStyledLegendAndManualSheet(wbOut, {
      title: 'Manual de Uso y Leyenda — Plantilla de Aerogeneradores',
      subtitleNotice:
        'Esta pestaña es informativa y se ignora automáticamente al cargar. Los cambios se sincronizan con la ficha general del parque eólico.',
      fields: [
        { field: 'Nº Máquina*', requirement: 'SÍ (Numérico entero >= 1)', description: 'Escribe únicamente el número entero del aerogenerador (1 → AE01, 2 → AE02, 10 → AE10).', example: '1, 2, 10' },
        { field: 'Tecnólogo', requirement: 'Recomendado', description: 'Fabricante principal del aerogenerador (seleccionable en desplegable o texto libre).', example: 'Gamesa / Vestas / Nordex' },
        { field: 'Modelo', requirement: 'Opcional', description: 'Modelo comercial y rotor/potencia unitaria de la máquina.', example: 'G87-2.0MW / V110' },
        { field: 'Tipo de PLC', requirement: 'Opcional', description: 'Familia o modelo del autómata de control del aerogenerador.', example: 'Bachmann M1 / Siemens S7' },
        { field: 'Versión SW', requirement: 'Opcional', description: 'Versión activa del firmware o software de control en máquina.', example: 'v4.12.0' },
        { field: 'Versión Alarmas', requirement: 'Opcional', description: 'Versión del listado o mapa de alarmas cargado.', example: 'ALM_2026_R1' },
        { field: 'Avifauna', requirement: 'Opcional (Desplegable)', description: 'Modo de protección de avifauna en este aerogenerador: Ninguna, Automática o Manual.', example: 'Automática / Manual / Ninguna' },
        { field: 'Tecnólogo Avifauna', requirement: 'Opcional', description: 'Proveedor independiente del sistema de Avifauna Automática.', example: 'DTBird / Artificial Vision' },
        { field: 'Quirópteros', requirement: 'Opcional (SI / NO)', description: 'Indica con SI o NO si el aerogenerador cuenta con sistema de Quirópteros.', example: 'SI   ó   NO' },
        { field: 'Tecnólogo Quirópteros', requirement: 'Opcional', description: 'Proveedor independiente del sistema de detección de Quirópteros.', example: 'Biodiv / Bioseco' },
        { field: 'Observaciones', requirement: 'Opcional', description: 'Notas particulares de operación, mantenimiento o condicionantes ambientales.', example: 'Revisión anual cámara sector norte' },
      ],
      workflowSteps: [
        { stepTitle: 'Actualización masiva de SW / PLC', detail: 'Descarga la plantilla rellena de un parque eólico existente, actualiza versiones de SW, PLC o tecnólogos ambientales en Excel y vuelve a subirla.' },
        { stepTitle: 'Numeración automática AE + número y Anti-duplicados', detail: 'Introduce sólo números en «Nº Máquina*» (ej. 1, 2, 10); el análisis previo te mostrará el nombre final (AE01, AE02, AE10) e impedirá duplicados.' },
      ],
    });
  }

  const outName = `${baseSlug}_Actualizada.xlsx`;
  const buffer = await wbOut.xlsx.writeBuffer();
  triggerBlobDownload(buffer as ArrayBuffer, outName);
  return {
    status: 'upgraded',
    templateLabel,
    outFileName: outName,
  };
}
