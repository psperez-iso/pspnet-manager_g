import * as XLSX from 'xlsx';
import {
  computeNetworkFromIpAndPrefix,
  isValidIpv4,
  parseIpv4ToInt,
  parsePrefixOrMask,
} from '../../domain/ipv4/ipv4Engine';
import type {
  ConnectionMediumType,
  DeviceRole,
  GroupType,
  IpCategory,
} from '../../domain/models/catalogs';
import { WIND_TECHNOLOGISTS } from '../../domain/models/catalogs';
import { applyLearnedRulesToDraftDevices } from './localDiagramLearningService';
import type { InstallationTemplateKind } from './smartTemplatesService';
import {
  extractVisioVsdStringsLocal,
  extractZipEntriesLocal,
  inflateZlibStreamLocal,
} from '../../utils/localArchiveReaders';
import { generateId } from '../../utils/id';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';

export type ExternalSourceFormat =
  | 'excel'
  | 'visio_vsdx'
  | 'visio_vsd'
  | 'pdf'
  | 'image';

export interface ExternalSectionDescriptor {
  id: string;
  title: string;
  index: number;
  selectedByDefault: boolean;
  hint?: string;
}

export interface ExternalDocumentInspection {
  fileName: string;
  format: ExternalSourceFormat;
  sections: ExternalSectionDescriptor[];
  requiresOcrWarning: boolean;
  warnings: string[];
}

export interface ExternalDraftIpEntry {
  id: string;
  address: string;
  prefixLength: number;
  maskDisplay: string;
  gateway?: string;
  category: IpCategory;
  vlanId?: number;
  subnetName?: string;
  vrfScope?: string;
  functionalLabel?: string;
}

export interface ExternalDraftDeviceEntry {
  id: string;
  selected: boolean;
  name: string;
  role: DeviceRole;
  vendor: string;
  model: string;
  serialNumber: string;
  cabinetName: string;
  incomingPorts?: string;
  outgoingPorts?: string;
  externalAccess?: boolean;
  ips: ExternalDraftIpEntry[];
  notes: string;
  sourceSection: string;
  unifyIntoDeviceId?: string;
  hasNat?: boolean;
  natDeviceName?: string;
  canSplitIndividually: boolean;
}

export interface ExternalDraftCabinetEntry {
  id: string;
  selected: boolean;
  name: string;
  groupType: GroupType;
  sourceSection: string;
}

export interface ExternalDraftNetworkEntry {
  id: string;
  selected: boolean;
  name: string;
  subsystem?: string;
  cidr: string;
  prefixLength: number;
  gateway?: string;
  vlanId?: number;
  vrfScope?: string;
  sourceSection: string;
}

export interface ExternalDraftLinkEntry {
  id: string;
  selected: boolean;
  sourceDeviceName: string;
  sourcePortLabel?: string;
  targetDeviceName: string;
  targetPortLabel?: string;
  mediumType: ConnectionMediumType;
  sourceSection: string;
}

export interface ExternalDraftTurbineEntry {
  id: string;
  selected: boolean;
  turbineNumber: number;
  technologist: string;
  model: string;
  plcType: string;
  notes: string;
}

export interface ExternalConversionDraft {
  sourceFileName: string;
  sourceFormat: ExternalSourceFormat;
  analyzedSections: string[];
  installationKind: InstallationTemplateKind;
  installationName: string;
  installationCode: string;
  installationLocation: string;
  installationNameDetected: boolean;
  installationStatus?: string;
  evacuationSubstationId?: string;
  evacuationSubstationName?: string;
  nominalPowerMw?: number;
  releasedPowerMw?: number;
  detectedTechnologist?: string;
  selectedTechnologists?: string[];
  detectedStringBoxCount?: number;
  detectedSolarPanelCount?: number;
  avifaunaEnabled?: boolean;
  avifaunaScope?: 'specific' | 'all_auto' | 'all_manual';
  avifaunaManualList?: string;
  avifaunaAutoList?: string;
  avifaunaAutoTechnologist?: string;
  chiropteraEnabled?: boolean;
  chiropteraScope?: 'all' | 'specific';
  chiropteraList?: string;
  chiropteraTechnologist?: string;
  learnedRulesAppliedCount?: number;
  detectedTurbineCount?: number;
  detectedCtCount?: number;
  detectedInverterCount?: number;
  detectedTrackerCount?: number;
  isHeaderSubstation?: boolean;
  requiresOcrWarning: boolean;
  warnings: string[];
  cabinets: ExternalDraftCabinetEntry[];
  networks: ExternalDraftNetworkEntry[];
  devices: ExternalDraftDeviceEntry[];
  links: ExternalDraftLinkEntry[];
  turbines: ExternalDraftTurbineEntry[];
}

const OCR_WARNING_MESSAGE =
  'Aviso importante: El análisis óptico (OCR / lectura sobre imagen o PDF escaneado) puede cometer errores en nombres o puntos de direcciones IPv4. Revisa y corrige con atención los datos detectados antes de generar la plantilla o importar.';

const NON_DATA_SHEET_PATTERNS = [
  /^cover$/i,
  /^portada$/i,
  /^legend$/i,
  /^leyenda/i,
  /^_catalogos$/i,
  /^instrucciones$/i,
  /^indice$/i,
  /^index$/i,
];

const TITLEBLOCK_NOISE_PATTERNS = [
  /^rev\.?$/i,
  /^revision$/i,
  /^fecha$/i,
  /^date$/i,
  /^descripcion/i,
  /^preparado$/i,
  /^aprobado$/i,
  /^dibujado$/i,
  /^titulo:?$/i,
  /^documento:?$/i,
  /^esquema de red$/i,
  /^red de parque$/i,
  /^concepto$/i,
  /^nombre$/i,
  /^by$/i,
  /^reason of issue$/i,
];

export function detectExternalSourceFormat(
  fileName: string,
  bytes?: Uint8Array
): ExternalSourceFormat {
  const lower = fileName.toLowerCase().trim();
  if (lower.endsWith('.vsdx')) return 'visio_vsdx';
  if (lower.endsWith('.vsd')) return 'visio_vsd';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (/\.(png|jpe?g|webp|bmp|gif)$/.test(lower)) return 'image';
  if (/\.(xlsx|xls|xlsm|csv)$/.test(lower)) return 'excel';

  if (bytes && bytes.length >= 8) {
    if (
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46
    ) {
      return 'pdf';
    }
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return 'image';
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      return 'image';
    }
  }
  return 'excel';
}

/**
 * Aplica el prefijo normativo según tecnología:
 * - Eólico -> `PE <Nombre>`
 * - Solar FV -> `PFV <Nombre>`
 * - Subestación -> `SET <Nombre>`
 */
export function normalizeCanonicalInstallationName(
  rawName: string,
  kind: InstallationTemplateKind
): string {
  const expectedPrefix =
    kind === 'wind' ? 'PE' : kind === 'pv' ? 'PFV' : 'SET';

  let clean = sanitizeText(rawName)
    .replace(
      /^(?:P\.?\s*E\.?|PPEE|PARQUE\s+E[OÓ]LICO|PLANTA\s+E[OÓ]LICA|P\.?\s*F\.?\s*V\.?|P\.?\s*S\.?|PV|FV|PLANTA\s+SOLAR|PLANTA\s+FOTOVOLTAICA|PARQUE\s+SOLAR|S\.?\s*E\.?\s*T\.?|SUBESTACI[OÓ]N)(?=[\s.:_-]|$)[\s.:_-]*/i,
      ''
    )
    .replace(/,\s*P\.?\s*E\.?\b/gi, '')
    .replace(/\b(?:ENEL\s+ESP|EGPE)\b[\s_-]*/gi, '')
    .trim();

  if (!clean) {
    return '';
  }
  return `${expectedPrefix} ${clean}`;
}

export function buildInstallationAcronym(name: string): string {
  const stripped = sanitizeText(name)
    .replace(/^(?:PE|PFV|SET)\s+/i, '')
    .trim();
  if (!stripped) return '';
  const words = stripped
    .split(/[\s_-]+/)
    .filter((w) => w.length > 0 && !/^(de|del|la|las|el|los|y)$/i.test(w));
  if (words.length === 1) {
    return words[0].slice(0, 4).toUpperCase();
  }
  return words
    .slice(0, 4)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export function inferInstallationKindFromSignals(
  texts: string[],
  fileName: string
): InstallationTemplateKind {
  const joined = normalizeForSearch(`${fileName} ${texts.slice(0, 180).join(' ')}`);
  if (
    /\b(pfv|fotovoltaic|solar|inverter|inversor|tracker|seguidor|string box|lan pgu|aljarafeps|pv )\b/.test(
      joined
    )
  ) {
    return 'pv';
  }
  if (
    /\b(subestacion|set cabecera|set evacuacion)\b/.test(joined) &&
    !/\b(parque eolico|pe |aeros|aerogenerador|tracker|inversor)\b/.test(joined)
  ) {
    return 'substation';
  }
  return 'wind';
}

export function inferGroupTypeFromName(cabinetName: string): GroupType {
  const norm = normalizeForSearch(cabinetName);
  if (/^ct\s*\d+|\bcentro de transformacion\b|\btransf\.? cabinet/.test(norm)) {
    return 'ct';
  }
  if (/\b(sala|edificio|building|centro de control|oficina)\b/.test(norm)) {
    return 'building';
  }
  if (/\b(subestacion|s\/s|set)\b/.test(norm) && !/cabinet|armario/.test(norm)) {
    return 'substation';
  }
  if (/\b(tracker|string|cuadro pb)\b/.test(norm)) {
    return 'tracker_pb';
  }
  if (/\b(nube|red externa|red aeros|wan|mpls)\b/.test(norm)) {
    return 'cloud';
  }
  return 'cabinet';
}

export function inferDeviceRoleFromText(
  name: string,
  extraContext = ''
): DeviceRole {
  const norm = normalizeForSearch(`${name} ${extraContext}`);
  if (/\b(reserved|reserva)\b/.test(norm)) return 'reserve';
  if (/\b(vsat|satelit|modem 4g|router 4g)\b/.test(norm)) return 'vsat_modem';
  if (/\b(firewall|fortigate|fortinet|palo alto|asa|checkpoint)\b/.test(norm)) {
    return 'firewall';
  }
  if (/\b(router|enrutador|isr|2911|c1111|ASR)\b/i.test(norm)) return 'router';
  if (/\b(switch|conmutador|sw |2960|eds308|scalance|hirschmann)\b/.test(norm)) {
    return 'switch';
  }
  if (/\b(irmc|idrac|ilo|bmc)\b/.test(norm)) return 'bmc_irmc';
  if (/\b(esxi|hyper v|hypervisor|proxmox|vmware)\b/.test(norm)) {
    return 'hypervisor';
  }
  if (/\b(vm |mv |vm_|mv_|virtual|core|tomcat)\b/.test(norm) && !/switch/.test(norm)) {
    return 'vm';
  }
  if (/\b(nport|n port|iolan|iologik|imc101|conversor|pasarela|serial|gateway gw|fes gw|pi gw)\b/.test(norm)) {
    return 'nport_gateway';
  }
  if (/\b(ucs|substation control unit)\b/.test(norm)) return 'ucs';
  if (/\b(ppc|power plant controller)\b/.test(norm)) return 'ppc';
  if (/\b(rtu|remota|telecontrol)\b/.test(norm)) return 'rtu';
  if (/\b(plc|automata)\b/.test(norm)) return 'plc';
  if (/\b(scada)\b/.test(norm)) return 'scada';
  if (/\b(hmi|visor|consola|pantalla)\b/.test(norm)) return 'hmi';
  if (/\b(contador|meter|fmeter|analizador|ion|landis|circutor)\b/.test(norm)) {
    return 'meter';
  }
  if (/\b(inversor|inverter|pgu)\b/.test(norm)) return 'inverter';
  if (/\b(tracker|seguidor|ncu)\b/.test(norm)) return 'tracker';
  if (/\b(meteo|weather|piranometro|estacion meteo|gps)\b/.test(norm)) {
    return 'weather_station';
  }
  if (/\b(ups|sai)\b/.test(norm)) return 'ups';
  if (/\b(puesto|pc|workstation|toma oficina)\b/.test(norm)) return 'pc';
  if (/\b(red aeros|servidor opc|opc server|red tecnologo)\b/.test(norm)) return 'technologist';
  if (/\b(servidor|server|cms)\b/.test(norm)) return 'server';
  return 'other';
}

export function inferVendorFromText(text: string): string {
  const norm = normalizeForSearch(text);
  const knownVendors: Array<[RegExp, string]> = [
    [/\bisotrol\b/, 'Isotrol'],
    [/\bmoxa\b/, 'Moxa'],
    [/\bcisco|\b2911\b|\b2960\b/, 'Cisco'],
    [/\bfortinet|fortigate\b/, 'Fortinet'],
    [/\bsiemens|scalance\b/, 'Siemens'],
    [/\bingeteam\b/, 'Ingeteam'],
    [/\benercon\b/, 'Enercon'],
    [/\bvestas\b/, 'Vestas'],
    [/\bgamesa\b/, 'Gamesa'],
    [/\bnordex\b/, 'Nordex'],
    [/\becotecnia\b/, 'Ecotecnia'],
    [/\bmade\b/, 'Made'],
    [/\bge\b|siemsa/, 'GE / SIEMSA'],
    [/\bsdi\b/, 'SDI'],
    [/\bperle|iolan\b/, 'Perle'],
    [/\bfujitsu|irmc\b/, 'Fujitsu'],
    [/\bdell|idrac\b/, 'Dell'],
    [/\bhpe|\bilo\b/, 'HPE'],
    [/\bschneider\b/, 'Schneider Electric'],
    [/\babb\b/, 'ABB'],
    [/\bhuawei\b/, 'Huawei'],
    [/\bsungrow\b/, 'Sungrow'],
    [/\bsma\b/, 'SMA'],
  ];
  for (const [rx, label] of knownVendors) {
    if (rx.test(norm)) return label;
  }
  return '';
}

function prefixToMaskString(prefixLength: number): string {
  return computeNetworkFromIpAndPrefix(0, prefixLength).subnetMask;
}

function classifyIpCategoryHeuristic(
  ip: string,
  labelHint = '',
  isExplicitNatCol = false,
  isExplicitTsoCol = false
): IpCategory {
  const normHint = normalizeForSearch(labelHint);
  if (isExplicitTsoCol || /\b(tso|lcr|telecontrol|ree)\b/.test(normHint)) {
    return 'tso_telecontrol';
  }
  if (/\b(irmc|idrac|ilo|oob|bmc|mgmt)\b/.test(normHint)) {
    return 'management';
  }
  if (
    isExplicitNatCol ||
    /\b(exp|egpe|corp|nat|enel)\b/.test(normHint) ||
    ip.startsWith('10.205.') ||
    ip.startsWith('10.61.')
  ) {
    return 'nat_corporate';
  }
  return 'local';
}

function resolvePrefixFromMaskOrSubnetToken(
  rawToken: string | undefined,
  fallbackPrefix = 24
): number {
  if (!rawToken) return fallbackPrefix;
  const clean = rawToken.trim();
  if (!clean) return fallbackPrefix;

  const cidrMatch = clean.match(/\/(\d{1,2})\b/);
  if (cidrMatch) {
    const p = Number(cidrMatch[1]);
    if (p >= 8 && p <= 32) return p;
  }
  const parsed = parsePrefixOrMask(clean);
  return parsed !== null ? parsed : fallbackPrefix;
}

/**
 * Paso 1: Inspecciona rápidamente la estructura de un fichero externo
 * para listar sus pestañas (Excel) o páginas (Visio / PDF) antes de extraer.
 */
export async function inspectExternalDocumentStructure(
  fileName: string,
  bytes: Uint8Array
): Promise<ExternalDocumentInspection> {
  const format = detectExternalSourceFormat(fileName, bytes);
  const warnings: string[] = [];

  if (format === 'excel') {
    const wb = XLSX.read(bytes, { type: 'array' });
    const sections: ExternalSectionDescriptor[] = wb.SheetNames.map(
      (sheetName, idx) => {
        const isCoverOrMeta = NON_DATA_SHEET_PATTERNS.some((rx) =>
          rx.test(sheetName.trim())
        );
        return {
          id: sheetName,
          title: sheetName,
          index: idx + 1,
          selectedByDefault: !isCoverOrMeta,
          hint: isCoverOrMeta
            ? 'Portada / Leyenda (desmarcada por defecto)'
            : 'Hoja de datos',
        };
      }
    );
    if (sections.every((s) => !s.selectedByDefault) && sections[0]) {
      sections[0].selectedByDefault = true;
    }
    return {
      fileName,
      format,
      sections,
      requiresOcrWarning: false,
      warnings,
    };
  }

  if (format === 'visio_vsdx') {
    const zipEntries = await extractZipEntriesLocal(bytes);
    const decoder = new TextDecoder('utf-8');
    const sections: ExternalSectionDescriptor[] = [];

    const pagesXmlBytes = zipEntries.get('visio/pages/pages.xml');
    if (pagesXmlBytes) {
      const xmlText = decoder.decode(pagesXmlBytes);
      const pageTagRegex = /<Page\b([^>]*)>/gi;
      let match: RegExpExecArray | null;
      let idx = 1;
      while ((match = pageTagRegex.exec(xmlText)) !== null) {
        const attrs = match[1];
        const nameMatch =
          attrs.match(/\bName="([^"]+)"/i) ??
          attrs.match(/\bNameU="([^"]+)"/i);
        const pageTitle = nameMatch ? nameMatch[1] : `Página-${idx}`;
        sections.push({
          id: `page${idx}.xml`,
          title: pageTitle,
          index: idx,
          selectedByDefault: idx === 1,
          hint:
            idx === 1
              ? 'Página principal del esquema'
              : 'Página adicional en el mismo Visio',
        });
        idx += 1;
      }
    }

    if (sections.length === 0) {
      const pageFiles = Array.from(zipEntries.keys())
        .filter((k) => /^visio\/pages\/page\d+\.xml$/i.test(k))
        .sort();
      pageFiles.forEach((pf, i) => {
        const shortId = pf.split('/').pop()!;
        sections.push({
          id: shortId,
          title: `Página ${i + 1}`,
          index: i + 1,
          selectedByDefault: i === 0,
        });
      });
    }

    return {
      fileName,
      format,
      sections,
      requiresOcrWarning: false,
      warnings,
    };
  }

  if (format === 'visio_vsd') {
    return {
      fileName,
      format,
      sections: [
        {
          id: 'vsd-main',
          title: 'Dibujo Visio (.vsd clásico)',
          index: 1,
          selectedByDefault: true,
          hint: 'Flujo binario Visio 2003-2010 + tablas incrustadas',
        },
      ],
      requiresOcrWarning: false,
      warnings,
    };
  }

  if (format === 'pdf') {
    const rawLatin = new TextDecoder('latin1').decode(bytes);
    const pageMatches = rawLatin.match(/\/Type\s*\/Page\b(?!s)/g);
    const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);
    const extractedStreams = await extractPdfTextTokensByPage(bytes);
    const totalTokens = Array.from(extractedStreams.values()).reduce(
      (acc, list) => acc + list.length,
      0
    );
    const isScannedOrImagePdf = totalTokens < 3;
    if (isScannedOrImagePdf) {
      warnings.push(OCR_WARNING_MESSAGE);
    }
    const sections: ExternalSectionDescriptor[] = [];
    for (let p = 1; p <= pageCount; p += 1) {
      sections.push({
        id: `pdf-page-${p}`,
        title: `Página ${p}`,
        index: p,
        selectedByDefault: p === 1 || pageCount <= 3,
        hint: isScannedOrImagePdf
          ? 'PDF escaneado / imagen (requiere revisión OCR)'
          : 'PDF vectorial con texto técnico',
      });
    }
    return {
      fileName,
      format,
      sections,
      requiresOcrWarning: isScannedOrImagePdf,
      warnings,
    };
  }

  // Imagen (.jpg / .jpeg / .png)
  warnings.push(OCR_WARNING_MESSAGE);
  return {
    fileName,
    format: 'image',
    sections: [
      {
        id: 'image-1',
        title: 'Imagen de esquema',
        index: 1,
        selectedByDefault: true,
        hint: 'Lectura óptica asistida (sujeta a errores de reconocimiento)',
      },
    ],
    requiresOcrWarning: true,
    warnings,
  };
}

/**
 * Paso 2: Analiza el documento externo en las pestañas o páginas elegidas
 * y construye un borrador completo editable (`ExternalConversionDraft`).
 */
export async function parseExternalDocumentToDraft(params: {
  fileName: string;
  bytes: Uint8Array;
  selectedSectionIds?: string[];
  ocrSupplementalText?: string;
}): Promise<ExternalConversionDraft> {
  const { fileName, bytes, selectedSectionIds, ocrSupplementalText } = params;
  const inspection = await inspectExternalDocumentStructure(fileName, bytes);
  const chosenIds =
    selectedSectionIds && selectedSectionIds.length > 0
      ? new Set(selectedSectionIds)
      : new Set(
          inspection.sections
            .filter((s) => s.selectedByDefault)
            .map((s) => s.id)
        );

  let built: ExternalConversionDraft;
  if (inspection.format === 'excel') {
    built = parseExternalExcelWorkbook(fileName, bytes, chosenIds);
  } else if (inspection.format === 'visio_vsdx') {
    built = await parseVisioVsdxArchive(fileName, bytes, chosenIds);
  } else if (inspection.format === 'visio_vsd') {
    built = parseVisioLegacyVsdBinary(fileName, bytes);
  } else if (inspection.format === 'pdf') {
    built = await parsePdfDiagramDocument(
      fileName,
      bytes,
      chosenIds,
      inspection.requiresOcrWarning,
      ocrSupplementalText
    );
  } else {
    built = parseImageDiagramDocument(fileName, bytes, ocrSupplementalText);
  }

  const learnedRes = applyLearnedRulesToDraftDevices(built.devices);
  if (learnedRes.appliedCount > 0) {
    built.learnedRulesAppliedCount = learnedRes.appliedCount;
  }
  return built;
}

// ============================================================================
// 1. ANALIZADOR UNIVERSAL MULTI-ESTRUCTURA PARA LIBROS EXCEL EXTERNOS
// ============================================================================
function parseExternalExcelWorkbook(
  fileName: string,
  bytes: Uint8Array,
  chosenSheetNames: Set<string>
): ExternalConversionDraft {
  const wb = XLSX.read(bytes, { type: 'array' });
  const analyzedSections: string[] = [];
  const allSignalStrings: string[] = [];

  const networksMap = new Map<string, ExternalDraftNetworkEntry>();
  const cabinetsMap = new Map<string, ExternalDraftCabinetEntry>();
  const devices: ExternalDraftDeviceEntry[] = [];
  const turbines: ExternalDraftTurbineEntry[] = [];
  const warnings: string[] = [];

  let rawDetectedInstName = '';

  // Escanear también COVER si existe para capturar "PROJECT: PV ALJARAFE" aunque no se importe como tabla
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
    });
    for (let r = 0; r < Math.min(rows.length, 30); r += 1) {
      for (const cellVal of rows[r] ?? []) {
        const s = String(cellVal ?? '').trim();
        if (!s) continue;
        allSignalStrings.push(s);
        const projMatch = s.match(
          /^(?:PROJECT|PROYECTO|INSTALACION|PARQUE|PLANTA)\s*[:=-]\s*(.+)$/i
        );
        if (projMatch && !rawDetectedInstName) {
          rawDetectedInstName = projMatch[1].trim();
        }
        const mapMatch = s.match(
          /IP\s*Address\s*Map\s*[-–:]\s*(.+)$/i
        );
        if (mapMatch && !rawDetectedInstName) {
          rawDetectedInstName = mapMatch[1].trim();
        }
      }
    }
  }

  for (const sheetName of wb.SheetNames) {
    if (!chosenSheetNames.has(sheetName)) continue;
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    analyzedSections.push(sheetName);

    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
    });

    // A) Detectar subtablas de Subredes / VLANs en cualquier fila de la hoja
    extractNetworksFromSheetRows(rows, sheetName, networksMap);

    // B) Detectar subtablas de Dispositivos / Direccionamiento IP en cualquier fila de la hoja
    extractDevicesFromSheetRows(
      rows,
      sheetName,
      networksMap,
      cabinetsMap,
      devices,
      warnings
    );

    // C) Detectar subtablas de Aerogeneradores si las hubiera
    extractTurbinesFromSheetRows(rows, turbines);
  }

  // Desambiguar nombres de dispositivos idénticos dentro del mismo armario/instalación
  const nameFreq = new Map<string, number>();
  const nameSeenIdx = new Map<string, number>();
  for (const d of devices) {
    const key = normalizeForSearch(d.name);
    nameFreq.set(key, (nameFreq.get(key) ?? 0) + 1);
  }
  for (const d of devices) {
    const key = normalizeForSearch(d.name);
    if ((nameFreq.get(key) ?? 0) > 1) {
      const nextIdx = (nameSeenIdx.get(key) ?? 0) + 1;
      nameSeenIdx.set(key, nextIdx);
      const cabSuffix = d.cabinetName ? ` - ${d.cabinetName}` : '';
      const candidate =
        cabSuffix && !normalizeForSearch(d.name).includes(normalizeForSearch(d.cabinetName))
          ? `${d.name}${cabSuffix}`
          : `${d.name} (${nextIdx})`;
      d.name = candidate;
    }
  }

  const kind = inferInstallationKindFromSignals(allSignalStrings, fileName);
  if (!rawDetectedInstName) {
    const fromFile = extractCandidateParkNameFromFileName(fileName);
    if (fromFile) rawDetectedInstName = fromFile;
  }

  const normalizedName = rawDetectedInstName
    ? normalizeCanonicalInstallationName(rawDetectedInstName, kind)
    : '';

  const ctNumbers = new Set<string>();
  let inverterCount = 0;
  let trackerCount = 0;
  for (const cab of cabinetsMap.values()) {
    const ctM = cab.name.match(/\bCT\s*[-_]?(\d+)\b/i);
    if (ctM) ctNumbers.add(ctM[1]);
  }
  for (const dev of devices) {
    const ctM = dev.name.match(/\bCT\s*[-_]?(\d+)\b/i);
    if (ctM) ctNumbers.add(ctM[1]);
    if (dev.role === 'inverter') inverterCount += 1;
    if (dev.role === 'tracker') trackerCount += 1;
  }

  if (devices.length === 0 && networksMap.size === 0 && turbines.length === 0) {
    warnings.push(
      'No se detectaron filas con direcciones IPv4 ni equipos en las pestañas seleccionadas. Prueba a marcar otras pestañas del libro.'
    );
  }

  return {
    sourceFileName: fileName,
    sourceFormat: 'excel',
    analyzedSections,
    installationKind: kind,
    installationName: normalizedName,
    installationCode: buildInstallationAcronym(normalizedName),
    installationLocation: '',
    installationNameDetected: Boolean(normalizedName),
    detectedCtCount: ctNumbers.size > 0 ? ctNumbers.size : undefined,
    detectedInverterCount: inverterCount > 0 ? inverterCount : undefined,
    detectedTrackerCount: trackerCount > 0 ? trackerCount : undefined,
    detectedTurbineCount: turbines.length > 0 ? turbines.length : undefined,
    requiresOcrWarning: false,
    warnings,
    cabinets: Array.from(cabinetsMap.values()),
    networks: Array.from(networksMap.values()),
    devices,
    links: [],
    turbines,
  };
}

function extractNetworksFromSheetRows(
  rows: unknown[][],
  sheetName: string,
  networksMap: Map<string, ExternalDraftNetworkEntry>
): void {
  const cidrRegex = /^(\d{1,3}(?:\.\d{1,3}){3})\s*\/\s*(\d{1,2})$/;

  for (let r = 0; r < rows.length; r += 1) {
    const row = (rows[r] ?? []).map((v) => String(v ?? '').trim());
    let cidrCol = -1;
    let foundIp = '';
    let foundPrefix = 24;

    for (let c = 0; c < row.length; c += 1) {
      const m = row[c].match(cidrRegex);
      if (m && isValidIpv4(m[1])) {
        const p = Number(m[2]);
        if (p >= 8 && p <= 30) {
          // Verificar que no sea una fila de dispositivo individual con IP host (ej. 172.16.172.11) en otra columna
          const ipInt = parseIpv4ToInt(m[1]);
          if (ipInt === null) continue;
          const netSpec = computeNetworkFromIpAndPrefix(ipInt, p);
          if (netSpec.networkAddress === m[1]) {
            cidrCol = c;
            foundIp = m[1];
            foundPrefix = p;
            break;
          }
        }
      }
    }

    if (cidrCol === -1) continue;

    // Evitar duplicar rangos CIDR ya registrados en la misma o anterior hoja
    const canonicalCidr = `${foundIp}/${foundPrefix}`;
    if (networksMap.has(canonicalCidr)) continue;

    let nameCandidate = '';
    let subsystemCandidate = '';
    let gatewayCandidate: string | undefined;
    let vlanCandidate: number | undefined;

    // Buscar texto descriptivo a la izquierda del CIDR
    const leftTexts = row
      .slice(0, cidrCol)
      .filter(
        (val) =>
          val.length >= 2 &&
          !/^\d+$/.test(val) &&
          !isValidIpv4(val) &&
          !/^(apply|si|no|yes)$/i.test(val)
      );
    if (leftTexts.length >= 2) {
      subsystemCandidate = leftTexts[leftTexts.length - 2];
      nameCandidate = leftTexts[leftTexts.length - 1];
    } else if (leftTexts.length === 1) {
      nameCandidate = leftTexts[0];
    } else {
      nameCandidate = `VLAN_${foundIp}`;
    }

    // Buscar Gateway (.1 o .254) y VLAN ID entero (1..4094) a la derecha
    for (let c = cidrCol + 1; c < row.length; c += 1) {
      const val = row[c];
      if (!gatewayCandidate && isValidIpv4(val)) {
        if (val.endsWith('.254') || val.endsWith('.1')) {
          gatewayCandidate = val;
        }
      } else if (
        vlanCandidate === undefined &&
        /^\d{1,4}$/.test(val) &&
        Number(val) >= 1 &&
        Number(val) <= 4094
      ) {
        vlanCandidate = Number(val);
      }
    }

    networksMap.set(canonicalCidr, {
      id: generateId(),
      selected: true,
      name: sanitizeText(nameCandidate),
      subsystem: subsystemCandidate ? sanitizeText(subsystemCandidate) : undefined,
      cidr: canonicalCidr,
      prefixLength: foundPrefix,
      gateway: gatewayCandidate,
      vlanId: vlanCandidate,
      sourceSection: sheetName,
    });
  }
}

interface DetectedEquipmentTableHeader {
  headerRowIdx: number;
  deviceCol: number;
  cabinetCol: number;
  roleCol: number;
  vendorCol: number;
  modelCol: number;
  serialCol: number;
  localIpCol: number;
  localMaskCol: number;
  gatewayCol: number;
  subnetNameCol: number;
  inPortsCol: number;
  outPortsCol: number;
  extAccessCol: number;
  natIpCols: Array<{ ipCol: number; maskCol: number; category: IpCategory; vrfLabel: string }>;
  notesCol: number;
}

function detectEquipmentHeaderRows(rows: unknown[][]): DetectedEquipmentTableHeader[] {
  const foundHeaders: DetectedEquipmentTableHeader[] = [];

  for (let r = 0; r < rows.length; r += 1) {
    const rawRow = (rows[r] ?? []).map((v) => String(v ?? '').trim());
    const normRow = rawRow.map((v) => normalizeForSearch(v));
    if (normRow.filter(Boolean).length < 2) continue;

    let deviceCol = -1;
    let cabinetCol = -1;
    let roleCol = -1;
    let vendorCol = -1;
    let modelCol = -1;
    let serialCol = -1;
    let localIpCol = -1;
    let localMaskCol = -1;
    let gatewayCol = -1;
    let subnetNameCol = -1;
    let inPortsCol = -1;
    let outPortsCol = -1;
    let extAccessCol = -1;
    let notesCol = -1;
    const extraIpCols: number[] = [];
    const extraMaskCols: number[] = [];

    const prevRowNorm =
      r > 0
        ? (rows[r - 1] ?? []).map((v) => normalizeForSearch(String(v ?? '')))
        : [];

    for (let c = 0; c < normRow.length; c += 1) {
      const h = normRow[c];
      if (!h) continue;

      if (
        deviceCol === -1 &&
        /^(device|dispositivo\*?|equipo|nombre equipo|hostname|elemento|activo|rtu|meter)$/.test(
          h.replace(/[*]/g, '').trim()
        )
      ) {
        deviceCol = c;
      } else if (
        cabinetCol === -1 &&
        /\b(location|ubicacion|armario|cabinet|cuadro|rack|bastidor)\b/.test(h)
      ) {
        cabinetCol = c;
      } else if (
        roleCol === -1 &&
        /^\b(tipo|type|rol|role|categoria)\b/.test(h.replace(/[*]/g, '').trim())
      ) {
        roleCol = c;
      } else if (
        vendorCol === -1 &&
        /\b(supplier|proveedor|fabricante|vendor|marca|tecnologo)\b/.test(h)
      ) {
        vendorCol = c;
      } else if (modelCol === -1 && /\b(modelo|model)\b/.test(h)) {
        modelCol = c;
      } else if (
        serialCol === -1 &&
        /\b(serial|serie|s\/n)\b/.test(h)
      ) {
        serialCol = c;
      } else if (
        inPortsCol === -1 &&
        /\b(incoming|puertos entrantes)\b/.test(h)
      ) {
        inPortsCol = c;
      } else if (
        outPortsCol === -1 &&
        /\b(outcoming|outgoing|puertos salientes)\b/.test(h)
      ) {
        outPortsCol = c;
      } else if (
        extAccessCol === -1 &&
        /\b(external access|acceso externo)\b/.test(h)
      ) {
        extAccessCol = c;
      } else if (
        subnetNameCol === -1 &&
        /^(subnet name|nombre subred|vlan name|lan name)$/.test(h)
      ) {
        subnetNameCol = c;
      } else if (
        gatewayCol === -1 &&
        /^(gateway|gw|gw local|puerta de enlace)$/.test(h)
      ) {
        gatewayCol = c;
      } else if (
        /\b(ip equipment|ip local|ip planta|ip rtu|direccion ip local)\b/.test(h)
      ) {
        if (localIpCol === -1) localIpCol = c;
        else extraIpCols.push(c);
      } else if (
        /\b(ip egpe|ip corp|ip nat|ip address|ip|direccion ip)\b/.test(h)
      ) {
        extraIpCols.push(c);
      } else if (/^(subnet|mask|mask local|mascara|lan\/mask)$/.test(h)) {
        if (localMaskCol === -1 && extraIpCols.length === 0) localMaskCol = c;
        else extraMaskCols.push(c);
      } else if (
        notesCol === -1 &&
        /\b(comment|comentario|observaciones|notes|notas)\b/.test(h)
      ) {
        notesCol = c;
      }
    }

    const totalIpCols = (localIpCol !== -1 ? 1 : 0) + extraIpCols.length;
    if (deviceCol === -1 || totalIpCols === 0) continue;

    // Si no había columna llamada explícitamente "IP Local", verificar la primera columna IP
    const natIpCols: DetectedEquipmentTableHeader['natIpCols'] = [];
    for (const ipC of extraIpCols) {
      const h = normRow[ipC];
      const upperGroup = `${prevRowNorm[ipC] ?? ''} ${prevRowNorm[ipC - 1] ?? ''}`;
      const adjacentMask = extraMaskCols.find((mc) => mc === ipC + 1) ?? -1;

      if (
        localIpCol === -1 &&
        !/\b(egpe|corp|nat|exp|tso|telecontrol)\b/.test(`${h} ${upperGroup}`)
      ) {
        localIpCol = ipC;
        if (localMaskCol === -1 && adjacentMask !== -1) {
          localMaskCol = adjacentMask;
        }
      } else {
        const isTso = /\b(tso|lcr|telecontrol)\b/.test(`${h} ${upperGroup}`);
        natIpCols.push({
          ipCol: ipC,
          maskCol: adjacentMask,
          category: isTso ? 'tso_telecontrol' : 'nat_corporate',
          vrfLabel: isTso ? 'TSO' : 'EXP',
        });
      }
    }

    if (localMaskCol === -1 && extraMaskCols.length > 0) {
      const candidateMask = extraMaskCols.find(
        (mc) => !natIpCols.some((n) => n.maskCol === mc)
      );
      if (candidateMask !== undefined) localMaskCol = candidateMask;
    }

    foundHeaders.push({
      headerRowIdx: r,
      deviceCol,
      cabinetCol,
      roleCol,
      vendorCol,
      modelCol,
      serialCol,
      localIpCol,
      localMaskCol,
      gatewayCol,
      subnetNameCol,
      inPortsCol,
      outPortsCol,
      extAccessCol,
      natIpCols,
      notesCol,
    });
  }

  return foundHeaders;
}

function extractDevicesFromSheetRows(
  rows: unknown[][],
  sheetName: string,
  networksMap: Map<string, ExternalDraftNetworkEntry>,
  cabinetsMap: Map<string, ExternalDraftCabinetEntry>,
  devicesOut: ExternalDraftDeviceEntry[],
  warningsOut: string[]
): void {
  const headers = detectEquipmentHeaderRows(rows);
  if (headers.length === 0) return;

  const netByName = new Map<string, ExternalDraftNetworkEntry>();
  for (const n of networksMap.values()) {
    netByName.set(normalizeForSearch(n.name), n);
  }

  let reservedSkipped = 0;

  for (let hIdx = 0; hIdx < headers.length; hIdx += 1) {
    const hdr = headers[hIdx];
    const stopRow =
      hIdx + 1 < headers.length ? headers[hIdx + 1].headerRowIdx : rows.length;

    for (let r = hdr.headerRowIdx + 1; r < stopRow; r += 1) {
      const row = (rows[r] ?? []).map((v) => String(v ?? '').trim());
      if (row.every((c) => !c)) continue;

      const devName = sanitizeText(row[hdr.deviceCol] ?? '');
      if (!devName || /^(device|dispositivo|equipo|nombre)$/i.test(devName)) {
        continue;
      }

      if (/^(reserved|reserva|spare|libre)$/i.test(devName)) {
        reservedSkipped += 1;
        continue;
      }

      const rawLocIp = hdr.localIpCol !== -1 ? row[hdr.localIpCol] ?? '' : '';
      const locIpClean = extractFirstIpv4FromCell(rawLocIp);

      const natIpsExtracted: ExternalDraftIpEntry[] = [];
      for (const natCol of hdr.natIpCols) {
        const rawNat = row[natCol.ipCol] ?? '';
        const natClean = extractFirstIpv4FromCell(rawNat);
        if (natClean && isValidIpv4(natClean)) {
          const rawNatMask =
            natCol.maskCol !== -1 ? row[natCol.maskCol] ?? '' : rawNat;
          const natPrefix = resolvePrefixFromMaskOrSubnetToken(rawNatMask, 26);
          natIpsExtracted.push({
            id: generateId(),
            address: natClean,
            prefixLength: natPrefix,
            maskDisplay: prefixToMaskString(natPrefix),
            category: natCol.category,
            vrfScope: natCol.vrfLabel,
            functionalLabel:
              natCol.category === 'tso_telecontrol' ? 'Telecontrol TSO' : 'NAT / EXP',
          });
        }
      }

      if (!locIpClean && natIpsExtracted.length === 0) {
        continue;
      }

      const cabinetRaw =
        hdr.cabinetCol !== -1 ? sanitizeText(row[hdr.cabinetCol] ?? '') : '';
      if (cabinetRaw) {
        const cabKey = normalizeForSearch(cabinetRaw);
        if (!cabinetsMap.has(cabKey)) {
          cabinetsMap.set(cabKey, {
            id: generateId(),
            selected: true,
            name: cabinetRaw,
            groupType: inferGroupTypeFromName(cabinetRaw),
            sourceSection: sheetName,
          });
        }
      }

      const subnetLabel =
        hdr.subnetNameCol !== -1
          ? sanitizeText(row[hdr.subnetNameCol] ?? '')
          : '';
      const matchedSubnet = subnetLabel
        ? netByName.get(normalizeForSearch(subnetLabel))
        : undefined;

      const ipsForDevice: ExternalDraftIpEntry[] = [];
      if (locIpClean && isValidIpv4(locIpClean)) {
        const rawMaskToken =
          hdr.localMaskCol !== -1 ? row[hdr.localMaskCol] ?? '' : rawLocIp;
        const locPrefix = resolvePrefixFromMaskOrSubnetToken(
          rawMaskToken,
          matchedSubnet?.prefixLength ?? 24
        );
        const rawGw =
          hdr.gatewayCol !== -1 ? extractFirstIpv4FromCell(row[hdr.gatewayCol] ?? '') : '';
        const gwFinal =
          rawGw && isValidIpv4(rawGw)
            ? rawGw
            : matchedSubnet?.gateway;

        ipsForDevice.push({
          id: generateId(),
          address: locIpClean,
          prefixLength: locPrefix,
          maskDisplay: prefixToMaskString(locPrefix),
          gateway: gwFinal,
          category: classifyIpCategoryHeuristic(locIpClean, devName, false, false),
          vlanId: matchedSubnet?.vlanId,
          subnetName: subnetLabel || matchedSubnet?.name,
          functionalLabel: 'Local',
        });
      }

      ipsForDevice.push(...natIpsExtracted);

      const vendorVal =
        hdr.vendorCol !== -1
          ? sanitizeText(row[hdr.vendorCol] ?? '')
          : inferVendorFromText(devName);
      const roleHint =
        hdr.roleCol !== -1 ? sanitizeText(row[hdr.roleCol] ?? '') : '';
      const role = inferDeviceRoleFromText(devName, `${roleHint} ${subnetLabel}`);

      const inPorts =
        hdr.inPortsCol !== -1 ? sanitizeText(row[hdr.inPortsCol] ?? '') : '';
      const outPorts =
        hdr.outPortsCol !== -1 ? sanitizeText(row[hdr.outPortsCol] ?? '') : '';
      const extRaw =
        hdr.extAccessCol !== -1
          ? normalizeForSearch(row[hdr.extAccessCol] ?? '')
          : '';
      const externalAccess =
        extRaw === 'yes' || extRaw === 'si' || extRaw === 'true';
      const notesRaw =
        hdr.notesCol !== -1 ? sanitizeText(row[hdr.notesCol] ?? '') : '';

      devicesOut.push({
        id: generateId(),
        selected: true,
        name: devName,
        role,
        vendor: vendorVal,
        model: hdr.modelCol !== -1 ? sanitizeText(row[hdr.modelCol] ?? '') : '',
        serialNumber:
          hdr.serialCol !== -1 ? sanitizeText(row[hdr.serialCol] ?? '') : '',
        cabinetName: cabinetRaw,
        incomingPorts: inPorts || undefined,
        outgoingPorts: outPorts || undefined,
        externalAccess: extRaw ? externalAccess : undefined,
        ips: ipsForDevice,
        notes: notesRaw,
        sourceSection: sheetName,
        canSplitIndividually: countSplitGroupsForDeviceIps(ipsForDevice) > 1,
      });
    }
  }

  if (reservedSkipped > 0) {
    warningsOut.push(
      `Se omitieron automáticamente ${reservedSkipped} fila(s) marcadas como RESERVED / Reserva en «${sheetName}».`
    );
  }
}

function extractTurbinesFromSheetRows(
  rows: unknown[][],
  turbinesOut: ExternalDraftTurbineEntry[]
): void {
  for (let r = 0; r < rows.length; r += 1) {
    const row = (rows[r] ?? []).map((v) => String(v ?? '').trim());
    const norm = row.map((v) => normalizeForSearch(v));
    const numCol = norm.findIndex((h) =>
      /^(n maquina|no maquina|aerogenerador|wtg|turbina)$/.test(
        h.replace(/[*º°]/g, '').trim()
      )
    );
    if (numCol === -1) continue;
    const techCol = norm.findIndex((h) => /tecnologo|fabricante/.test(h));
    const modelCol = norm.findIndex((h) => /modelo|model/.test(h));
    const plcCol = norm.findIndex((h) => /plc|automata/.test(h));

    for (let rr = r + 1; rr < rows.length; rr += 1) {
      const dRow = (rows[rr] ?? []).map((v) => String(v ?? '').trim());
      const rawNum = dRow[numCol] ?? '';
      const digits = rawNum.match(/(\d{1,3})/);
      if (!digits) continue;
      turbinesOut.push({
        id: generateId(),
        selected: true,
        turbineNumber: Number(digits[1]),
        technologist: techCol !== -1 ? sanitizeText(dRow[techCol] ?? '') : '',
        model: modelCol !== -1 ? sanitizeText(dRow[modelCol] ?? '') : '',
        plcType: plcCol !== -1 ? sanitizeText(dRow[plcCol] ?? '') : '',
        notes: '',
      });
    }
    break;
  }
}

function extractFirstIpv4FromCell(raw: string): string {
  const m = raw.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
  return m && isValidIpv4(m[1]) ? m[1] : '';
}

function extractCandidateParkNameFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  const clean = base
    .replace(
      /\b(plantilla|direccionamiento|esquemadered|esquema_de_red|esquema|red|network|diagram|ip_map|r0\d|v\d+)\b/gi,
      ' '
    )
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length >= 3 ? clean : '';
}

// ============================================================================
// 2. ANALIZADOR ESPACIAL VISIO MODERNO (.VSDX)
// ============================================================================
interface VsdxShapeNode {
  id: string;
  nameU: string;
  x: number;
  y: number;
  w: number;
  h: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  linePattern: string;
  charColor: string;
  text: string;
}

async function parseVisioVsdxArchive(
  fileName: string,
  bytes: Uint8Array,
  chosenPageIds: Set<string>
): Promise<ExternalConversionDraft> {
  const zipEntries = await extractZipEntriesLocal(bytes);
  const decoder = new TextDecoder('utf-8');

  const analyzedSections: string[] = [];
  const allTexts: string[] = [];
  const cabinetsMap = new Map<string, ExternalDraftCabinetEntry>();
  const networksMap = new Map<string, ExternalDraftNetworkEntry>();
  const devices: ExternalDraftDeviceEntry[] = [];
  const links: ExternalDraftLinkEntry[] = [];
  const warnings: string[] = [];

  let detectedTitle = '';

  const pageEntries = Array.from(zipEntries.entries())
    .filter(([k]) => /^visio\/pages\/page\d+\.xml$/i.test(k))
    .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));

  for (const [entryPath, xmlBytes] of pageEntries) {
    const shortId = entryPath.split('/').pop()!;
    if (!chosenPageIds.has(shortId)) continue;
    analyzedSections.push(shortId);

    const xmlStr = decoder.decode(xmlBytes);
    const shapes = extractShapesFromVsdxPageXml(xmlStr);

    const dashedBoxes = shapes.filter(
      (s) =>
        !s.text &&
        s.linePattern !== '' &&
        s.linePattern !== '0' &&
        s.linePattern !== '1' &&
        s.w >= 1.1 &&
        s.h >= 0.9 &&
        (s.x0 > 0.05 || s.y0 > 0.05)
    );

    const cabinetShapeIds = new Set<string>();
    const cabinetZones: Array<{
      name: string;
      x: number;
      y: number;
      box?: { x0: number; y0: number; x1: number; y1: number; area: number };
    }> = [];
    const portLabels: Array<{ port: string; x: number; y: number }> = [];
    let mainSwitchName = '';

    for (const sh of shapes) {
      if (!sh.text || sh.text === '-') continue;
      const lines = sh.text
        .split(/[\n\r\u2028\u2029]+/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) continue;
      const fullOneLine = lines.join(' ');
      allTexts.push(fullOneLine);

      if (isTitleblockNoiseText(fullOneLine)) continue;

      // Detectar nombre de instalación explícito (ej. "PE PEÑA FORCADA" o "PPEE Los Lanches...")
      if (
        !detectedTitle &&
        /^\b(PE|PPEE|PFV|PV|SET)\b\s+.{3,}/i.test(fullOneLine) &&
        !/\b(\d{1,3}\.){3}\d{1,3}\b/.test(fullOneLine)
      ) {
        detectedTitle = fullOneLine;
        continue;
      }

      const isRedLabelInsideDashed =
        /^#(ff0000|e[0-9a-f]0000|c00000)$/i.test(sh.charColor) &&
        !/\b(\d{1,3}\.){3}\d{1,3}\b/.test(fullOneLine) &&
        dashedBoxes.some(
          (db) =>
            sh.x >= db.x0 - 0.15 &&
            sh.x <= db.x1 + 0.15 &&
            sh.y >= db.y0 - 0.15 &&
            sh.y <= db.y1 + 0.15
        );

      if (
        (isRedLabelInsideDashed ||
          /^\b(ARMARIO|SALA|CUADRO|RACK|EDIFICIO|CT\s*\d+)\b/i.test(
            fullOneLine
          )) &&
        !/\b(\d{1,3}\.){3}\d{1,3}\b/.test(fullOneLine)
      ) {
        const cabName = sanitizeText(fullOneLine);
        const cabKey = normalizeForSearch(cabName);
        if (!cabinetsMap.has(cabKey)) {
          cabinetsMap.set(cabKey, {
            id: generateId(),
            selected: true,
            name: cabName,
            groupType: inferGroupTypeFromName(cabName),
            sourceSection: shortId,
          });
        }

        const enclosingBoxes = dashedBoxes
          .filter(
            (db) =>
              sh.x >= db.x0 - 0.15 &&
              sh.x <= db.x1 + 0.15 &&
              sh.y >= db.y0 - 0.15 &&
              sh.y <= db.y1 + 0.15
          )
          .map((db) => ({
            x0: db.x0,
            y0: db.y0,
            x1: db.x1,
            y1: db.y1,
            area: db.w * db.h,
          }))
          .sort((a, b) => a.area - b.area);

        if (sh.id) cabinetShapeIds.add(sh.id);
        cabinetZones.push({
          name: cabName,
          x: sh.x,
          y: sh.y,
          box: enclosingBoxes[0],
        });
        continue;
      }

      // Detectar etiquetas sueltas de boca/puerto (ETH01..ETH24, GE0/0, FO)
      if (/^(?:ETH\s*\d+|GE\d+\/\d+|FA\d+\/\d+)(?:\s+.*)?$/i.test(fullOneLine)) {
        portLabels.push({
          port: lines[0].toUpperCase(),
          x: sh.x,
          y: sh.y,
        });
        continue;
      }
    }

    // 2. Extraer redes/buses y dispositivos con IPs
    const seenDeviceKeys = new Set<string>();

    for (const sh of shapes) {
      if (!sh.text || sh.text === '-') continue;
      const lines = sh.text
        .split(/[\n\r\u2028\u2029]+/)
        .map((l) => l.trim())
        .filter(Boolean);
      const fullOneLine = lines.join(' ');
      if (isTitleblockNoiseText(fullOneLine)) continue;
      if (/^(?:ETH\s*\d+|GE\d+\/\d+)/i.test(fullOneLine)) continue;
      if (
        (sh.id && cabinetShapeIds.has(sh.id)) ||
        (/^\b(ARMARIO|SALA|CUADRO|RACK|EDIFICIO|CT\s*\d+)\b/i.test(fullOneLine) &&
          !/\b(\d{1,3}\.){3}\d{1,3}\b/.test(fullOneLine))
      ) {
        continue;
      }

      const parsedNode = parseDiagramTextBlockIntoEntity(
        lines,
        sh.nameU,
        shortId
      );
      if (!parsedNode) continue;

      if (parsedNode.network) {
        if (!networksMap.has(parsedNode.network.cidr)) {
          networksMap.set(parsedNode.network.cidr, parsedNode.network);
        }
      }

      if (parsedNode.device) {
        const dedupKey = `${normalizeForSearch(parsedNode.device.name)}::${parsedNode.device.ips.map((i) => i.address).join(',')}`;
        if (seenDeviceKeys.has(dedupKey)) continue;
        seenDeviceKeys.add(dedupKey);

        if (!parsedNode.device.cabinetName && cabinetZones.length > 0) {
          const containingZones = cabinetZones
            .filter(
              (cz) =>
                cz.box &&
                sh.x >= cz.box.x0 - 0.12 &&
                sh.x <= cz.box.x1 + 0.12 &&
                sh.y >= cz.box.y0 - 0.12 &&
                sh.y <= cz.box.y1 + 0.12
            )
            .sort((a, b) => a.box!.area - b.box!.area);

          if (containingZones.length > 0) {
            parsedNode.device.cabinetName = containingZones[0].name;
          } else {
            let bestCab = '';
            let bestDist = Infinity;
            for (const cab of cabinetZones) {
              if (cab.box) continue;
              const dist = Math.hypot(sh.x - cab.x, sh.y - cab.y);
              if (dist < bestDist && dist <= 3.8) {
                bestDist = dist;
                bestCab = cab.name;
              }
            }
            parsedNode.device.cabinetName = bestCab;
          }
        }

        if (
          parsedNode.device.role === 'switch' &&
          !mainSwitchName
        ) {
          mainSwitchName = parsedNode.device.name;
        }
        devices.push(parsedNode.device);
      }
    }

    // Ajustar prefijos de IPs según las subredes CIDR detectadas en la misma página
    harmonizeDeviceIpPrefixesWithDetectedNetworks(devices, networksMap);

    // Si hay un Switch central y bocas ETHxx cercanas a dispositivos, proponer enlaces opcionales
    if (mainSwitchName && portLabels.length > 0 && devices.length > 1) {
      const nonMainDevs = devices.filter(
        (d) => d.sourceSection === shortId && d.name !== mainSwitchName
      );
      const usedPorts = new Set<string>();
      for (const dev of nonMainDevs) {
        const matchingPort = portLabels.find(
          (pl) => !usedPorts.has(pl.port)
        );
        if (matchingPort) {
          usedPorts.add(matchingPort.port);
          links.push({
            id: generateId(),
            selected: true,
            sourceDeviceName: mainSwitchName,
            sourcePortLabel: matchingPort.port,
            targetDeviceName: dev.name,
            mediumType: 'ethernet',
            sourceSection: shortId,
          });
        }
      }
    }
  }

  const kind = inferInstallationKindFromSignals(allTexts, fileName);
  const detectedTech = detectTechnologistFromTexts(allTexts);
  const normalizedName = detectedTitle
    ? normalizeCanonicalInstallationName(detectedTitle, kind)
    : '';

  return {
    sourceFileName: fileName,
    sourceFormat: 'visio_vsdx',
    analyzedSections,
    installationKind: kind,
    installationName: normalizedName,
    installationCode: buildInstallationAcronym(normalizedName),
    installationLocation: '',
    installationNameDetected: Boolean(normalizedName),
    detectedTechnologist: detectedTech,
    requiresOcrWarning: false,
    warnings,
    cabinets: Array.from(cabinetsMap.values()),
    networks: Array.from(networksMap.values()),
    devices,
    links,
    turbines: [],
  };
}

function extractShapesFromVsdxPageXml(xmlStr: string): VsdxShapeNode[] {
  const results: VsdxShapeNode[] = [];
  const shapeBlockRx = /<Shape\b([^>]*)>([\s\S]*?)<\/Shape>/gi;
  let match: RegExpExecArray | null;

  while ((match = shapeBlockRx.exec(xmlStr)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const idM = attrs.match(/\bID="([^"]+)"/i);
    const nameUM = attrs.match(/\bNameU="([^"]+)"/i);

    const getCellStr = (cellName: string): string => {
      const cm = body.match(
        new RegExp(`<Cell\\b[^>]*\\bN="${cellName}"[^>]*\\bV="([^"]+)"`, 'i')
      );
      return cm ? cm[1] : '';
    };
    const getCellNum = (cellName: string, fallback = 0): number => {
      const raw = getCellStr(cellName);
      if (!raw) return fallback;
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    };

    const px = getCellNum('PinX', 0);
    const py = getCellNum('PinY', 0);
    const w = getCellNum('Width', 0);
    const h = getCellNum('Height', 0);
    const locPx = getCellNum('LocPinX', w * 0.5);
    const locPy = getCellNum('LocPinY', h * 0.5);
    const linePattern = getCellStr('LinePattern');

    const charSecM = body.match(
      /<Section\b[^>]*\bN="Character"[^>]*>([\s\S]*?)<\/Section>/i
    );
    const charColM = charSecM
      ? charSecM[1].match(/<Cell\b[^>]*\bN="Color"[^>]*\bV="([^"]+)"/i)
      : null;
    const charColor = charColM ? charColM[1] : '';

    const textM = body.match(/<Text\b[^>]*>([\s\S]*?)<\/Text>/i);
    const cleanText = textM
      ? decodeXmlEntities(textM[1].replace(/<[^>]+>/g, '')).trim()
      : '';

    results.push({
      id: idM ? idM[1] : '',
      nameU: nameUM ? nameUM[1] : '',
      x: px,
      y: py,
      w,
      h,
      x0: px - locPx,
      y0: py - locPy,
      x1: px - locPx + w,
      y1: py - locPy + h,
      linePattern,
      charColor,
      text: cleanText,
    });
  }
  return results;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

// ============================================================================
// 3. ANALIZADOR VISIO CLÁSICO BINARIO (.VSD OLE2 + LZSS)
// ============================================================================
function parseVisioLegacyVsdBinary(
  fileName: string,
  bytes: Uint8Array
): ExternalConversionDraft {
  const rawStrings = extractVisioVsdStringsLocal(bytes);
  return buildDraftFromFreeformStrings({
    fileName,
    sourceFormat: 'visio_vsd',
    sectionName: 'Visio (.vsd)',
    rawStrings,
    requiresOcrWarning: false,
    initialWarnings: [],
  });
}

// ============================================================================
// 4. ANALIZADOR PDF VECTORIAL Y ESCANEADO + IMÁGENES (CON AVISO OCR)
// ============================================================================
async function extractPdfTextTokensByPage(
  pdfBytes: Uint8Array
): Promise<Map<number, string[]>> {
  const byPage = new Map<number, string[]>();
  const latin = new TextDecoder('latin1').decode(pdfBytes);

  const streamRx = /<<([\s\S]*?)>>\s*stream\r?\n/g;
  let match: RegExpExecArray | null;
  let streamIdx = 0;

  while ((match = streamRx.exec(latin)) !== null) {
    const dictStr = match[1];
    const dataStart = match.index + match[0].length;
    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    const rawSlice = pdfBytes.subarray(dataStart, endIdx);
    let contentText = '';

    if (/\/FlateDecode\b/.test(dictStr)) {
      const inflated = await inflateZlibStreamLocal(rawSlice);
      if (inflated) {
        contentText = new TextDecoder('latin1').decode(inflated);
      }
    } else if (!/\/DCTDecode|\/JPXDecode|\/Image\b/.test(dictStr)) {
      contentText = new TextDecoder('latin1').decode(rawSlice);
    }

    if (contentText && /\bBT\b/.test(contentText)) {
      streamIdx += 1;
      const tokens = extractTextOperatorsFromPdfContent(contentText);
      if (tokens.length > 0) {
        byPage.set(streamIdx, tokens);
      }
    }
  }

  return byPage;
}

function extractTextOperatorsFromPdfContent(content: string): string[] {
  const tokens: string[] = [];
  const btBlocks = content.match(/BT[\s\S]*?ET/g) ?? [];

  for (const block of btBlocks) {
    const parts: string[] = [];
    const strRx = /\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f]{2,}>/g;
    let m: RegExpExecArray | null;
    while ((m = strRx.exec(block)) !== null) {
      const tok = m[0];
      if (tok.startsWith('(') && tok.endsWith(')')) {
        const inner = tok
          .slice(1, -1)
          .replace(/\\([()\\])/g, '$1')
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, ' ');
        if (inner.trim()) parts.push(inner.trim());
      }
    }
    if (parts.length > 0) {
      const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined.length >= 2) tokens.push(joined);
    }
  }
  return tokens;
}

async function parsePdfDiagramDocument(
  fileName: string,
  bytes: Uint8Array,
  chosenSectionIds: Set<string>,
  requiresOcrWarning: boolean,
  ocrSupplementalText?: string
): Promise<ExternalConversionDraft> {
  const byPage = await extractPdfTextTokensByPage(bytes);
  const selectedTokens: string[] = [];
  const analyzedSections: string[] = [];

  for (const [pageIdx, list] of byPage.entries()) {
    const secId = `pdf-page-${pageIdx}`;
    if (chosenSectionIds.size === 0 || chosenSectionIds.has(secId)) {
      analyzedSections.push(`Página ${pageIdx}`);
      selectedTokens.push(...list);
    }
  }

  if (ocrSupplementalText && ocrSupplementalText.trim()) {
    selectedTokens.push(
      ...ocrSupplementalText
        .split(/[\r\n]+/)
        .map((l) => l.trim())
        .filter(Boolean)
    );
  }

  const warnings: string[] = [];
  if (requiresOcrWarning) {
    warnings.push(OCR_WARNING_MESSAGE);
  }

  return buildDraftFromFreeformStrings({
    fileName,
    sourceFormat: 'pdf',
    sectionName: analyzedSections.join(', ') || 'PDF',
    rawStrings: selectedTokens,
    requiresOcrWarning,
    initialWarnings: warnings,
  });
}

function parseImageDiagramDocument(
  fileName: string,
  bytes: Uint8Array,
  ocrSupplementalText?: string
): ExternalConversionDraft {
  const warnings = [OCR_WARNING_MESSAGE];
  const rawStrings: string[] = [];

  // Extraer metadatos XMP/EXIF/OCR incrustados si la imagen los trae + texto OCR asistido
  const latin = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  for (const m of latin.matchAll(
    /(?:(?:ARMARIO|SWITCH|ROUTER|FIREWALL|SERVIDOR|VISOR|UCS|RTU|N-?PORT|VLAN)[\w\s.:/-]{2,60}|\b(?:\d{1,3}\.){3}\d{1,3}(?:\/\d{1,2})?\b)/gi
  )) {
    rawStrings.push(m[0].trim());
  }

  if (ocrSupplementalText && ocrSupplementalText.trim()) {
    rawStrings.push(
      ...ocrSupplementalText
        .split(/[\r\n]+/)
        .map((l) => l.trim())
        .filter(Boolean)
    );
  }

  return buildDraftFromFreeformStrings({
    fileName,
    sourceFormat: 'image',
    sectionName: 'Imagen (OCR)',
    rawStrings,
    requiresOcrWarning: true,
    initialWarnings: warnings,
  });
}

// ============================================================================
// MOTOR COMÚN PARA SECUENCIAS DE TEXTO DE PLANOS (.VSD, .PDF E IMAGEN OCR)
// ============================================================================
function buildDraftFromFreeformStrings(params: {
  fileName: string;
  sourceFormat: ExternalSourceFormat;
  sectionName: string;
  rawStrings: string[];
  requiresOcrWarning: boolean;
  initialWarnings: string[];
}): ExternalConversionDraft {
  const {
    fileName,
    sourceFormat,
    sectionName,
    rawStrings,
    requiresOcrWarning,
    initialWarnings,
  } = params;

  const cleanedStrings = rawStrings
    .map((s) =>
      s
        // Limpiar sufijos sueltos de 1 letra al final de chunks binarios VSD (ej. "Firewall 10.205.33.7 k")
        .replace(/(\d)\s+[a-zA-Z,(]$/g, '$1')
        .trim()
    )
    .filter((s) => s.length >= 2 && !isStencilCatalogNoise(s));

  const cabinetsMap = new Map<string, ExternalDraftCabinetEntry>();
  const networksMap = new Map<string, ExternalDraftNetworkEntry>();
  const devicesByNormName = new Map<string, ExternalDraftDeviceEntry>();
  let detectedTitle = '';
  let detectedLocation = '';

  const registerDeviceOrMergeIps = (entry: ExternalDraftDeviceEntry) => {
    const normKey = normalizeDeviceMergeKey(entry.name);
    const existing = devicesByNormName.get(normKey);
    if (!existing) {
      entry.canSplitIndividually = countSplitGroupsForDeviceIps(entry.ips) > 1;
      devicesByNormName.set(normKey, entry);
      return;
    }
    for (const newIp of entry.ips) {
      if (!existing.ips.some((i) => i.address === newIp.address)) {
        existing.ips.push(newIp);
      }
    }
    if (!existing.cabinetName && entry.cabinetName) {
      existing.cabinetName = entry.cabinetName;
    }
    if (!existing.vendor && entry.vendor) {
      existing.vendor = entry.vendor;
    }
    existing.canSplitIndividually =
      countSplitGroupsForDeviceIps(existing.ips) > 1;
  };

  // Paso A: Detectar secuencias tabulares consecutivas [NombreEquipo, IP1, (IP2?)] como la tabla de Saso Plano en .vsd
  let i = 0;
  while (i < cleanedStrings.length) {
    const cur = cleanedStrings[i];

    // Título con P.E. / PE / PFV / SET
    if (
      !detectedTitle &&
      (/\b(?:P\.?\s*E\.?|PFV|SET)\b/i.test(cur) ||
        /^ESP\s*-\s*[A-Za-z]/i.test(cur)) &&
      !/\b(\d{1,3}\.){3}\d{1,3}\b/.test(cur)
    ) {
      const locM = cur.match(/P\.?E\.?\s+([A-ZÁÉÍÓÚÑa-záéíóúñ,\s]+)$/);
      if (locM) {
        detectedLocation = sanitizeText(locM[1].replace(/[,\.]+$/, ''));
      }
      detectedTitle = cur.replace(/^ESP\s*-\s*/i, 'PE ').trim();
    }

    // Armarios explícitos
    if (
      /^\b(ARMARIO|SALA|CUADRO)\b/i.test(cur) &&
      !/\b(\d{1,3}\.){3}\d{1,3}\b/.test(cur)
    ) {
      const cabKey = normalizeForSearch(cur);
      if (!cabinetsMap.has(cabKey)) {
        cabinetsMap.set(cabKey, {
          id: generateId(),
          selected: true,
          name: sanitizeText(cur),
          groupType: inferGroupTypeFromName(cur),
          sourceSection: sectionName,
        });
      }
      i += 1;
      continue;
    }

    // Si `cur` contiene texto + IP(s) o CIDR en el mismo bloque (ej. "VLAN ENEL 10.205.33.0/28" o "Router 2911 10.205.33.1")
    const inlineParsed = parseDiagramTextBlockIntoEntity(
      cur.split(/[\n\r]+/),
      '',
      sectionName
    );
    if (inlineParsed) {
      if (inlineParsed.network && !networksMap.has(inlineParsed.network.cidr)) {
        networksMap.set(inlineParsed.network.cidr, inlineParsed.network);
      }
      if (inlineParsed.device) {
        registerDeviceOrMergeIps(inlineParsed.device);
      }
      i += 1;
      continue;
    }

    if (/^(router\s+vsat|red\s+aeros)$/i.test(cur)) {
      registerDeviceOrMergeIps({
        id: generateId(),
        selected: true,
        name: sanitizeText(cur),
        role: inferDeviceRoleFromText(cur),
        vendor: inferVendorFromText(cur),
        model: '',
        serialNumber: '',
        cabinetName: '',
        ips: [],
        notes: '',
        sourceSection: sectionName,
        canSplitIndividually: false,
      });
      i += 1;
      continue;
    }

    // Si `cur` es un nombre de equipo puro seguido inmediatamente de 1 o 2 celdas IP puras (tabla embebida)
    if (
      isPlausibleStandaloneDeviceLabel(cur) &&
      i + 1 < cleanedStrings.length &&
      isValidIpv4(cleanedStrings[i + 1])
    ) {
      const ip1 = cleanedStrings[i + 1];
      const ips: ExternalDraftIpEntry[] = [
        {
          id: generateId(),
          address: ip1,
          prefixLength: 24,
          maskDisplay: '255.255.255.0',
          category: classifyIpCategoryHeuristic(ip1, cur),
          functionalLabel: ip1.startsWith('10.205.') ? 'IP CORP / EGPE' : 'IP Local',
        },
      ];
      let step = 2;
      if (
        i + 2 < cleanedStrings.length &&
        isValidIpv4(cleanedStrings[i + 2])
      ) {
        const ip2 = cleanedStrings[i + 2];
        ips.push({
          id: generateId(),
          address: ip2,
          prefixLength: 24,
          maskDisplay: '255.255.255.0',
          category: classifyIpCategoryHeuristic(ip2, cur),
          functionalLabel: ip2.startsWith('10.205.') ? 'IP CORP / EGPE' : 'IP Local',
        });
        step = 3;
      }

      registerDeviceOrMergeIps({
        id: generateId(),
        selected: true,
        name: sanitizeText(cur),
        role: inferDeviceRoleFromText(cur),
        vendor: inferVendorFromText(cur),
        model: '',
        serialNumber: '',
        cabinetName: '',
        ips,
        notes: '',
        sourceSection: sectionName,
        canSplitIndividually: ips.length > 1,
      });
      i += step;
      continue;
    }

    i += 1;
  }

  const devices = Array.from(devicesByNormName.values());
  harmonizeDeviceIpPrefixesWithDetectedNetworks(devices, networksMap);

  const kind = inferInstallationKindFromSignals(cleanedStrings, fileName);
  if (!detectedTitle) {
    detectedTitle = extractCandidateParkNameFromFileName(fileName);
  }
  const normalizedName = detectedTitle
    ? normalizeCanonicalInstallationName(detectedTitle, kind)
    : '';

  return {
    sourceFileName: fileName,
    sourceFormat,
    analyzedSections: [sectionName],
    installationKind: kind,
    installationName: normalizedName,
    installationCode: buildInstallationAcronym(normalizedName),
    installationLocation: detectedLocation,
    installationNameDetected: Boolean(normalizedName),
    detectedTechnologist: detectTechnologistFromTexts(cleanedStrings),
    requiresOcrWarning,
    warnings: initialWarnings,
    cabinets: Array.from(cabinetsMap.values()),
    networks: Array.from(networksMap.values()),
    devices,
    links: [],
    turbines: [],
  };
}

function parseDiagramTextBlockIntoEntity(
  lines: string[],
  shapeNameU: string,
  sectionName: string
): {
  device?: ExternalDraftDeviceEntry;
  network?: ExternalDraftNetworkEntry;
} | null {
  const cleanLines = lines.map((l) => l.trim()).filter(Boolean);
  if (cleanLines.length === 0) return null;
  const fullText = cleanLines.join(' ');

  // 1. Verificar si es un Bus VLAN / Subred o Switch con barra CIDR (ej. "VLAN ENEL 10.205.33.0/28" o "SWITCH PEÑA FORCADA 10.205.19.64 /28")
  const cidrMatch = fullText.match(
    /\b(\d{1,3}(?:\.\d{1,3}){3})\s*\/\s*(\d{1,2})\b/
  );
  if (cidrMatch && isValidIpv4(cidrMatch[1])) {
    const ipAddr = cidrMatch[1];
    const prefix = Number(cidrMatch[2]);
    const ipInt = parseIpv4ToInt(ipAddr);
    if (prefix >= 8 && prefix <= 30 && ipInt !== null) {
      const spec = computeNetworkFromIpAndPrefix(ipInt, prefix);
      const labelPart = sanitizeText(
        fullText.replace(cidrMatch[0], '').replace(/\s+/g, ' ')
      );
      const canonicalCidr = `${spec.networkAddress}/${prefix}`;
      const network: ExternalDraftNetworkEntry = {
        id: generateId(),
        selected: true,
        name: labelPart || `VLAN_${spec.networkAddress}`,
        cidr: canonicalCidr,
        prefixLength: prefix,
        sourceSection: sectionName,
      };

      // Si el texto empieza por SWITCH y la IP es de host (o incluso si es el bus del Switch central), crear también el dispositivo Switch
      if (/\b(switch|sw)\b/i.test(labelPart)) {
        const isHostIp =
          ipAddr !== spec.networkAddress && ipAddr !== spec.broadcastAddress;
        const devIps: ExternalDraftIpEntry[] = isHostIp
          ? [
              {
                id: generateId(),
                address: ipAddr,
                prefixLength: prefix,
                maskDisplay: spec.subnetMask,
                category: classifyIpCategoryHeuristic(ipAddr, labelPart),
                subnetName: network.name,
              },
            ]
          : [];
        return {
          network,
          device: {
            id: generateId(),
            selected: true,
            name: labelPart,
            role: 'switch',
            vendor: inferVendorFromText(labelPart),
            model: '',
            serialNumber: '',
            cabinetName: '',
            ips: devIps,
            notes: !isHostIp ? `Segmento principal ${canonicalCidr}` : '',
            sourceSection: sectionName,
            canSplitIndividually: false,
          },
        };
      }

      return { network };
    }
  }

  // 2. Extraer todas las direcciones IPv4 presentes en el bloque (soporta bloques multi-IP como RTU Isotrol o Servidor V4)
  const ipEntries: ExternalDraftIpEntry[] = [];
  const nonIpTitleParts: string[] = [];
  let lastFunctionalTag = '';

  for (const line of cleanLines) {
    if (/^[-_=]{3,}$/.test(line)) continue;
    const ipsInLine = Array.from(
      line.matchAll(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g)
    )
      .map((m) => m[1])
      .filter((ip) => isValidIpv4(ip));

    if (ipsInLine.length === 0) {
      nonIpTitleParts.push(line);
      continue;
    }

    const prefixTag = sanitizeText(
      line
        .replace(/Dcom:\/\//i, '')
        .replace(/\/[A-Za-z0-9._-]+/g, '')
        .replace(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g, '')
        .replace(/[:=-]+$/g, '')
        .trim()
    );
    if (prefixTag) {
      lastFunctionalTag = prefixTag;
    }

    for (const ip of ipsInLine) {
      if (ipEntries.some((e) => e.address === ip)) continue;
      ipEntries.push({
        id: generateId(),
        address: ip,
        prefixLength: 24,
        maskDisplay: '255.255.255.0',
        category: classifyIpCategoryHeuristic(ip, lastFunctionalTag),
        functionalLabel: lastFunctionalTag || undefined,
      });
    }
  }

  if (ipEntries.length === 0) {
    return null;
  }

  let deviceName = sanitizeText(nonIpTitleParts.join(' '));
  if (!deviceName) {
    // Caso en una sola línea: "Router 2911 10.205.33.1" o "VISOR PARQUE 172.16.0.7"
    const firstLineStripped = sanitizeText(
      cleanLines[0]
        .replace(/Dcom:\/\/[^\s]+/gi, '')
        .replace(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g, '')
        .replace(/[:=-]+$/g, '')
        .trim()
    );
    deviceName = firstLineStripped || `Equipo ${ipEntries[0].address}`;
  }

  // Solo si NO había línea propia de título (ej. etiqueta auxiliar "Hyper-V: 10.223.78.1 Core: 10.223.78.10" con varias IPs etiquetadas en el mismo bloque), nombrarlo Servidor V4
  if (
    nonIpTitleParts.length === 0 &&
    ipEntries.length >= 2 &&
    /^(hyper-?v|core|mv core)$/i.test(deviceName)
  ) {
    deviceName = 'Servidor V4';
  }

  const role = inferDeviceRoleFromText(deviceName, shapeNameU);
  return {
    device: {
      id: generateId(),
      selected: true,
      name: deviceName,
      role,
      vendor: inferVendorFromText(`${deviceName} ${fullText}`),
      model: '',
      serialNumber: '',
      cabinetName: '',
      ips: ipEntries,
      notes: '',
      sourceSection: sectionName,
      canSplitIndividually: countSplitGroupsForDeviceIps(ipEntries) > 1,
    },
  };
}

function harmonizeDeviceIpPrefixesWithDetectedNetworks(
  devices: ExternalDraftDeviceEntry[],
  networksMap: Map<string, ExternalDraftNetworkEntry>
): void {
  const parsedNets = Array.from(networksMap.values()).flatMap((n) => {
    const [addr] = n.cidr.split('/');
    const addrInt = parseIpv4ToInt(addr);
    if (addrInt === null) return [];
    const spec = computeNetworkFromIpAndPrefix(addrInt, n.prefixLength);
    return [{ entry: n, spec }];
  });

  for (const dev of devices) {
    for (const ip of dev.ips) {
      const ipInt = parseIpv4ToInt(ip.address);
      if (ipInt === null) continue;
      for (const { entry, spec } of parsedNets) {
        if (ipInt >= spec.networkInt && ipInt <= spec.broadcastInt) {
          ip.prefixLength = entry.prefixLength;
          ip.maskDisplay = spec.subnetMask;
          if (!ip.subnetName) ip.subnetName = entry.name;
          if (!ip.gateway && entry.gateway) ip.gateway = entry.gateway;
          break;
        }
      }
    }
  }
}

function isTitleblockNoiseText(text: string): boolean {
  const t = text.trim();
  if (!t || t.length <= 1) return true;
  if (/^\d+\.\d+$/.test(t)) return true;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) return true;
  return TITLEBLOCK_NOISE_PATTERNS.some((rx) => rx.test(t));
}

function isStencilCatalogNoise(text: string): boolean {
  if (text.includes(',') && /periférico|peripheral|dispositivo,red/i.test(text)) {
    return true;
  }
  if (/^(Ethernet|Servidor|Router|Switch|Firewall)\.\d+$/i.test(text)) {
    return true;
  }
  if (/^(Dynamic connector|Conector din|Curve connect|Workgroup switch|Servidor en blanco)/i.test(text)) {
    return true;
  }
  return isTitleblockNoiseText(text);
}

function isPlausibleStandaloneDeviceLabel(text: string): boolean {
  if (isValidIpv4(text) || isStencilCatalogNoise(text)) return false;
  if (/^(equipo|ip egpe|ip local|ip corp|hoja1)$/i.test(text.trim())) {
    return false;
  }
  return /[A-Za-z]{2,}/.test(text) && text.length <= 48;
}

function normalizeDeviceMergeKey(name: string): string {
  const n = normalizeForSearch(name)
    .replace(/\b(esp)\b/g, '')
    .replace(/[-_]+/g, '')
    .replace(/\s+/g, '')
    .trim();
  if (/^switch/.test(n) && (n === 'switch' || n === 'switch2960')) {
    return 'switch_principal_planta';
  }
  return n;
}

function detectTechnologistFromTexts(texts: string[]): string | undefined {
  const joined = normalizeForSearch(texts.join(' '));
  for (const tech of WIND_TECHNOLOGISTS) {
    if (
      new RegExp(`\\b${normalizeForSearch(tech)}\\b`, 'i').test(joined)
    ) {
      return tech;
    }
  }
  return undefined;
}

// ============================================================================
// SEPARACIÓN INDIVIDUAL POR EQUIPO DE NODOS MULTI-IP (REQUISITO PUNTO 2)
// ============================================================================
function countSplitGroupsForDeviceIps(ips: ExternalDraftIpEntry[]): number {
  if (ips.length <= 1) return 1;
  const distinctRoles = new Set<string>();
  for (const ip of ips) {
    const tag = normalizeForSearch(ip.functionalLabel ?? '');
    if (tag && !/^(local|nat \/ exp|ip local|ip corp \/ egpe)$/.test(tag)) {
      distinctRoles.add(tag);
    } else {
      distinctRoles.add(`${ip.category}:${ip.address}`);
    }
  }
  // Si solo tiene 1 IP Local + 1 IP Corp NAT del mismo equipo (pareja estándar de Plantilla de Red), cuenta como 1 salvo que haya más de 1 IP de la misma categoría o etiquetas funcionales distintas (Física / MV Core / iRMC)
  const localCount = ips.filter((i) => i.category === 'local').length;
  const corpCount = ips.filter(
    (i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
  ).length;
  const mgmtCount = ips.filter((i) => i.category === 'management').length;
  const hasSubRoleLabels = ips.some((i) =>
    /\b(fisica|core|tomcat|irmc|idrac|ilo|hyper)\b/i.test(
      normalizeForSearch(i.functionalLabel ?? '')
    )
  );
  if (hasSubRoleLabels || mgmtCount > 0 || localCount > 1 || corpCount > 1) {
    return Math.max(2, distinctRoles.size);
  }
  return 1;
}

/**
 * Desglosa DE FORMA INDIVIDUAL únicamente el dispositivo indicado (`deviceDraftId`)
 * en equipos independientes según sus etiquetas funcionales (ej. Física, MV Core, iRMC)
 * o sus direcciones IP adicionales, dejando intactos todos los demás equipos del borrador.
 */
export function splitDraftDeviceIpsIndividually(
  draft: ExternalConversionDraft,
  deviceDraftId: string
): ExternalConversionDraft {
  const idx = draft.devices.findIndex((d) => d.id === deviceDraftId);
  if (idx === -1) return draft;

  const target = draft.devices[idx];
  if (target.ips.length <= 1) return draft;

  // Agrupar IPs por sub-rol funcional si existe (ej. Física: 10.205.19.78 + 10.223.78.1 van juntas en "RTU Isotrol - Física", MV Core en "RTU Isotrol - MV Core", iRMC en "RTU Isotrol - iRMC")
  const buckets = new Map<string, ExternalDraftIpEntry[]>();
  const hasNamedFunctionalTags = target.ips.some((ip) =>
    /\b(fisica|core|tomcat|irmc|idrac|ilo|hyper)\b/i.test(
      normalizeForSearch(ip.functionalLabel ?? '')
    )
  );

  if (hasNamedFunctionalTags) {
    for (const ip of target.ips) {
      const rawTag = sanitizeText(ip.functionalLabel ?? '') || 'Principal';
      const normTag = normalizeForSearch(rawTag);
      const canonicalBucket = /irmc|idrac|ilo/.test(normTag)
        ? 'iRMC'
        : /tomcat/.test(normTag)
          ? 'MV Tomcat'
          : /core/.test(normTag)
            ? 'MV Core'
            : /hyper/.test(normTag)
              ? 'Hyper-V'
              : /fisica/.test(normTag)
                ? 'Física'
                : rawTag;
      const list = buckets.get(canonicalBucket) ?? [];
      list.push(ip);
      buckets.set(canonicalBucket, list);
    }
  }

  const splitDevices: ExternalDraftDeviceEntry[] = [];

  if (buckets.size > 1) {
    for (const [subLabel, groupIps] of buckets.entries()) {
      const subName = `${target.name} (${subLabel})`;
      splitDevices.push({
        ...target,
        id: generateId(),
        name: subName,
        role: inferDeviceRoleFromText(subLabel, target.name),
        ips: groupIps.map((ip) => ({ ...ip, id: generateId() })),
        canSplitIndividually: groupIps.length > 2,
      });
    }
  } else {
    // Separar cada IP en su propio equipo independiente
    target.ips.forEach((ip, ipIdx) => {
      const suffix = ip.functionalLabel
        ? `${ip.functionalLabel} ${ip.address}`
        : `IP ${ipIdx + 1}`;
      splitDevices.push({
        ...target,
        id: generateId(),
        name: `${target.name} (${suffix})`,
        role: inferDeviceRoleFromText(
          ip.functionalLabel ?? '',
          target.name
        ),
        ips: [{ ...ip, id: generateId() }],
        canSplitIndividually: false,
      });
    });
  }

  const nextDevices = [
    ...draft.devices.slice(0, idx),
    ...splitDevices,
    ...draft.devices.slice(idx + 1),
  ];

  return {
    ...draft,
    devices: nextDevices,
  };
}

/**
 * Une dos o más filas seleccionadas del borrador en un único dispositivo multi-IP.
 */
export function mergeDraftDevicesIntoOne(
  draft: ExternalConversionDraft,
  deviceIdsToMerge: string[]
): ExternalConversionDraft {
  if (deviceIdsToMerge.length < 2) return draft;
  const idSet = new Set(deviceIdsToMerge);
  const selectedRows = draft.devices.filter((d) => idSet.has(d.id));
  if (selectedRows.length < 2) return draft;

  const primary = selectedRows[0];
  const mergedIps: ExternalDraftIpEntry[] = [];
  for (const row of selectedRows) {
    for (const ip of row.ips) {
      if (!mergedIps.some((existing) => existing.address === ip.address)) {
        mergedIps.push({ ...ip });
      }
    }
  }

  const mergedDevice: ExternalDraftDeviceEntry = {
    ...primary,
    ips: mergedIps,
    canSplitIndividually: mergedIps.length > 1,
  };

  let inserted = false;
  const nextDevices: ExternalDraftDeviceEntry[] = [];
  for (const dev of draft.devices) {
    if (idSet.has(dev.id)) {
      if (!inserted) {
        nextDevices.push(mergedDevice);
        inserted = true;
      }
    } else {
      nextDevices.push(dev);
    }
  }

  return {
    ...draft,
    devices: nextDevices,
  };
}


export function transferDraftDeviceIpsToAnotherDevice(
  draft: ExternalConversionDraft,
  sourceDeviceId: string,
  targetDeviceId: string
): ExternalConversionDraft {
  if (!sourceDeviceId || !targetDeviceId || sourceDeviceId === targetDeviceId) {
    return draft;
  }
  const src = draft.devices.find((d) => d.id === sourceDeviceId);
  const dst = draft.devices.find((d) => d.id === targetDeviceId);
  if (!src || !dst) return draft;

  const mergedIps: ExternalDraftIpEntry[] = [...dst.ips];
  for (const ip of src.ips) {
    if (
      ip.address.trim() &&
      !mergedIps.some((existing) => existing.address === ip.address)
    ) {
      mergedIps.push({
        ...ip,
        id: generateId(),
        functionalLabel: ip.functionalLabel || src.name,
      });
    }
  }

  const nextDevices = draft.devices
    .filter((d) => d.id !== sourceDeviceId)
    .map((d) =>
      d.id === targetDeviceId
        ? {
            ...d,
            ips: mergedIps,
            canSplitIndividually: mergedIps.length > 1,
          }
        : d.unifyIntoDeviceId === sourceDeviceId
          ? { ...d, unifyIntoDeviceId: targetDeviceId }
          : d
    );

  return {
    ...draft,
    devices: nextDevices,
  };
}
