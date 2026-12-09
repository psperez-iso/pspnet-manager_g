import ExcelJS from 'exceljs';
import {
  computeNetworkFromIpAndPrefix,
  isValidIpv4,
  parseIpv4ToInt,
  parsePrefixOrMask,
} from '../../domain/ipv4/ipv4Engine';
import {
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
} from '../../domain/models/entities';
import { db, type PSPnetDatabase } from '../../storage/db';
import { appActionUndoService } from '../../storage/appActionUndoService';
import { deletionUndoManager } from '../../storage/repositories/deletionUndoService';
import type { CreateInstallationInput } from '../../domain/models/schemas';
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
  syncInstallationToWindTurbines,
} from '../../storage/repositories/windFarmSyncHelper';
import { generateId, nowIso } from '../../utils/id';
import {
  getSpainFileTimestamp,
  normalizeForSearch,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';

export type InstallationTemplateKind = 'wind' | 'pv' | 'substation';

export interface DiffChangeEntry {
  key: string;
  action: 'add' | 'modify' | 'delete';
  title: string;
  detail: string;
  targetEntityId?: string;
  payload: Record<string, unknown>;
}

export interface SmartDiffPlan {
  domain: 'network' | 'installations';
  installationKind?: InstallationTemplateKind;
  targetInstallationId?: string;
  targetInstallationName: string;
  targetInstallationExists: boolean;
  added: DiffChangeEntry[];
  modified: DiffChangeEntry[];
  deleted: DiffChangeEntry[];
}

function prefixToDottedMask(prefixLength: number): string {
  const spec = computeNetworkFromIpAndPrefix(0, prefixLength);
  return spec.subnetMask;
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

function getSafeRoleLabel(role: DeviceRole | string): string {
  return role in DEVICE_ROLE_LABELS
    ? DEVICE_ROLE_LABELS[role as DeviceRole]
    : role;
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
 * Descarga la nueva Plantilla de Red (.xlsx) con los 13 campos exactos y desplegable en `Tipo*`.
 * Puede descargarse vacía (`installationId` vacío) o rellena con los dispositivos actuales de un parque.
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
    { header: headers[1], key: 'roleLabel', width: 32 },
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

  // Hoja oculta de catálogo para el desplegable nativo de `Tipo*`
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

  // Validación desplegable en Columna B (`Tipo*`) para filas 2..500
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

  // 2ª Pestaña: Leyenda y Manual de uso (ignorada automáticamente por la app al cargar)
  const wsManual = wb.addWorksheet('Leyenda_y_Manual');
  const manualData = [
    ['MANUAL DE USO Y LEYENDA — PLANTILLA DE RED (PSPnet Manager)'],
    ['Nota: Esta pestaña («Leyenda_y_Manual») es informativa y la aplicación la ignora por completo al importar.'],
    [],
    ['CAMPO', 'OBLIGATORIO', 'DESCRIPCIÓN TÉCNICA'],
    ['Dispositivo*', 'SÍ', 'Nombre único identificativo del dispositivo en la instalación (ej. Firewall, Switch, Router, UCS).'],
    ['Tipo*', 'SÍ (Desplegable)', 'Rol técnico del equipo. Selecciónalo directamente usando la flecha desplegable de la celda.'],
    ['Proveedor', 'Opcional', 'Fabricante o marca del hardware (Cisco, Fortinet, Ingeteam, Moxa, Fujitsu…).'],
    ['Modelo', 'Opcional', 'Modelo comercial del equipo.'],
    ['Nº Serie', 'Opcional', 'Número de serie físico del equipo.'],
    ['Armario', 'Opcional', 'Armario, bastidor, ubicación o grupo donde está alojado. Si no existe, se crea automáticamente.'],
    ['IP CORP', 'Opcional', 'Dirección IPv4 corporativa / NAT / Telecontrol sin barra (ej. 10.205.33.7) o con CIDR.'],
    ['Mask', 'Opcional', 'Máscara de red de la IP CORP (ej. 255.255.255.240 o 28).'],
    ['Gateway', 'Opcional', 'Puerta de enlace IPv4 de la red corporativa (ej. 10.205.33.1).'],
    ['IP Local', 'Opcional', 'Dirección IPv4 local de planta (ej. 192.168.1.10).'],
    ['Mask Local', 'Opcional', 'Máscara de red de la IP Local (ej. 255.255.255.0 o 24).'],
    ['GW Local', 'Opcional', 'Puerta de enlace IPv4 de la red local (ej. 192.168.1.1).'],
    ['Observaciones', 'Opcional', 'Notas técnicas. Si descargas la plantilla rellena de un parque, borras una fila y vuelves a cargarla en modo sincronización completa, la app detectará la baja y pedirá confirmación con código aleatorio.'],
  ];
  manualData.forEach((row) => wsManual.addRow(row));
  wsManual.getColumn(1).width = 20;
  wsManual.getColumn(2).width = 18;
  wsManual.getColumn(3).width = 95;

  const stamp = getSpainFileTimestamp(false);
  const buffer = await wb.xlsx.writeBuffer();
  triggerBlobDownload(
    buffer as ArrayBuffer,
    `Plantilla_Red_${instSlug}_${stamp}.xlsx`
  );
}

/**
 * Descarga las 3 Plantillas específicas de Instalaciones: Eólica (`wind`), Fotovoltaica (`pv`) y Subestación (`substation`).
 */
export async function downloadInstallationsTemplateExcel(
  kind: InstallationTemplateKind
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
      { header: headers[0], width: 26 },
      { header: headers[1], width: 12 },
      { header: headers[2], width: 14 },
      { header: headers[3], width: 14 },
      { header: headers[4], width: 20 },
      { header: headers[5], width: 13 },
      { header: headers[6], width: 24 },
      { header: headers[7], width: 18 },
      { header: headers[8], width: 18 },
      { header: headers[9], width: 18 },
      { header: headers[10], width: 28 },
    ];
    styleHeaderRow(ws, headers.length);

    WIND_TECHNOLOGISTS.forEach((t, idx) => {
      wsCat.getCell(idx + 1, 1).value = t;
    });

    for (let r = 2; r <= 300; r += 1) {
      // Nominal Mw y Liberada Mw sólo números decimales >= 0
      for (const colIdx of [3, 4]) {
        ws.getCell(r, colIdx).dataValidation = {
          type: 'decimal',
          operator: 'greaterThanOrEqual',
          allowBlank: true,
          formulae: [0],
          showErrorMessage: true,
          errorTitle: 'Valor numérico obligatorio',
          error: 'Introduce únicamente números (ej. 50 o 48.5).',
        };
      }
      // Nº Aeros* entero >= 1
      ws.getCell(r, 6).dataValidation = {
        type: 'whole',
        operator: 'greaterThanOrEqual',
        allowBlank: false,
        formulae: [0],
        showErrorMessage: true,
        errorTitle: 'Número entero',
        error: 'Introduce el número entero de aerogeneradores.',
      };
      // Tecnólogo*: muestra desplegable con todos los tecnólogos PERO permite escribir varios separados por comas (`showErrorMessage: false`)!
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
      ['Nota: Esta pestaña es informativa y la app la ignora al cargar. La tipología «Planta eólica» se asigna automáticamente.'],
      [],
      ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
      ['Nombre*', 'SÍ', 'Nombre oficial del parque eólico (ej. PE Saso Plano).'],
      ['Siglas', 'Opcional', 'Código o siglas cortas (ej. ESP).'],
      ['Nominal Mw', 'Opcional (Numérico)', 'Potencia nominal en MW (sólo números).'],
      ['Liberada Mw', 'Opcional (Numérico)', 'Potencia liberada en MW (sólo números).'],
      ['Ubicación', 'Opcional', 'Municipio / Provincia.'],
      ['Nº Aeros*', 'SÍ (Entero)', 'Cantidad total de aerogeneradores del parque (ej. 25).'],
      ['Tecnólogo*', 'SÍ (Desplegable / Múltiple)', 'Elige del desplegable o escribe varios separados por comas (ej. Gamesa, Vestas).'],
      ['Avifauna M', 'Opcional', 'Números de aeros con Avifauna Manual separados por comas (ej. 1,2,3,4), escribe ALL para todos o déjalo vacío si no hay.'],
      ['Avifauna A', 'Opcional', 'Números de aeros con Avifauna Automática separados por comas (ej. 5,6,7), escribe ALL para todos o déjalo vacío.'],
      ['Quirópteros', 'Opcional', 'Números de aeros con Quirópteros separados por comas (ej. 1,2,3), escribe ALL para todos o déjalo vacío.'],
      ['Observaciones', 'Opcional', 'Notas adicionales.'],
    ].forEach((row) => wsMan.addRow(row));
    wsMan.getColumn(1).width = 18;
    wsMan.getColumn(2).width = 24;
    wsMan.getColumn(3).width = 90;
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
      { header: headers[0], width: 28 },
      { header: headers[1], width: 12 },
      { header: headers[2], width: 14 },
      { header: headers[3], width: 14 },
      { header: headers[4], width: 22 },
      { header: headers[5], width: 14 },
      { header: headers[6], width: 15 },
      { header: headers[7], width: 30 },
    ];
    styleHeaderRow(ws, headers.length);

    for (let r = 2; r <= 300; r += 1) {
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
      ['Nota: Esta pestaña es informativa y la app la ignora al cargar. La tipología «Planta fotovoltaica» se asigna automáticamente.'],
      [],
      ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
      ['Nombre*', 'SÍ', 'Nombre de la planta solar fotovoltaica (ej. PFV Aljarafe).'],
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
    const headers = [
      'Nombre*',
      'Siglas',
      'Nominal Mw',
      'Liberada Mw',
      'Ubicación',
      'Cabecera*',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], width: 28 },
      { header: headers[1], width: 12 },
      { header: headers[2], width: 14 },
      { header: headers[3], width: 14 },
      { header: headers[4], width: 22 },
      { header: headers[5], width: 14 },
      { header: headers[6], width: 30 },
    ];
    styleHeaderRow(ws, headers.length);

    wsCat.getCell(1, 1).value = 'SI';
    wsCat.getCell(2, 1).value = 'NO';

    for (let r = 2; r <= 300; r += 1) {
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
      ws.getCell(r, 6).dataValidation = {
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
      ['Nota: Esta pestaña es informativa y la app la ignora al cargar. La tipología «Subestación eléctrica» se asigna automáticamente.'],
      [],
      ['CAMPO', 'OBLIGATORIO', 'REGLA DE RELLENADO'],
      ['Nombre*', 'SÍ', 'Nombre oficial de la subestación (ej. SET Colectora 220kV).'],
      ['Siglas', 'Opcional', 'Código o siglas cortas.'],
      ['Nominal Mw', 'Opcional (Numérico)', 'Potencia nominal en MW (sólo números).'],
      ['Liberada Mw', 'Opcional (Numérico)', 'Potencia liberada en MW (sólo números; en SET se conserva como referencia si aplica).'],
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
    `Plantilla_Instalaciones_${suffix}_${stamp}.xlsx`
  );
}

/**
 * Autodetecta si una hoja Excel corresponde a una de las 3 Plantillas de Instalaciones (`wind`, `pv`, `substation`)
 * o a Inventario de Red / Aerogeneradores.
 */
export function detectTemplateKindFromSheet(
  sheetName: string,
  headers: string[]
):
  | { family: 'installations'; kind: InstallationTemplateKind }
  | { family: 'network' }
  | { family: 'turbines' } {
  const normSheet = normalizeForSearch(sheetName);
  const normHeaders = headers.map((h) => normalizeForSearch(h));

  if (
    normSheet.includes('instalaciones_eolica') ||
    normHeaders.some((h) => h.includes('n aeros') || h.includes('avifauna m'))
  ) {
    return { family: 'installations', kind: 'wind' };
  }
  if (
    normSheet.includes('instalaciones_solar') ||
    normHeaders.some((h) => h.includes('n cts') || h.includes('n trackers'))
  ) {
    return { family: 'installations', kind: 'pv' };
  }
  if (
    normSheet.includes('instalaciones_set') ||
    normHeaders.some((h) => h === 'cabecera*' || h === 'cabecera')
  ) {
    return { family: 'installations', kind: 'substation' };
  }
  if (
    normSheet.includes('aerogenerador') ||
    normHeaders.some((h) => h.includes('maquina') || h.includes('tipo de plc'))
  ) {
    return { family: 'turbines' };
  }
  return { family: 'network' };
}

function getCellByAliases(
  row: Record<string, string>,
  aliases: string[]
): string {
  for (const [k, val] of Object.entries(row)) {
    const nk = normalizeForSearch(k).replace(/\*/g, '').trim();
    if (aliases.some((a) => nk === a)) {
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

/**
 * Construye el plan diferencial (altas, modificaciones y eliminaciones) para una Plantilla de Instalaciones (Eólica, FV o SET).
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

  const added: DiffChangeEntry[] = [];
  const modified: DiffChangeEntry[] = [];
  const deleted: DiffChangeEntry[] = [];

  for (const row of rows) {
    const name = getCellByAliases(row, ['nombre', 'instalacion', 'parque']);
    if (!name) continue;

    const actionCol = getCellByAliases(row, ['accion', 'operacion']).toUpperCase();
    const existing = byNormName.get(normalizeForSearch(name));

    if (actionCol === 'ELIMINAR' || actionCol === 'BORRAR' || actionCol === 'DELETE') {
      if (existing) {
        deleted.push({
          key: existing.id,
          action: 'delete',
          title: existing.name,
          detail: 'Marcada explícitamente para eliminar en la plantilla.',
          targetEntityId: existing.id,
          payload: {},
        });
      }
      continue;
    }

    const code = getCellByAliases(row, ['siglas', 'codigo']) || undefined;
    const nomRaw = getCellByAliases(row, ['nominal mw', 'potencia nominal']);
    const relRaw = getCellByAliases(row, ['liberada mw', 'potencia liberada']);
    const location = getCellByAliases(row, ['ubicacion', 'localizacion']);
    const notes = sanitizeMultilineText(
      getCellByAliases(row, ['observaciones', 'notas'])
    );

    const nominalPowerMw =
      nomRaw !== '' && !Number.isNaN(Number(nomRaw.replace(',', '.')))
        ? Number(nomRaw.replace(',', '.'))
        : undefined;
    const releasedPowerMw =
      kind !== 'substation' &&
      relRaw !== '' &&
      !Number.isNaN(Number(relRaw.replace(',', '.')))
        ? Number(relRaw.replace(',', '.'))
        : undefined;

    const payload: Record<string, unknown> = {
      name,
      code,
      type: kind,
      location,
      nominalPowerMw,
      releasedPowerMw,
      notes,
    };

    if (kind === 'wind') {
      const aerosRaw = getCellByAliases(row, ['n aeros', 'no aeros', 'aeros']);
      const turbineCount =
        aerosRaw !== '' && !Number.isNaN(Number(aerosRaw))
          ? Math.max(0, Math.round(Number(aerosRaw)))
          : 0;
      const techRaw = getCellByAliases(row, ['tecnologo', 'tecnologos']);
      const turbineTechnologists = techRaw
        .split(/[,;/]+/)
        .map((s) => s.trim())
        .filter(Boolean);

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
      payload.avifaunaConfig =
        aviM.all || aviA.all || aviM.listStr || aviA.listStr
          ? {
              enabled: true,
              allTurbinesAuto: aviA.all,
              allTurbinesManual: !aviA.all && aviM.all,
              autoTurbinesList: aviA.listStr,
              manualTurbinesList: aviM.listStr,
            }
          : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };
      payload.chiropteraConfig =
        chiro.all || chiro.listStr
          ? {
              enabled: true,
              allTurbinesAuto: chiro.all,
              autoTurbinesList: chiro.listStr,
            }
          : { enabled: false, autoTurbinesList: '' };
    } else if (kind === 'pv') {
      const ctsRaw = getCellByAliases(row, ['n cts', 'no cts', 'cts']);
      const trkRaw = getCellByAliases(row, ['n trackers', 'no trackers', 'trackers']);
      payload.pvConfig = {
        ...(existing?.pvConfig ?? {}),
        ctCount:
          ctsRaw !== '' && !Number.isNaN(Number(ctsRaw))
            ? Math.max(0, Math.round(Number(ctsRaw)))
            : undefined,
        trackersCount:
          trkRaw !== '' && !Number.isNaN(Number(trkRaw))
            ? Math.max(0, Math.round(Number(trkRaw)))
            : undefined,
      };
    } else {
      const cabRaw = getCellByAliases(row, ['cabecera']).toUpperCase();
      payload.isHeaderSubstation =
        cabRaw === 'SI' || cabRaw === 'SÍ' || cabRaw === 'YES' || cabRaw === 'TRUE';
    }

    if (!existing) {
      added.push({
        key: `add::${name}`,
        action: 'add',
        title: name,
        detail:
          kind === 'wind'
            ? `Nueva planta eólica (En preparación) · ${payload.turbineCount ?? 0} aeros · ${(payload.turbineTechnologists as string[]).join(', ') || 'Sin tecnólogo'}`
            : kind === 'pv'
              ? `Nueva planta fotovoltaica (En preparación) · ${(payload.pvConfig as { ctCount?: number })?.ctCount ?? 0} CTs · ${(payload.pvConfig as { trackersCount?: number })?.trackersCount ?? 0} Trackers`
              : `Nueva SET (En preparación) · Cabecera: ${payload.isHeaderSubstation ? 'SÍ' : 'NO'}`,
        payload,
      });
    } else {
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
        diffs.push(`Ubicación actualizada`);
      }
      if (kind === 'wind' && payload.turbineCount !== existing.turbineCount) {
        diffs.push(`Aeros: ${existing.turbineCount ?? 0} → ${payload.turbineCount}`);
      }
      if (kind === 'pv') {
        const nextPv = payload.pvConfig as { ctCount?: number; trackersCount?: number };
        if (
          nextPv.ctCount !== existing.pvConfig?.ctCount ||
          nextPv.trackersCount !== existing.pvConfig?.trackersCount
        ) {
          diffs.push(
            `FV CTs/Trackers: ${existing.pvConfig?.ctCount ?? 0}/${existing.pvConfig?.trackersCount ?? 0} → ${nextPv.ctCount ?? 0}/${nextPv.trackersCount ?? 0}`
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

      if (diffs.length > 0 || kind === 'wind') {
        modified.push({
          key: existing.id,
          action: 'modify',
          title: existing.name,
          detail: diffs.length > 0 ? diffs.join(' · ') : 'Actualización de parámetros eólicos/fauna',
          targetEntityId: existing.id,
          payload,
        });
      }
    }
  }

  return {
    domain: 'installations',
    installationKind: kind,
    targetInstallationName: 'Catálogo de Instalaciones',
    targetInstallationExists: existingAll.length > 0,
    added,
    modified,
    deleted,
  };
}

/**
 * Ejecuta el plan diferencial de Instalaciones (creando en estado `En preparación`, actualizando o eliminando).
 */
export async function applyInstallationsDiffPlan(
  plan: SmartDiffPlan,
  includeDeletions: boolean,
  database: PSPnetDatabase = db
): Promise<{ created: number; updated: number; deleted: number }> {
  if (database === db) {
    await appActionUndoService.captureBeforeAction('Importación de plantilla de instalaciones');
  }

  let created = 0;
  let updated = 0;
  let deletedCnt = 0;

  for (const item of plan.added) {
    const p = item.payload;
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

  for (const item of plan.modified) {
    if (!item.targetEntityId) continue;
    if (database === db) {
      await installationRepository.update(item.targetEntityId, item.payload as UpdateInstallationPatch);
    } else {
      const cur = await database.installations.get(item.targetEntityId);
      if (cur) {
        const merged: Installation = {
          ...cur,
          ...(item.payload as Partial<Installation>),
          updatedAt: nowIso(),
        };
        await database.installations.put(merged);
        await syncInstallationToWindTurbines(database, merged);
      }
    }
    updated += 1;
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

  return { created, updated, deleted: deletedCnt };
}

function parseIpWithSeparateMask(
  rawIp: string,
  rawMask: string,
  defaultPrefix: number
): { address: string; prefixLength: number } | null {
  const clean = sanitizeText(rawIp);
  if (!clean) return null;
  if (clean.includes('/')) {
    const [ipPart, prefPart] = clean.split('/');
    const ipClean = sanitizeText(ipPart);
    if (!isValidIpv4(ipClean)) return null;
    return {
      address: ipClean,
      prefixLength: parsePrefixOrMask(prefPart) ?? defaultPrefix,
    };
  }
  if (!isValidIpv4(clean)) return null;
  const pref = rawMask ? parsePrefixOrMask(rawMask) ?? defaultPrefix : defaultPrefix;
  return { address: clean, prefixLength: pref };
}

/**
 * Construye el plan diferencial completo para la Plantilla de Red sobre una instalación existente o nueva:
 * Detecta equipos nuevos (`added`), equipos existentes cuyos campos o IPs/máscaras/gateways cambiaron (`modified`),
 * y equipos de esa instalación ausentes en la plantilla o marcados con `ELIMINAR` (`deleted`).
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
  const added: DiffChangeEntry[] = [];
  const modified: DiffChangeEntry[] = [];
  const deleted: DiffChangeEntry[] = [];

  for (const row of rows) {
    const devName = getCellByAliases(row, [
      'dispositivo',
      'equipo',
      'nombre',
      'hostname',
    ]);
    if (!devName) continue;

    const actionCol = getCellByAliases(row, ['accion', 'operacion']).toUpperCase();
    const matched = devByNormName.get(normalizeForSearch(devName));

    if (actionCol === 'ELIMINAR' || actionCol === 'BORRAR' || actionCol === 'DELETE') {
      if (matched) {
        explicitlyDeletedIds.add(matched.id);
        seenExistingIds.add(matched.id);
        deleted.push({
          key: matched.id,
          action: 'delete',
          title: matched.name,
          detail: 'Marcado con acción ELIMINAR en la plantilla.',
          targetEntityId: matched.id,
          payload: {},
        });
      }
      continue;
    }

    const roleRaw = getCellByAliases(row, ['tipo', 'rol']);
    const role = resolveRoleFromLabelOrKey(roleRaw || devName);
    const vendor = getCellByAliases(row, ['proveedor', 'fabricante', 'marca']);
    const model = getCellByAliases(row, ['modelo']);
    const serialNumber = getCellByAliases(row, ['n serie', 'no serie', 'serie']);
    const cabinetName = getCellByAliases(row, ['armario', 'ubicacion', 'grupo']);

    const ipCorpParsed = parseIpWithSeparateMask(
      getCellByAliases(row, ['ip corp', 'ip nat', 'ip corporativa']),
      getCellByAliases(row, ['mask', 'mascara']),
      28
    );
    const gwCorpRaw = getCellByAliases(row, ['gateway', 'gw']);
    const gwCorp = gwCorpRaw && isValidIpv4(gwCorpRaw) ? gwCorpRaw : undefined;

    const ipLocalParsed = parseIpWithSeparateMask(
      getCellByAliases(row, ['ip local', 'ip planta']),
      getCellByAliases(row, ['mask local', 'mascara local']),
      24
    );
    const gwLocalRaw = getCellByAliases(row, ['gw local', 'gateway local']);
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
      added.push({
        key: `add::${devName}::${added.length}`,
        action: 'add',
        title: devName,
        detail: `${DEVICE_ROLE_LABELS[role]}${cabinetName ? ` · Armario: ${cabinetName}` : ''}${ipDesc ? ` · ${ipDesc}` : ''}`,
        payload: rowPayload,
      });
    } else {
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
        modified.push({
          key: matched.id,
          action: 'modify',
          title: matched.name,
          detail: diffs.join(' · '),
          targetEntityId: matched.id,
          payload: rowPayload,
        });
      }
    }
  }

  // Detectar equipos existentes en el parque que fueron borrados de la hoja Excel descargada
  for (const d of existingDevs) {
    if (!seenExistingIds.has(d.id) && !explicitlyDeletedIds.has(d.id)) {
      deleted.push({
        key: d.id,
        action: 'delete',
        title: d.name,
        detail: 'Presente actualmente en el parque pero eliminado de las filas de la plantilla.',
        targetEntityId: d.id,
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
    added,
    modified,
    deleted,
  };
}

/**
 * Aplica el plan diferencial de Red (creando la instalación en `En preparación` si aún no existía,
 * insertando nuevos equipos, actualizando modificados y, si `applyDeletions === true`, eliminando bajas).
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

      // 1. Altas
      for (const item of plan.added) {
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
      }

      // 2. Modificaciones
      for (const item of plan.modified) {
        if (!item.targetEntityId) continue;
        const curDev = await database.devices.get(item.targetEntityId);
        if (!curDev) continue;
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

      // 3. Eliminaciones (sólo si el usuario lo activó e introdujo el código aleatorio de seguridad)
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
