import * as XLSX from 'xlsx';
import {
  isValidIpv4,
  parseIpv4ToInt,
  parsePrefixOrMask,
  recoverExcelDotStrippedIpv4,
} from '../../domain/ipv4/ipv4Engine';
import type { DeviceRole } from '../../domain/models/catalogs';
import type {
  Device,
  Group,
  ImportTemplate,
  IpAddress,
  WindTurbine,
} from '../../domain/models/entities';
import { db, type PSPnetDatabase } from '../../storage/db';
import { deletionUndoManager } from '../../storage/repositories/deletionUndoService';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from '../../storage/repositories/versioningHelper';
import { generateId, nowIso } from '../../utils/id';
import {
  getSpainFileTimestamp,
  normalizeForSearch,
  sanitizeText,
} from '../../utils/sanitize';

export type ImportTargetMode = 'network_inventory' | 'wind_turbines';

export type CanonicalImportField =
  | 'ignore'
  | 'deviceName'
  | 'role'
  | 'vendor'
  | 'model'
  | 'serialNumber'
  | 'groupName'
  | 'natIp'
  | 'localIp'
  | 'subnetMask'
  | 'gateway'
  | 'vlanId'
  | 'notes'
  // Campos de Aerogeneradores
  | 'turbineNumber'
  | 'technologist'
  | 'plcType'
  | 'swVersion'
  | 'alarmsVersion';

export const CANONICAL_IMPORT_FIELD_LABELS: Record<CanonicalImportField, string> = {
  ignore: '— Ignorar columna —',
  deviceName: 'Nombre del Dispositivo / Equipo',
  role: 'Tipo / Rol técnico',
  vendor: 'Proveedor / Fabricante',
  model: 'Modelo',
  serialNumber: 'Nº de Serie',
  groupName: 'Armario / Ubicación / Subsistema',
  natIp: 'IP Corporativa / NAT / EXP',
  localIp: 'IP Local de Planta',
  subnetMask: 'Máscara o Prefijo CIDR',
  gateway: 'Gateway / Puerta de enlace',
  vlanId: 'VLAN ID',
  notes: 'Observaciones / Notas',
  turbineNumber: 'Aero: Nº de Máquina (ej. AE01)',
  technologist: 'Aero: Tecnólogo',
  plcType: 'Aero: Tipo de PLC',
  swVersion: 'Aero: Versión SW',
  alarmsVersion: 'Aero: Versión Alarmas',
};

const HEADER_SYNONYMS: Array<{ patterns: string[]; target: CanonicalImportField }> = [
  {
    patterns: [
      'dispositivo',
      'equipo',
      'elemento',
      'hostname',
      'device',
      'nombre equipo',
      'descripcion equipo',
    ],
    target: 'deviceName',
  },
  {
    patterns: ['tipo', 'rol', 'funcion', 'categoria', 'clase'],
    target: 'role',
  },
  {
    patterns: ['proveedor', 'fabricante', 'marca', 'vendor'],
    target: 'vendor',
  },
  {
    patterns: ['modelo', 'model'],
    target: 'model',
  },
  {
    patterns: ['serie', 'n serie', 'no serie', 's/n', 'serial'],
    target: 'serialNumber',
  },
  {
    patterns: [
      'armario',
      'ubicacion',
      'bastidor',
      'subsistema',
      'cuadro',
      'rack',
      'localizacion',
    ],
    target: 'groupName',
  },
  {
    patterns: [
      'ip corp',
      'ip nat',
      'ip exp',
      'ip egpe',
      'ip corporativa',
      'ip publica',
      'nat',
    ],
    target: 'natIp',
  },
  {
    patterns: [
      'ip local',
      'ip planta',
      'ip privada',
      'direccion ip',
      'ip',
      'ipv4',
    ],
    target: 'localIp',
  },
  {
    patterns: ['mascara', 'prefijo', 'cidr', 'netmask', 'subnet', 'mask'],
    target: 'subnetMask',
  },
  {
    patterns: ['gateway', 'puerta de enlace', 'gw', 'router defecto'],
    target: 'gateway',
  },
  {
    patterns: ['vlan', 'vlan id', 'id vlan'],
    target: 'vlanId',
  },
  {
    patterns: ['observaciones', 'notas', 'comentarios', 'detalle'],
    target: 'notes',
  },
  {
    patterns: ['maquina', 'n maquina', 'no maquina', 'aerogenerador', 'wtg', 'aero'],
    target: 'turbineNumber',
  },
  {
    patterns: ['tecnologo'],
    target: 'technologist',
  },
  {
    patterns: ['tipo de plc', 'plc'],
    target: 'plcType',
  },
  {
    patterns: ['version sw', 'version de sw', 'sw', 'firmware'],
    target: 'swVersion',
  },
  {
    patterns: ['version alarmas', 'version de alarmas', 'alarmas'],
    target: 'alarmsVersion',
  },
];

export function guessCanonicalFieldFromHeader(
  rawHeader: string,
  mode: ImportTargetMode
): CanonicalImportField {
  const norm = normalizeForSearch(rawHeader);
  if (!norm) return 'ignore';

  if (mode === 'wind_turbines') {
    for (const entry of HEADER_SYNONYMS) {
      if (
        (entry.target === 'turbineNumber' ||
          entry.target === 'technologist' ||
          entry.target === 'model' ||
          entry.target === 'plcType' ||
          entry.target === 'swVersion' ||
          entry.target === 'alarmsVersion' ||
          entry.target === 'notes') &&
        entry.patterns.some((p) => norm === p || norm.includes(p))
      ) {
        return entry.target;
      }
    }
    return 'ignore';
  }

  for (const entry of HEADER_SYNONYMS) {
    if (
      entry.target !== 'turbineNumber' &&
      entry.target !== 'technologist' &&
      entry.target !== 'plcType' &&
      entry.target !== 'swVersion' &&
      entry.target !== 'alarmsVersion' &&
      entry.patterns.some((p) => norm === p || norm.includes(p))
    ) {
      return entry.target;
    }
  }
  return 'ignore';
}

export function inferRoleFromText(rawRole: string, deviceName: string): DeviceRole {
  const combined = normalizeForSearch(`${rawRole} ${deviceName}`);
  if (combined.includes('firewall') || combined.includes('forti') || combined.includes('fw')) {
    return 'firewall';
  }
  if (combined.includes('vsat') || combined.includes('satelite')) return 'vsat_modem';
  if (combined.includes('router') || combined.includes('rtr')) return 'router';
  if (combined.includes('switch') || combined.includes('sw')) return 'switch';
  if (combined.includes('irmc') || combined.includes('ilo') || combined.includes('idrac')) {
    return 'bmc_irmc';
  }
  if (combined.includes('hyper') || combined.includes('esxi')) return 'hypervisor';
  if (combined.includes('vm') || combined.includes('virtual')) return 'vm';
  if (combined.includes('scada')) return 'scada';
  if (combined.includes('hmi')) return 'hmi';
  if (combined.includes('lonwork') || combined.includes('ilon') || combined.includes('i.lon') || combined.includes('u60') || combined.includes('smartserver') || combined.includes('loytec') || combined.includes('echelon')) return 'lonwork';
  if (combined.includes('switch embebido') || combined.includes('embedded switch')) return 'embedded_switch';
  if (combined.includes('servidor embebido') || combined.includes('embedded server')) return 'embedded_server';
  if (combined.includes('nport') || combined.includes('moxa') || combined.includes('conversor')) {
    return 'nport_gateway';
  }
  if (combined.includes('ucs')) return 'ucs';
  if (combined.includes('rtu')) return 'rtu';
  if (combined.includes('plc')) return 'plc';
  if (combined.includes('ppc')) return 'ppc';
  if (combined.includes('opc') || combined.includes('tecnologo')) return 'technologist';
  if (combined.includes('tracker') || combined.includes('seguidor')) return 'tracker';
  if (combined.includes('inversor') || combined.includes('inverter')) return 'inverter';
  if (combined.includes('contador') || combined.includes('meter')) return 'meter';
  if (combined.includes('meteo')) return 'weather_station';
  if (combined.includes('sai') || combined.includes('ups')) return 'ups';
  if (combined.includes('servidor') || combined.includes('server')) return 'server';
  if (combined.includes('reserva')) return 'reserve';
  return 'other';
}

export interface ParsedWorkbookSheet {
  sheetName: string;
  detectedHeaderRowIndex: number;
  headers: string[];
  rows: Array<Record<string, string>>;
}

export function parseWorkbookBuffer(buffer: ArrayBuffer): ParsedWorkbookSheet[] {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const results: ParsedWorkbookSheet[] = [];

  for (const sheetName of workbook.SheetNames) {
    const normSheet = normalizeForSearch(sheetName);
    if (
      sheetName.startsWith('_') ||
      normSheet.includes('catalogo') ||
      normSheet.includes('leyenda') ||
      normSheet.includes('manual') ||
      normSheet.includes('instruccion') ||
      normSheet.includes('ayuda')
    ) {
      // Ignorar por completo la pestaña informativa de leyendas y manual de uso
      continue;
    }
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;

    const matrix = XLSX.utils.sheet_to_json<Array<unknown>>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    if (matrix.length === 0) continue;

    // Detectar automáticamente en qué fila (0..12) están las cabeceras reales (por ej. AljarafePS_v6 tiene cabeceras en fila 4/5)
    let bestRowIdx = 0;
    let bestScore = -1;

    for (let r = 0; r < Math.min(12, matrix.length); r += 1) {
      const cells = (matrix[r] ?? []).map((c) => sanitizeText(String(c ?? '')));
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length < 2) continue;

      let score = nonEmpty.length;
      for (const cell of nonEmpty) {
        if (
          guessCanonicalFieldFromHeader(cell, 'network_inventory') !== 'ignore' ||
          guessCanonicalFieldFromHeader(cell, 'wind_turbines') !== 'ignore'
        ) {
          score += 5;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestRowIdx = r;
      }
    }

    const rawHeaders = (matrix[bestRowIdx] ?? []).map((c, idx) => {
      const clean = sanitizeText(String(c ?? ''));
      return clean || `Columna_${idx + 1}`;
    });

    const dataRows: Array<Record<string, string>> = [];
    for (let r = bestRowIdx + 1; r < matrix.length; r += 1) {
      const rawRow = matrix[r] ?? [];
      const record: Record<string, string> = {};
      let hasAnyValue = false;

      rawHeaders.forEach((h, cIdx) => {
        let val = sanitizeText(String(rawRow[cIdx] ?? ''));
        const normH = normalizeForSearch(h);
        if (
          val &&
          /\b(ip|mask|mascara|subnet|gw|gateway)\b/.test(normH)
        ) {
          val = recoverExcelDotStrippedIpv4(val);
        }
        record[h] = val;
        if (val.length > 0) hasAnyValue = true;
      });

      if (hasAnyValue) {
        dataRows.push(record);
      }
    }

    if (rawHeaders.length > 0 && dataRows.length > 0) {
      results.push({
        sheetName,
        detectedHeaderRowIndex: bestRowIdx + 1,
        headers: rawHeaders,
        rows: dataRows,
      });
    }
  }

  return results;
}

function parseCleanIpAndPrefix(
  rawIpText: string,
  fallbackMaskText: string
): { ip: string; prefix: number } | null {
  const clean = sanitizeText(rawIpText);
  if (!clean) return null;

  if (clean.includes('/')) {
    const [ipPart, prefPart] = clean.split('/');
    const trimmedIp = sanitizeText(ipPart);
    if (!isValidIpv4(trimmedIp)) return null;
    const pref = parsePrefixOrMask(prefPart) ?? 24;
    return { ip: trimmedIp, prefix: pref };
  }

  if (!isValidIpv4(clean)) return null;
  const pref = parsePrefixOrMask(fallbackMaskText) ?? 24;
  return { ip: clean, prefix: pref };
}

export interface PreviewImportRow {
  rowNumber: number;
  primaryName: string;
  secondaryDetail: string;
  ipSummary: string;
  warnings: string[];
  rawMapped: Partial<Record<CanonicalImportField, string>>;
}

export function buildImportPreview(params: {
  rows: Array<Record<string, string>>;
  columnMapping: Record<string, CanonicalImportField>;
  mode: ImportTargetMode;
}): PreviewImportRow[] {
  const { rows, columnMapping, mode } = params;
  const seenIps = new Map<string, number>();

  return rows
    .map((row, idx) => {
      const mapped: Partial<Record<CanonicalImportField, string>> = {};
      for (const [header, target] of Object.entries(columnMapping)) {
        if (target !== 'ignore' && row[header]) {
          mapped[target] = sanitizeText(row[header]);
        }
      }

      const warnings: string[] = [];

      if (mode === 'wind_turbines') {
        const tNum = mapped.turbineNumber ?? '';
        if (!tNum) return null;
        return {
          rowNumber: idx + 1,
          primaryName: tNum,
          secondaryDetail: [mapped.technologist, mapped.model, mapped.plcType]
            .filter(Boolean)
            .join(' · '),
          ipSummary: [
            mapped.swVersion ? `SW: ${mapped.swVersion}` : '',
            mapped.alarmsVersion ? `ALM: ${mapped.alarmsVersion}` : '',
          ]
            .filter(Boolean)
            .join(' | '),
          warnings,
          rawMapped: mapped,
        };
      }

      const devName = mapped.deviceName ?? '';
      if (!devName) return null;

      const ipParts: string[] = [];
      for (const field of ['natIp', 'localIp'] as const) {
        const rawIp = mapped[field];
        if (rawIp) {
          const parsed = parseCleanIpAndPrefix(
            rawIp,
            mapped.subnetMask ?? '24'
          );
          if (!parsed) {
            warnings.push(`IP no válida ignorada: «${rawIp}»`);
          } else {
            ipParts.push(`${parsed.ip}/${parsed.prefix}`);
            const prevCount = seenIps.get(parsed.ip) ?? 0;
            seenIps.set(parsed.ip, prevCount + 1);
            if (prevCount >= 1) {
              warnings.push(`IP repetida en la hoja: ${parsed.ip}`);
            }
          }
        }
      }

      return {
        rowNumber: idx + 1,
        primaryName: devName,
        secondaryDetail: [
          mapped.groupName ? `Armario: ${mapped.groupName}` : '',
          mapped.role || inferRoleFromText('', devName),
          mapped.vendor,
        ]
          .filter(Boolean)
          .join(' · '),
        ipSummary: ipParts.join(' | ') || 'Sin IP',
        warnings,
        rawMapped: mapped,
      };
    })
    .filter((r): r is PreviewImportRow => r !== null);
}

export async function commitImportPreviewToDatabase(
  params: {
    installationId: string;
    mode: ImportTargetMode;
    previewRows: PreviewImportRow[];
    templateNameToSave?: string;
    columnMapping: Record<string, CanonicalImportField>;
  },
  database: PSPnetDatabase = db
): Promise<{
  createdDevices: number;
  createdGroups: number;
  createdIps: number;
  createdTurbines: number;
}> {
  database.assertWritable();
  const { installationId, mode, previewRows, templateNameToSave, columnMapping } =
    params;

  let createdDevices = 0;
  let createdGroups = 0;
  let createdIps = 0;
  let createdTurbines = 0;

  await database.transaction(
    'rw',
    [...getSnapshotTransactionTables(database), database.importTemplates],
    async () => {
      const inst = await database.installations.get(installationId);
      if (!inst) {
        throw new Error('La instalación destino no existe.');
      }

      await markPendingReviewIfValidated(
        database,
        installationId,
        `Importación Excel/CSV (${previewRows.length} filas)`
      );

      const now = nowIso();

      if (templateNameToSave && templateNameToSave.trim().length > 0) {
        const cleanMapping: Record<string, string> = {};
        for (const [k, v] of Object.entries(columnMapping)) {
          if (v !== 'ignore') cleanMapping[k] = v;
        }
        const tpl: ImportTemplate = {
          id: generateId(),
          name: sanitizeText(templateNameToSave),
          version: '2.0',
          isBuiltIn: false,
          isActive: true,
          sheetRules: { mode },
          columnMappings: cleanMapping,
          learnedAliases: [],
          updatedAt: now,
        };
        await database.importTemplates.put(tpl);
      }

      if (mode === 'wind_turbines') {
        const insertedTurbines: WindTurbine[] = [];
        for (const item of previewRows) {
          const m = item.rawMapped;
          const wt: WindTurbine = {
            id: generateId(),
            installationId,
            turbineNumber: m.turbineNumber ?? item.primaryName,
            technologist: m.technologist ?? '',
            model: m.model ?? '',
            plcType: m.plcType ?? '',
            swVersion: m.swVersion ?? '',
            alarmsVersion: m.alarmsVersion ?? '',
            avifaunaMode: 'none',
            hasChiroptera: false,
            notes: m.notes ?? '',
            createdAt: now,
            updatedAt: now,
          };
          insertedTurbines.push(wt);
        }
        if (insertedTurbines.length > 0) {
          await database.windTurbines.bulkAdd(insertedTurbines);
          createdTurbines = insertedTurbines.length;
        }

        await database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId,
          operation: 'create',
          entityType: 'windTurbine',
          entityId: installationId,
          summary: `Importados ${createdTurbines} aerogeneradores desde Excel/CSV en «${inst.name}».`,
        });
        return;
      }

      // Importación de Inventario de Red y Direccionamiento
      const existingGroups = await database.groups
        .where('installationId')
        .equals(installationId)
        .toArray();
      const groupByName = new Map<string, Group>();
      for (const g of existingGroups) {
        groupByName.set(normalizeForSearch(g.name), g);
      }

      const newGroups: Group[] = [];
      const newDevices: Device[] = [];
      const newIps: IpAddress[] = [];

      for (const item of previewRows) {
        const m = item.rawMapped;
        let resolvedGroupId: string | undefined;

        if (m.groupName) {
          const normG = normalizeForSearch(m.groupName);
          const foundGrp = groupByName.get(normG);
          if (foundGrp) {
            resolvedGroupId = foundGrp.id;
          } else {
            const gCreated: Group = {
              id: generateId(),
              installationId,
              name: m.groupName,
              type: 'cabinet',
              collapsed: false,
              hidden: false,
              sortOrder: existingGroups.length + newGroups.length,
              notes: '',
              createdAt: now,
              updatedAt: now,
            };
            groupByName.set(normG, gCreated);
            newGroups.push(gCreated);
            resolvedGroupId = gCreated.id;
          }
        }

        const devId = generateId();
        const role = inferRoleFromText(m.role ?? '', item.primaryName);

        const dev: Device = {
          id: devId,
          installationId,
          groupId: resolvedGroupId,
          name: item.primaryName,
          role,
          vendor: m.vendor ?? '',
          model: m.model || undefined,
          serialNumber: m.serialNumber || undefined,
          isHidden: false,
          isVirtual: role === 'vm',
          customFields: {},
          notes: m.notes ?? '',
          createdAt: now,
          updatedAt: now,
        };
        newDevices.push(dev);

        const gwClean =
          m.gateway && isValidIpv4(m.gateway) ? m.gateway : undefined;
        const vlanNum =
          m.vlanId &&
          Number.isInteger(Number(m.vlanId)) &&
          Number(m.vlanId) >= 1 &&
          Number(m.vlanId) <= 4094
            ? Number(m.vlanId)
            : undefined;

        let createdLocalId: string | undefined;

        if (m.localIp) {
          const pLoc = parseCleanIpAndPrefix(m.localIp, m.subnetMask ?? '24');
          const ipInt = pLoc ? parseIpv4ToInt(pLoc.ip) : null;
          if (pLoc && ipInt !== null) {
            createdLocalId = generateId();
            newIps.push({
              id: createdLocalId,
              installationId,
              deviceId: devId,
              category: 'local',
              address: pLoc.ip,
              ipInt,
              prefixLength: pLoc.prefix,
              gateway: gwClean,
              vlanId: vlanNum,
              notes: '',
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        if (m.natIp) {
          const pNat = parseCleanIpAndPrefix(m.natIp, m.subnetMask ?? '28');
          const ipInt = pNat ? parseIpv4ToInt(pNat.ip) : null;
          if (pNat && ipInt !== null) {
            newIps.push({
              id: generateId(),
              installationId,
              deviceId: devId,
              linkedLocalIpId: createdLocalId,
              category: 'nat_corporate',
              vrfScope: 'EXP',
              address: pNat.ip,
              ipInt,
              prefixLength: pNat.prefix,
              gateway: gwClean,
              vlanId: vlanNum,
              notes: '',
              createdAt: now,
              updatedAt: now,
            });
          }
        }
      }

      if (newGroups.length > 0) {
        await database.groups.bulkAdd(newGroups);
        createdGroups = newGroups.length;
      }
      if (newDevices.length > 0) {
        await database.devices.bulkAdd(newDevices);
        createdDevices = newDevices.length;
      }
      if (newIps.length > 0) {
        await database.ipAddresses.bulkAdd(newIps);
        createdIps = newIps.length;
      }

      // Registrar en la cola de Deshacer por si el usuario quiere revertir la importación entera de un clic
      if (createdDevices > 0 || createdGroups > 0) {
        deletionUndoManager.dismissToastOnly();
      }

      await database.changeLogs.add({
        id: generateId(),
        timestamp: now,
        installationId,
        operation: 'create',
        entityType: 'device',
        entityId: installationId,
        summary: `Importación Excel/CSV en «${inst.name}»: ${createdDevices} dispositivos, ${createdGroups} armarios y ${createdIps} IPs.`,
      });
    }
  );

  return { createdDevices, createdGroups, createdIps, createdTurbines };
}

export function downloadSampleExcelTemplate(mode: ImportTargetMode): void {
  const wb = XLSX.utils.book_new();
  const stamp = getSpainFileTimestamp(false);

  if (mode === 'wind_turbines') {
    const sample = [
      {
        'Nº Máquina': 'AE01',
        Tecnólogo: 'Gamesa',
        Modelo: 'G87-2.0MW',
        'Tipo de PLC': 'Bachmann M1',
        'Versión SW': 'v4.12.0',
        'Versión Alarmas': 'ALM_2026_R1',
        Observaciones: 'Avifauna Auto',
      },
      {
        'Nº Máquina': 'AE02',
        Tecnólogo: 'Gamesa',
        Modelo: 'G87-2.0MW',
        'Tipo de PLC': 'Bachmann M1',
        'Versión SW': 'v4.12.0',
        'Versión Alarmas': 'ALM_2026_R1',
        Observaciones: '',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    XLSX.utils.book_append_sheet(wb, ws, 'Aerogeneradores');

    const manualRows = [
      ['MANUAL DE USO Y LEYENDA — PLANTILLA DE AEROGENERADORES (PSPnet Manager)'],
      ['Nota importante: Esta segunda pestaña («Leyenda_y_Manual») es meramente informativa y la aplicación la ignora automáticamente al importar.'],
      [],
      ['COLUMNA', 'OBLIGATORIO', 'DESCRIPCIÓN Y VALORES ADMITIDOS', 'EJEMPLO'],
      ['Nº Máquina', 'SÍ (Único)', 'Identificador único del aerogenerador dentro del parque. No se permiten dos máquinas con el mismo número.', 'AE01, AE02, WTG-01'],
      ['Tecnólogo', 'Recomendado', 'Fabricante principal del aerogenerador (Gamesa, Vestas, GE, Nordex, Acciona, Enercon, Alstom, Ecotecnia, Ingeteam…).', 'Gamesa'],
      ['Modelo', 'Opcional', 'Modelo comercial o potencia unitaria de la turbina.', 'G87-2.0MW / V90'],
      ['Tipo de PLC', 'Opcional', 'Familia o modelo del autómata principal de control.', 'Bachmann M1 / Siemens S7'],
      ['Versión SW', 'Opcional', 'Versión actual del software de control cargado en máquina.', 'v4.12.0'],
      ['Versión Alarmas', 'Opcional', 'Versión del mapa/fichero de alarmas.', 'ALM_2026_R1'],
      ['Observaciones', 'Opcional', 'Comentarios libres de operación, mantenimiento o vigilancia ambiental.', 'Avifauna Auto'],
      [],
      ['PASOS PARA IMPORTAR CORRECTAMENTE:'],
      ['1. Rellena tus máquinas en la primera pestaña («Aerogeneradores») respetando la fila 1 de cabeceras.'],
      ['2. Guarda el archivo .xlsx y entra en PSPnet Manager -> Importaciones -> selecciona el Parque destino (o créalo en estado «En preparación»).'],
      ['3. Sube el archivo Excel, revisa la previsualización asistida y pulsa «Confirmar e Importar».'],
    ];
    const wsManual = XLSX.utils.aoa_to_sheet(manualRows);
    XLSX.utils.book_append_sheet(wb, wsManual, 'Leyenda_y_Manual');

    XLSX.writeFile(wb, `Plantilla_PSPnet_Aerogeneradores_${stamp}.xlsx`);
    return;
  }

  const sampleNet = [
    {
      Armario: 'Armario Isotrol',
      Dispositivo: 'Firewall',
      Tipo: 'Firewall',
      Proveedor: 'Fortinet',
      'IP Corp': '10.205.33.7/28',
      Gateway: '10.205.33.1',
      'IP Local': '',
      VLAN: '205',
      Observaciones: 'Perimetral',
    },
    {
      Armario: 'Armario Isotrol',
      Dispositivo: 'Switch Principal',
      Tipo: 'Switch',
      Proveedor: 'Cisco',
      'IP Corp': '10.205.33.8/28',
      Gateway: '10.205.33.1',
      'IP Local': '10.223.78.100/24',
      VLAN: '205',
      Observaciones: 'Switch Multi-VLAN',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleNet);
  XLSX.utils.book_append_sheet(wb, ws, 'Inventario_Red_v2');

  const manualNetRows = [
    ['MANUAL DE USO Y LEYENDA — PLANTILLA DE INVENTARIO DE RED Y DIRECCIONAMIENTO (PSPnet Manager)'],
    ['Nota importante: Esta segunda pestaña («Leyenda_y_Manual») es sólo de consulta y la aplicación la ignora por completo al cargar el archivo.'],
    [],
    ['COLUMNA', 'OBLIGATORIO', 'SIGNIFICADO TÉCNICO Y FORMATO RECOMENDADO', 'EJEMPLO'],
    ['Armario', 'Opcional', 'Nombre del armario, bastidor, caseta o CT donde se aloja el equipo. Si no existe en el parque, se crea automáticamente.', 'Armario Isotrol / Armario Teleco'],
    ['Dispositivo', 'SÍ', 'Nombre identificativo del equipo en la planta y en los esquemas.', 'Switch Principal / Router / UCS'],
    ['Tipo', 'Recomendado', 'Rol técnico: Router, Firewall, Switch, Servidor, Hypervisor, VM, SCADA, PPC, UCS, RTU, PLC, NPort, Contador, Inversor, Tracker, Meteo, SAI…', 'Switch'],
    ['Proveedor', 'Opcional', 'Fabricante del hardware o sistema (Cisco, Fortinet, Moxa, Ingeteam, Gamesa, Hirschmann…).', 'Cisco'],
    ['IP Corp', 'Opcional', 'Dirección IPv4 corporativa / NAT / Telecontrol. Admite sufijo CIDR (/28) o máscara aparte.', '10.205.33.8/28'],
    ['Gateway', 'Opcional', 'Puerta de enlace IPv4 predeterminada del segmento.', '10.205.33.1'],
    ['IP Local', 'Opcional', 'Dirección IPv4 de red local de planta. Admite sufijo CIDR (/24).', '192.168.1.10/24'],
    ['VLAN', 'Opcional', 'Identificador numérico de VLAN (1 – 4094).', '205'],
    ['Observaciones', 'Opcional', 'Notas técnicas adicionales, ubicación en U o referencias de puerto.', 'Switch Multi-VLAN'],
    [],
    ['CÓMO USAR ESTA PLANTILLA:'],
    ['1. Introduce un dispositivo por fila en la primera pestaña («Inventario_Red_v2»). No modifiques ni borres esta pestaña de ayuda si deseas conservarla.'],
    ['2. Si un Switch trabaja con dos redes distintas, puedes rellenar «IP Corp» e «IP Local» (o añadir más IPs luego desde Inventario -> IPs / Puertos).'],
    ['3. Al importar en PSPnet Manager, toda instalación nueva se crea por defecto en estado «En preparación» y te avisará si el nombre ya existe.'],
  ];
  const wsManualNet = XLSX.utils.aoa_to_sheet(manualNetRows);
  XLSX.utils.book_append_sheet(wb, wsManualNet, 'Leyenda_y_Manual');

  XLSX.writeFile(wb, `Plantilla_PSPnet_Red_v2_${stamp}.xlsx`);
}
