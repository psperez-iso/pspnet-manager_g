import ExcelJS from 'exceljs';
import {
  computeNetworkFromIpAndPrefix,
  isValidIpv4,
  parseIpv4ToInt,
  parsePrefixOrMask,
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
  /** Errores de validación de campos obligatorios o formatos numéricos/IP */
  validationErrors: string[];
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
  const headerRow = ws.getRow(1);
  headerRow.height = 24;
  for (let c = 1; c <= colCount; c += 1) {
    const cell = headerRow.getCell(c);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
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
    'Observaciones',
  ];

  ws.columns = [
    { header: headers[0], key: 'deviceName', width: 24 },
    { header: headers[1], key: 'roleLabel', width: 34 },
    { header: headers[2], key: 'vendor', width: 16 },
    { header: headers[3], key: 'model', width: 16 },
    { header: headers[4], key: 'serialNumber', width: 16 },
    { header: headers[5], key: 'cabinet', width: 22 },
    { header: headers[6], key: 'ipCorp', width: 16 },
    { header: headers[7], key: 'maskCorp', width: 16 },
    { header: headers[8], key: 'gwCorp', width: 16 },
    { header: headers[9], key: 'ipLocal', width: 16 },
    { header: headers[10], key: 'maskLocal', width: 16 },
    { header: headers[11], key: 'gwLocal', width: 16 },
    { header: headers[12], key: 'notes', width: 28 },
  ];
  styleHeaderRow(ws, headers.length);

  const wsCat = wb.addWorksheet('_Catalogos');
  wsCat.state = 'veryHidden';
  const roleOptions = SELECTABLE_DEVICE_ROLES.map((r) => DEVICE_ROLE_LABELS[r]);
  roleOptions.forEach((lbl, idx) => {
    wsCat.getCell(idx + 1, 1).value = lbl;
  });

  let instSlug = 'Vacia';

  if (installationId) {
    const [inst, devices, groups, ips] = await Promise.all([
      database.installations.get(installationId),
      database.devices.where('installationId').equals(installationId).toArray(),
      database.groups.where('installationId').equals(installationId).toArray(),
      database.ipAddresses.where('installationId').equals(installationId).toArray(),
    ]);

    if (inst) {
      instSlug = inst.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    }
    const grpMap = new Map(groups.map((g) => [g.id, g.name]));
    const ipsByDev = new Map<string, IpAddress[]>();
    for (const ip of ips) {
      const list = ipsByDev.get(ip.deviceId) ?? [];
      list.push(ip);
      ipsByDev.set(ip.deviceId, list);
    }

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
  }

  const wsManual = wb.addWorksheet('Leyenda_y_Manual');
  [
    ['MANUAL DE USO Y LEYENDA — PLANTILLA DE RED (PSPnet Manager)'],
    ['Nota: Esta segunda pestaña («Leyenda_y_Manual») es informativa y la aplicación la ignora al cargar.'],
    [],
    ['CAMPO', 'OBLIGATORIO', 'DESCRIPCIÓN TÉCNICA'],
    ['Dispositivo*', 'SÍ', 'Nombre único identificativo del dispositivo en la instalación (ej. Firewall, Switch, Router, UCS).'],
    ['Tipo*', 'SÍ (Desplegable)', 'Rol técnico del equipo seleccionable en el desplegable.'],
    ['Proveedor', 'Opcional', 'Fabricante o marca del hardware.'],
    ['Modelo', 'Opcional', 'Modelo comercial del equipo.'],
    ['Nº Serie', 'Opcional', 'Número de serie físico.'],
    ['Armario', 'Opcional', 'Armario, ubicación o grupo donde está alojado. Si no existe, se crea automáticamente.'],
    ['IP CORP / Mask / Gateway', 'Opcional', 'Dirección IPv4 corporativa/NAT, su máscara (ej. 255.255.255.240) y puerta de enlace.'],
    ['IP Local / Mask Local / GW Local', 'Opcional', 'Dirección IPv4 local de planta, máscara local y gateway local.'],
    ['Observaciones', 'Opcional', 'Notas técnicas adicionales.'],
  ].forEach((row) => wsManual.addRow(row));
  wsManual.getColumn(1).width = 28;
  wsManual.getColumn(2).width = 18;
  wsManual.getColumn(3).width = 90;

  const stamp = getSpainFileTimestamp(false);
  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    buffer as ArrayBuffer,
    `Plantilla_Red_${instSlug}_${stamp}.xlsx`
  );
}

/**
 * 2. PLANTILLAS DE INSTALACIONES (Eólica, Solar FV y SET SIN campo Liberada Mw):
 * Permite descargarlas vacías (`sourceScope = 'empty'`), rellenas con una instalación concreta (`sourceScope = installationId`)
 * o rellenas con todas las instalaciones de esa tipología (`sourceScope = 'all'`).
 */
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
      { header: headers[5], key: 'aeros', width: 13 },
      { header: headers[6], key: 'tech', width: 24 },
      { header: headers[7], key: 'aviM', width: 18 },
      { header: headers[8], key: 'aviA', width: 18 },
      { header: headers[9], key: 'chiro', width: 18 },
      { header: headers[10], key: 'notes', width: 28 },
    ];
    styleHeaderRow(ws, headers.length);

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

      ws.addRow({
        name: inst.name,
        code: inst.code ?? '',
        nomMw: inst.nominalPowerMw ?? '',
        relMw: inst.releasedPowerMw ?? '',
        loc: inst.location ?? '',
        aeros: count,
        tech: (inst.turbineTechnologists ?? []).join(', '),
        aviM,
        aviA,
        chiro,
        notes: inst.notes ?? '',
      });
    }

    WIND_TECHNOLOGISTS.forEach((t, idx) => {
      wsCat.getCell(idx + 1, 1).value = t;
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
      ws.getCell(r, 6).dataValidation = {
        type: 'whole',
        operator: 'greaterThanOrEqual',
        allowBlank: false,
        formulae: [1],
        showErrorMessage: true,
        errorTitle: 'Número entero',
        error: 'Introduce el número entero de aerogeneradores (>= 1).',
      };
      ws.getCell(r, 7).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: [`'_Catalogos'!$A$1:$A$${WIND_TECHNOLOGISTS.length}`],
        showErrorMessage: false,
        showInputMessage: true,
        promptTitle: 'Tecnólogo(s)',
        prompt:
          'Elige un tecnólogo del desplegable o escribe varios separados por comas (ej. Gamesa, Vestas).',
      };
    }

    const wsMan = wb.addWorksheet('Leyenda_y_Manual');
    [
      ['MANUAL DE USO Y LEYENDA — PLANTILLA DE INSTALACIONES EÓLICAS'],
      ['Nota: Esta pestaña es informativa y la app la ignora al cargar. La tipología «Planta eólica» y todos sus aerogeneradores se crean automáticamente.'],
      [],
      ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
      ['Nombre*', 'SÍ (Único)', 'Nombre oficial del parque eólico (ej. PE Saso Plano).'],
      ['Siglas', 'Opcional', 'Código o siglas cortas (ej. ESP).'],
      ['Nominal Mw', 'Opcional (Numérico)', 'Potencia nominal en MW (sólo números).'],
      ['Liberada Mw', 'Opcional (Numérico)', 'Potencia liberada en MW (sólo números).'],
      ['Ubicación', 'Opcional', 'Municipio / Provincia.'],
      ['Nº Aeros*', 'SÍ (Entero >= 1)', 'Cantidad total de aerogeneradores del parque (crea automáticamente AE01..AEN).'],
      ['Tecnólogo*', 'SÍ (Desplegable / Múltiple)', 'Elige del desplegable o escribe varios separados por comas (ej. Gamesa, Vestas). Si indicas varios, la app te permitirá asignar qué aeros son de cada tecnólogo antes de importar.'],
      ['Avifauna M', 'Opcional', 'Números de aeros con Avifauna Manual separados por comas (ej. 1,2,3,4), ALL para todos o vacío.'],
      ['Avifauna A', 'Opcional', 'Números de aeros con Avifauna Automática separados por comas (ej. 5,6,7), ALL para todos o vacío.'],
      ['Quirópteros', 'Opcional', 'Números de aeros con Quirópteros separados por comas (ej. 1,2,3), ALL para todos o vacío.'],
      ['Observaciones', 'Opcional', 'Notas adicionales.'],
    ].forEach((row) => wsMan.addRow(row));
    wsMan.getColumn(1).width = 18;
    wsMan.getColumn(2).width = 24;
    wsMan.getColumn(3).width = 95;
  } else if (kind === 'pv') {
    const headers = [
      'Nombre*',
      'Siglas',
      'Nominal Mw',
      'Liberada Mw',
      'Ubicación',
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
      { header: headers[5], key: 'cts', width: 14 },
      { header: headers[6], key: 'trackers', width: 15 },
      { header: headers[7], key: 'notes', width: 30 },
    ];
    styleHeaderRow(ws, headers.length);

    for (const inst of sourceInstallations) {
      ws.addRow({
        name: inst.name,
        code: inst.code ?? '',
        nomMw: inst.nominalPowerMw ?? '',
        relMw: inst.releasedPowerMw ?? '',
        loc: inst.location ?? '',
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
      for (const colIdx of [6, 7]) {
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

    const wsMan = wb.addWorksheet('Leyenda_y_Manual');
    [
      ['MANUAL DE USO Y LEYENDA — PLANTILLA DE INSTALACIONES FOTOVOLTAICAS (SOLAR)'],
      ['Nota: Esta pestaña es informativa y la app la ignora al cargar.'],
      [],
      ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
      ['Nombre*', 'SÍ (Único)', 'Nombre de la planta solar fotovoltaica.'],
      ['Siglas', 'Opcional', 'Código o siglas cortas.'],
      ['Nominal Mw', 'Opcional (Numérico)', 'Potencia nominal en MW (sólo números).'],
      ['Liberada Mw', 'Opcional (Numérico)', 'Potencia liberada en MW (sólo números).'],
      ['Ubicación', 'Opcional', 'Municipio / Provincia.'],
      ['Nº CTs', 'Opcional (Entero)', 'Número de Centros de Transformación (CTs) de la planta fotovoltaica.'],
      ['Nº Trackers', 'Opcional (Entero)', 'Número de Trackers / seguidores solares de la planta.'],
      ['Observaciones', 'Opcional', 'Notas adicionales.'],
    ].forEach((row) => wsMan.addRow(row));
    wsMan.getColumn(1).width = 18;
    wsMan.getColumn(2).width = 22;
    wsMan.getColumn(3).width = 85;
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

    const wsMan = wb.addWorksheet('Leyenda_y_Manual');
    [
      ['MANUAL DE USO Y LEYENDA — PLANTILLA DE SUBESTACIONES (SET)'],
      ['Nota: Esta pestaña es informativa y la app la ignora al cargar. La plantilla SET no lleva Potencia Liberada.'],
      [],
      ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
      ['Nombre*', 'SÍ (Único)', 'Nombre oficial de la subestación (ej. SET Colectora 220kV).'],
      ['Siglas', 'Opcional', 'Código o siglas cortas.'],
      ['Nominal Mw', 'Opcional (Numérico)', 'Potencia nominal en MW (sólo números).'],
      ['Ubicación', 'Opcional', 'Municipio / Provincia.'],
      ['Cabecera*', 'SÍ (SI / NO)', 'Desplegable obligatorio: elige SI si es Subestación de Cabecera o NO en caso contrario.'],
      ['Observaciones', 'Opcional', 'Notas adicionales.'],
    ].forEach((row) => wsMan.addRow(row));
    wsMan.getColumn(1).width = 18;
    wsMan.getColumn(2).width = 22;
    wsMan.getColumn(3).width = 85;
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
  WIND_TECHNOLOGISTS.forEach((t, i) => {
    wsCat.getCell(i + 1, 1).value = t;
  });
  ['Ninguna', 'Automática', 'Manual'].forEach((m, i) => {
    wsCat.getCell(i + 1, 2).value = m;
  });
  ['NO', 'SI'].forEach((c, i) => {
    wsCat.getCell(i + 1, 3).value = c;
  });
  DEFAULT_AVIFAUNA_TECHNOLOGISTS.forEach((ft, i) => {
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
        num: t.turbineNumber,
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

  const wsMan = wb.addWorksheet('Leyenda_y_Manual');
  [
    ['MANUAL DE USO Y LEYENDA — PLANTILLA DE AEROGENERADORES (PSPnet Manager)'],
    ['Nota: Esta pestaña es informativa y la app la ignora al cargar.'],
    [],
    ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
    ['Nº Máquina*', 'SÍ (Único)', 'Código único del aerogenerador en el parque (ej. AE01, AE02). No se permiten duplicados.'],
    ['Tecnólogo', 'Recomendado', 'Fabricante de la máquina (desplegable o texto libre).'],
    ['Modelo / Tipo de PLC / Versión SW / Versión Alarmas', 'Opcional', 'Datos técnicos del aerogenerador y su software de control.'],
    ['Avifauna', 'Opcional (Desplegable)', 'Ninguna, Automática o Manual.'],
    ['Tecnólogo Avifauna', 'Opcional', 'Tecnólogo independiente del sistema de Avifauna Automática (ej. DTBird, Biodiv).'],
    ['Quirópteros', 'Opcional (SI / NO)', 'SI cuando dispone de sistema de detección de quirópteros; NO en caso contrario.'],
    ['Tecnólogo Quirópteros', 'Opcional', 'Tecnólogo independiente del sistema de Quirópteros.'],
    ['Observaciones', 'Opcional', 'Notas técnicas.'],
  ].forEach((row) => wsMan.addRow(row));
  wsMan.getColumn(1).width = 24;
  wsMan.getColumn(2).width = 22;
  wsMan.getColumn(3).width = 90;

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

    const uKey = normalizeTurbineUniqueKey(numRaw);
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
    if (!numRaw.trim()) {
      errors.push('Falta «Nº Máquina*».');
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
      turbineNumber: numRaw,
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
        title: numRaw,
        detail: `Fila ${rowNumber}: Número de aerogenerador repetido dentro del mismo Excel.`,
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
        title: numRaw,
        detail: [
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
  database?: PSPnetDatabase;
}): Promise<{
  installationId: string;
  added: number;
  modified: number;
  deleted: number;
  skipped: number;
}> {
  const { plan, applyDeletions, database = db } = params;

  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Carga de Plantilla de Aerogeneradores en «${plan.targetInstallationName}»`
    );
  }

  let installationId = plan.targetInstallationId ?? '';
  if (!installationId) {
    if (database === db) {
      const created = await installationRepository.create({
        name: plan.targetInstallationName,
        type: 'wind',
        status: 'in_preparation',
      });
      installationId = created.installation.id;
    } else {
      installationId = generateId();
      const now = nowIso();
      await database.installations.add({
        id: installationId,
        name: plan.targetInstallationName,
        type: 'wind',
        location: '',
        status: 'in_preparation',
        notes: '',
        customFields: {},
        createdAt: now,
        updatedAt: now,
      });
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

    const notes = sanitizeMultilineText(
      getCellByAliases(row, ['observaciones', 'notas'])
    );

    const rowPayload = {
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
      notes,
    };

    if (!matched) {
      const ipDesc = [
        ipCorpParsed ? `CORP ${ipCorpParsed.address}/${ipCorpParsed.prefixLength}` : '',
        ipLocalParsed ? `LOCAL ${ipLocalParsed.address}/${ipLocalParsed.prefixLength}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      entries.push({
        key: `netrow::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'add',
        title: devName,
        detail: `${DEVICE_ROLE_LABELS[role]}${cabinetName ? ` · Armario: ${cabinetName}` : ''}${ipDesc ? ` · ${ipDesc}` : ''}`,
        validationErrors: errors,
        payload: rowPayload,
      });
      return;
    }

    seenExistingIds.add(matched.id);
    const curCabinet = matched.groupId ? grpNameById.get(matched.groupId) ?? '' : '';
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

    if (diffs.length > 0) {
      entries.push({
        key: `netrow::${rowNumber}`,
        rowIndex: rowNumber,
        action: 'modify',
        title: matched.name,
        detail: diffs.join(' · '),
        targetEntityId: matched.id,
        validationErrors: errors,
        payload: rowPayload,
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

  return {
    domain: 'network',
    targetInstallationId: existingInst?.id,
    targetInstallationName:
      existingInst?.name ?? (newInstallationName?.trim() || 'Nueva Instalación'),
    targetInstallationExists: Boolean(existingInst),
    entries,
    deleted,
  };
}

/**
 * Aplica el plan diferencial de Red.
 */
export async function applyNetworkSmartDiffPlan(params: {
  plan: SmartDiffPlan;
  applyDeletions: boolean;
  newInstallationType?: Installation['type'];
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
    database = db,
  } = params;

  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Carga diferencial de Plantilla de Red en «${plan.targetInstallationName}»`
    );
  }

  let installationId = plan.targetInstallationId ?? '';
  if (!installationId) {
    if (database === db) {
      const created = await installationRepository.create({
        name: plan.targetInstallationName,
        type: newInstallationType,
        status: 'in_preparation',
      });
      installationId = created.installation.id;
    } else {
      installationId = generateId();
      const now = nowIso();
      await database.installations.add({
        id: installationId,
        name: plan.targetInstallationName,
        type: newInstallationType,
        location: '',
        status: 'in_preparation',
        notes: '',
        customFields: {},
        createdAt: now,
        updatedAt: now,
      });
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

      for (const item of plan.entries) {
        if (item.duplicateResolution === 'skip_row') continue;
        if (item.validationErrors.length > 0) {
          throw new Error(item.validationErrors.join(' '));
        }

        const p = item.payload as {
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
          notes: string;
        };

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
          await upsertDeviceIps(
            devId,
            p.ipCorp,
            p.gwCorp,
            p.ipLocal,
            p.gwLocal
          );
          addedCnt += 1;
        } else if (item.action === 'modify' && item.targetEntityId) {
          const curDev = await database.devices.get(item.targetEntityId);
          if (!curDev) continue;
          const groupId = await ensureCabinetId(p.cabinetName);
          await database.devices.put({
            ...curDev,
            groupId,
            role: p.role,
            vendor: p.vendor,
            model: p.model,
            serialNumber: p.serialNumber,
            notes: p.notes,
            updatedAt: now,
          });
          await upsertDeviceIps(
            curDev.id,
            p.ipCorp,
            p.gwCorp,
            p.ipLocal,
            p.gwLocal
          );
          modifiedCnt += 1;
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

      await database.changeLogs.add({
        id: generateId(),
        timestamp: now,
        installationId,
        operation: 'update',
        entityType: 'device',
        entityId: installationId,
        summary: `Sincronización Excel Red: +${addedCnt} añadidos, ~${modifiedCnt} modificados, -${deletedCnt} eliminados.`,
      });
    }
  );

  return {
    installationId,
    added: addedCnt,
    modified: modifiedCnt,
    deleted: deletedCnt,
  };
}
