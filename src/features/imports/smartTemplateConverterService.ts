import ExcelJS from 'exceljs';
import {
  computeNetworkFromIpAndPrefix,
  parseIpv4ToInt,
} from '../../domain/ipv4/ipv4Engine';
import {
  DEFAULT_AUX_TABLE_COLUMNS,
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEVICE_ROLE_LABELS,
  INSTALLATION_TYPE_LABELS,
  SELECTABLE_DEVICE_ROLES,
  WIND_TECHNOLOGISTS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type {
  Connection,
  Device,
  Diagram,
  Group,
  Installation,
  IpAddress,
  Network,
  NetworkInterface,
  WindTurbine,
} from '../../domain/models/entities';
import { db, type PSPnetDatabase } from '../../storage/db';
import { appActionUndoService } from '../../storage/appActionUndoService';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from '../../storage/repositories/versioningHelper';
import {
  formatCanonicalTurbineCode,
  syncInstallationToWindTurbines,
} from '../../storage/repositories/windFarmSyncHelper';
import { generateId, nowIso } from '../../utils/id';
import { triggerBinaryDownload } from '../../utils/localZipArchive';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';
import type { ExternalConversionDraft } from './externalDiagramParser';
import { normalizeCanonicalInstallationName } from './externalDiagramParser';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function styleSmartTemplateHeader(
  ws: ExcelJS.Worksheet,
  colCount: number
): void {
  ws.properties.tabColor = { argb: 'FF0284C7' };
  const headerRow = ws.getRow(1);
  headerRow.height = 26;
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

function getOfficialRoleLabel(role: DeviceRole | string): string {
  return role in DEVICE_ROLE_LABELS
    ? DEVICE_ROLE_LABELS[role as DeviceRole]
    : DEVICE_ROLE_LABELS.other;
}

function buildSafeFileSlug(raw: string): string {
  const clean = sanitizeText(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'Parque';
}

/**
 * 1. Genera el archivo oficial `Plantilla_Red_<Instalacion>.xlsx` relleno con todos los dispositivos,
 * armarios y direcciones IP del borrador, con las mismas 13 columnas y desplegables `_Catalogos`
 * que el importador oficial de Plantillas Inteligentes de PSPnet Manager.
 */
export async function buildFilledNetworkTemplateFromDraft(
  draft: ExternalConversionDraft
): Promise<{ fileName: string; bytes: Uint8Array; rowsCount: number }> {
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
    { header: headers[0], key: 'deviceName', width: 26 },
    { header: headers[1], key: 'roleLabel', width: 34 },
    { header: headers[2], key: 'vendor', width: 16 },
    { header: headers[3], key: 'model', width: 16 },
    { header: headers[4], key: 'serialNumber', width: 16 },
    { header: headers[5], key: 'cabinet', width: 24 },
    { header: headers[6], key: 'ipCorp', width: 16 },
    { header: headers[7], key: 'maskCorp', width: 16 },
    { header: headers[8], key: 'gwCorp', width: 16 },
    { header: headers[9], key: 'ipLocal', width: 16 },
    { header: headers[10], key: 'maskLocal', width: 16 },
    { header: headers[11], key: 'gwLocal', width: 16 },
    { header: headers[12], key: 'notes', width: 34 },
  ];
  styleSmartTemplateHeader(ws, headers.length);

  const wsCat = wb.addWorksheet('_Catalogos');
  wsCat.state = 'veryHidden';
  const roleOptions = SELECTABLE_DEVICE_ROLES.map(
    (r) => DEVICE_ROLE_LABELS[r]
  ).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  roleOptions.forEach((lbl, idx) => {
    wsCat.getCell(idx + 1, 1).value = lbl;
  });

  const activeDevices = draft.devices.filter((d) => d.selected);
  let rowsCount = 0;

  for (const dev of activeDevices) {
    const corpIps = dev.ips.filter(
      (i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
    );
    const localIps = dev.ips.filter(
      (i) =>
        i.category === 'local' ||
        i.category === 'management' ||
        i.category === 'additional'
    );

    const primaryCorp = corpIps[0];
    const primaryLocal = localIps[0];

    const extraNotesParts: string[] = [];
    if (dev.notes) extraNotesParts.push(dev.notes);
    if (dev.incomingPorts) {
      extraNotesParts.push(`Puertos IN: ${dev.incomingPorts}`);
    }
    if (dev.outgoingPorts) {
      extraNotesParts.push(`Puertos OUT: ${dev.outgoingPorts}`);
    }
    // Si el usuario decidió conservar un servidor multi-IP sin separar, documentamos sus IPs secundarias en Observaciones para no perder ninguna referencia en el Excel
    const extraIps = [
      ...corpIps.slice(1),
      ...localIps.slice(1),
    ];
    if (extraIps.length > 0) {
      const formattedExtras = extraIps
        .map((ip) =>
          ip.functionalLabel
            ? `${ip.functionalLabel}: ${ip.address}/${ip.prefixLength}`
            : `${ip.address}/${ip.prefixLength}`
        )
        .join(' · ');
      extraNotesParts.push(`IPs adicionales: ${formattedExtras}`);
    }

    ws.addRow({
      deviceName: dev.name,
      roleLabel: getOfficialRoleLabel(dev.role),
      vendor: dev.vendor || '',
      model: dev.model || '',
      serialNumber: dev.serialNumber || '',
      cabinet: dev.cabinetName || '',
      ipCorp: primaryCorp ? primaryCorp.address : '',
      maskCorp: primaryCorp ? primaryCorp.maskDisplay : '',
      gwCorp: primaryCorp?.gateway ?? '',
      ipLocal: primaryLocal ? primaryLocal.address : '',
      maskLocal: primaryLocal ? primaryLocal.maskDisplay : '',
      gwLocal: primaryLocal?.gateway ?? '',
      notes: extraNotesParts.join(' | '),
    });
    rowsCount += 1;
  }

  const maxValidationRow = Math.max(300, rowsCount + 50);
  for (let r = 2; r <= maxValidationRow; r += 1) {
    ws.getCell(r, 2).dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [`=_Catalogos!$A$1:$A$${roleOptions.length}`],
    };
  }

  const slug = buildSafeFileSlug(
    draft.installationName || draft.sourceFileName.replace(/\.[^.]+$/, '')
  );
  const fileName = `Plantilla_Red_${slug}.xlsx`;
  const ab = await wb.xlsx.writeBuffer();
  return {
    fileName,
    bytes: new Uint8Array(ab),
    rowsCount,
  };
}

/**
 * 2. Genera el archivo oficial `Plantilla_Instalaciones_<Eolica|Solar_FV|SET>_<Slug>.xlsx`
 * relleno con el nombre normalizado (`PE ...`, `PFV ...` o `SET ...`), siglas y parámetros detectados.
 */
export async function buildFilledInstallationTemplateFromDraft(
  draft: ExternalConversionDraft
): Promise<{ fileName: string; bytes: Uint8Array }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';

  const kind = draft.installationKind;
  const canonicalName = normalizeCanonicalInstallationName(
    draft.installationName || 'Nueva Instalacion',
    kind
  );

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
      { header: headers[0], key: 'name', width: 28 },
      { header: headers[1], key: 'code', width: 12 },
      { header: headers[2], key: 'nomMw', width: 14 },
      { header: headers[3], key: 'relMw', width: 14 },
      { header: headers[4], key: 'loc', width: 22 },
      { header: headers[5], key: 'aeros', width: 13 },
      { header: headers[6], key: 'tech', width: 24 },
      { header: headers[7], key: 'aviM', width: 18 },
      { header: headers[8], key: 'aviA', width: 18 },
      { header: headers[9], key: 'chiro', width: 18 },
      { header: headers[10], key: 'notes', width: 32 },
    ];
    styleSmartTemplateHeader(ws, headers.length);

    const techList = [...WIND_TECHNOLOGISTS].sort((a, b) =>
      a.localeCompare(b, 'es')
    );
    techList.forEach((t, idx) => {
      wsCat.getCell(idx + 1, 1).value = t;
    });

    ws.addRow({
      name: canonicalName,
      code: draft.installationCode || '',
      nomMw: draft.nominalPowerMw ?? '',
      relMw: draft.releasedPowerMw ?? '',
      loc: draft.installationLocation || '',
      aeros:
        draft.detectedTurbineCount ??
        (draft.turbines.filter((t) => t.selected).length || 1),
      tech: draft.detectedTechnologist || techList[0],
      aviM: '',
      aviA: '',
      chiro: '',
      notes: `Generada desde ${draft.sourceFileName}`,
    });

    for (let r = 2; r <= 120; r += 1) {
      ws.getCell(r, 7).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`=_Catalogos!$A$1:$A$${techList.length}`],
      };
    }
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
      { header: headers[7], key: 'notes', width: 32 },
    ];
    styleSmartTemplateHeader(ws, headers.length);

    ws.addRow({
      name: canonicalName,
      code: draft.installationCode || '',
      nomMw: draft.nominalPowerMw ?? '',
      relMw: draft.releasedPowerMw ?? '',
      loc: draft.installationLocation || '',
      cts: draft.detectedCtCount ?? '',
      trackers: draft.detectedTrackerCount ?? '',
      notes: `Generada desde ${draft.sourceFileName}`,
    });
  } else {
    const headers = [
      'Nombre*',
      'Siglas',
      'Nominal Mw',
      'Ubicación',
      'Cabecera',
      'Observaciones',
    ];
    ws.columns = [
      { header: headers[0], key: 'name', width: 28 },
      { header: headers[1], key: 'code', width: 12 },
      { header: headers[2], key: 'nomMw', width: 14 },
      { header: headers[3], key: 'loc', width: 22 },
      { header: headers[4], key: 'headerSet', width: 14 },
      { header: headers[5], key: 'notes', width: 32 },
    ];
    styleSmartTemplateHeader(ws, headers.length);
    wsCat.getCell(1, 1).value = 'SI';
    wsCat.getCell(2, 1).value = 'NO';

    ws.addRow({
      name: canonicalName,
      code: draft.installationCode || '',
      nomMw: draft.nominalPowerMw ?? '',
      loc: draft.installationLocation || '',
      headerSet: draft.isHeaderSubstation === false ? 'NO' : 'SI',
      notes: `Generada desde ${draft.sourceFileName}`,
    });

    for (let r = 2; r <= 120; r += 1) {
      ws.getCell(r, 5).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['=_Catalogos!$A$1:$A$2'],
      };
    }
  }

  const slug = buildSafeFileSlug(canonicalName);
  const fileName = `Plantilla_${sheetTitle}_${slug}.xlsx`;
  const ab = await wb.xlsx.writeBuffer();
  return {
    fileName,
    bytes: new Uint8Array(ab),
  };
}

/**
 * 3. Genera el archivo oficial `Plantilla_Aerogeneradores_<Slug>.xlsx` cuando el documento incluye aerogeneradores.
 */
export async function buildFilledTurbinesTemplateFromDraft(
  draft: ExternalConversionDraft
): Promise<{ fileName: string; bytes: Uint8Array; rowsCount: number }> {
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
  styleSmartTemplateHeader(ws, headers.length);

  const wsCat = wb.addWorksheet('_Catalogos');
  wsCat.state = 'veryHidden';
  [...WIND_TECHNOLOGISTS]
    .sort((a, b) => a.localeCompare(b, 'es'))
    .forEach((t, i) => {
      wsCat.getCell(i + 1, 1).value = t;
    });
  ['Ninguna', 'Automática', 'Manual'].forEach((m, i) => {
    wsCat.getCell(i + 1, 2).value = m;
  });
  ['NO', 'SI'].forEach((c, i) => {
    wsCat.getCell(i + 1, 3).value = c;
  });
  [...DEFAULT_AVIFAUNA_TECHNOLOGISTS]
    .sort((a, b) => a.localeCompare(b, 'es'))
    .forEach((ft, i) => {
      wsCat.getCell(i + 1, 4).value = ft;
    });

  const selectedTurbines = draft.turbines.filter((t) => t.selected);
  for (const tb of selectedTurbines) {
    ws.addRow({
      num: tb.turbineNumber,
      tech: tb.technologist || draft.detectedTechnologist || '',
      model: tb.model || '',
      plc: tb.plcType || '',
      sw: '',
      alarms: '',
      aviMode: 'Ninguna',
      aviTech: '',
      chiro: 'NO',
      chiroTech: '',
      notes: tb.notes || '',
    });
  }

  const slug = buildSafeFileSlug(draft.installationName || 'Parque_Eolico');
  const fileName = `Plantilla_Aerogeneradores_${slug}.xlsx`;
  const ab = await wb.xlsx.writeBuffer();
  return {
    fileName,
    bytes: new Uint8Array(ab),
    rowsCount: selectedTurbines.length,
  };
}

export async function downloadFilledNetworkTemplateFromDraft(
  draft: ExternalConversionDraft
): Promise<string> {
  const res = await buildFilledNetworkTemplateFromDraft(draft);
  triggerBinaryDownload(res.bytes, res.fileName, XLSX_MIME);
  return res.fileName;
}

export async function downloadFilledInstallationTemplateFromDraft(
  draft: ExternalConversionDraft
): Promise<string> {
  const res = await buildFilledInstallationTemplateFromDraft(draft);
  triggerBinaryDownload(res.bytes, res.fileName, XLSX_MIME);
  return res.fileName;
}

export async function downloadFilledTurbinesTemplateFromDraft(
  draft: ExternalConversionDraft
): Promise<string> {
  const res = await buildFilledTurbinesTemplateFromDraft(draft);
  triggerBinaryDownload(res.bytes, res.fileName, XLSX_MIME);
  return res.fileName;
}

/**
 * Volcado atómico directo a una instalación existente en IndexedDB (con punto en «Deshacer cambio»)
 * creando armarios, subredes CIDR, dispositivos, todas sus IPs (locales, NAT, gestión, telecontrol)
 * y opcionalmente los enlaces/bocas detectados en el plano.
 */
export const CREATE_NEW_INSTALLATION_TARGET = '__create_new__';

/**
 * Volcado atómico directo desde el borrador revisado hacia IndexedDB (con punto único en «Deshacer cambio»):
 * - Si `installationId` es `CREATE_NEW_INSTALLATION_TARGET` (o no se pasa), crea automáticamente la nueva
 *   Instalación con su prefijo normativo (`PE`, `PFV` o `SET`), su esquema principal y sus aerogeneradores base,
 *   seguido de todos los armarios, subredes CIDR, dispositivos, direcciones IPv4 y enlaces opcionales.
 * - Si se indica el `id` de una instalación existente, incorpora en ella los armarios, subredes, equipos, IPs y enlaces.
 */
export async function importDraftDirectlyToInstallation(params: {
  draft: ExternalConversionDraft;
  installationId?: string;
  createDetectedLinks?: boolean;
  database?: PSPnetDatabase;
}): Promise<{
  installationId: string;
  installationName: string;
  installationCreated: boolean;
  cabinetsCreated: number;
  networksCreated: number;
  devicesCreated: number;
  ipsCreated: number;
  linksCreated: number;
}> {
  const {
    draft,
    installationId,
    createDetectedLinks = false,
    database = db,
  } = params;

  database.assertWritable();

  const shouldCreateNew =
    !installationId || installationId === CREATE_NEW_INSTALLATION_TARGET;

  const existingInst = !shouldCreateNew
    ? await database.installations.get(installationId)
    : undefined;

  if (!shouldCreateNew && !existingInst) {
    throw new Error('La instalación destino seleccionada no existe.');
  }

  const canonicalNewName = normalizeCanonicalInstallationName(
    draft.installationName || 'Nueva Instalacion',
    draft.installationKind
  );

  // Si pidió crear nueva pero ya existe una con exactamente el mismo nombre normalizado, reutilizarla de forma segura
  let matchedBySameName: Installation | undefined;
  if (shouldCreateNew && canonicalNewName) {
    const allInsts = await database.installations.toArray();
    matchedBySameName = allInsts.find(
      (i) => normalizeForSearch(i.name) === normalizeForSearch(canonicalNewName)
    );
  }

  const targetExisting = existingInst ?? matchedBySameName;
  const effectiveInstallationId = targetExisting?.id ?? generateId();
  const effectiveInstallationName =
    targetExisting?.name ?? (canonicalNewName || 'PE Nueva Instalacion');
  const installationCreated = !targetExisting;

  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      installationCreated
        ? `Alta de «${effectiveInstallationName}» y carga de esquema externo «${draft.sourceFileName}»`
        : `Carga de esquema externo «${draft.sourceFileName}» en «${effectiveInstallationName}»`
    );
  }

  const ts = nowIso();
  let cabinetsCreated = 0;
  let networksCreated = 0;
  let devicesCreated = 0;
  let ipsCreated = 0;
  let linksCreated = 0;

  await database.transaction(
    'rw',
    getSnapshotTransactionTables(database),
    async () => {
      if (installationCreated) {
        const selectedDraftTurbines = draft.turbines.filter((t) => t.selected);
        const windTurbineCount =
          draft.installationKind === 'wind'
            ? Math.max(
                1,
                draft.detectedTurbineCount ??
                  (selectedDraftTurbines.length || 1)
              )
            : undefined;
        const windTech =
          draft.installationKind === 'wind'
            ? [draft.detectedTechnologist || WIND_TECHNOLOGISTS[0]]
            : undefined;

        const newInst: Installation = {
          id: effectiveInstallationId,
          name: effectiveInstallationName,
          code: draft.installationCode.trim() || undefined,
          type: draft.installationKind,
          location: sanitizeText(draft.installationLocation),
          status: 'in_preparation',
          nominalPowerMw: draft.nominalPowerMw,
          releasedPowerMw:
            draft.installationKind !== 'substation'
              ? draft.releasedPowerMw
              : undefined,
          turbineCount: windTurbineCount,
          turbineTechnologists: windTech,
          isHeaderSubstation:
            draft.installationKind === 'substation'
              ? draft.isHeaderSubstation !== false
              : undefined,
          pvConfig:
            draft.installationKind === 'pv'
              ? {
                  ctCount: draft.detectedCtCount,
                  invertersCount: draft.detectedInverterCount,
                  trackersCount: draft.detectedTrackerCount,
                }
              : undefined,
          customFields: {},
          notes: `Creada desde documento externo «${draft.sourceFileName}».`,
          createdAt: ts,
          updatedAt: ts,
        };

        const primaryDiagram: Diagram = {
          id: generateId(),
          installationId: effectiveInstallationId,
          name: `Esquema principal — ${newInst.name}`,
          isPrimary: true,
          viewport: { x: 0, y: 0, zoom: 0.85 },
          viewMode: 'with_cabinets',
          autoAdjustRouting: true,
          nodeLayouts: {},
          nodeLayoutsNoCabinets: {},
          nodeLayoutsSimple: {},
          busSegments: [],
          edgeLayouts: {},
          edgeLayoutsNoCabinets: {},
          edgeLayoutsSimple: {},
          auxTableConfig: {
            visible: false,
            x: 40,
            y: 40,
            width: 640,
            height: 270,
            columns: [...DEFAULT_AUX_TABLE_COLUMNS],
          },
          layerFlags: {
            showDeviceNames: true,
            showDeviceIps: true,
            showLineLabels: true,
            showVlans: true,
            showInterfaces: true,
            showSuggestedLinks: true,
            showNatIps: true,
            showUnconnectedDevices: true,
          },
          layerFlagsNoCabinets: {
            showDeviceNames: true,
            showDeviceIps: true,
            showLineLabels: true,
            showVlans: true,
            showInterfaces: true,
            showSuggestedLinks: true,
            showNatIps: true,
            showUnconnectedDevices: true,
          },
          layerFlagsSimple: {
            simpleMode: true,
            showDeviceNames: false,
            showDeviceIps: false,
            showLineLabels: false,
            showVlans: false,
            showInterfaces: false,
            showSuggestedLinks: true,
            showNatIps: false,
            showUnconnectedDevices: true,
          },
          lockedModes: {},
          unconfiguredInLockedModes: {},
          createdAt: ts,
          updatedAt: ts,
        };

        await database.installations.add(newInst);
        await database.diagrams.add(primaryDiagram);

        if (selectedDraftTurbines.length > 0 && newInst.type === 'wind') {
          const totalHint = Math.max(
            selectedDraftTurbines.length,
            windTurbineCount ?? 1
          );
          for (const tb of selectedDraftTurbines) {
            const wt: WindTurbine = {
              id: generateId(),
              installationId: effectiveInstallationId,
              turbineNumber: formatCanonicalTurbineCode(
                tb.turbineNumber,
                totalHint
              ),
              technologist:
                tb.technologist ||
                draft.detectedTechnologist ||
                WIND_TECHNOLOGISTS[0],
              model: tb.model || '',
              plcType: tb.plcType || '',
              swVersion: '',
              alarmsVersion: '',
              avifaunaMode: 'none',
              hasChiroptera: false,
              notes: tb.notes || '',
              createdAt: ts,
              updatedAt: ts,
            };
            await database.windTurbines.add(wt);
          }
        } else {
          await syncInstallationToWindTurbines(database, newInst);
        }

        await database.changeLogs.add({
          id: generateId(),
          timestamp: ts,
          installationId: effectiveInstallationId,
          operation: 'create',
          entityType: 'installation',
          entityId: effectiveInstallationId,
          summary: `Alta de instalación «${newInst.name}» (${INSTALLATION_TYPE_LABELS[newInst.type]}) desde análisis de esquema externo.`,
        });
      }

      const [existingGroups, existingNets, existingDevs, existingIps] =
        await Promise.all([
          database.groups
            .where('installationId')
            .equals(effectiveInstallationId)
            .toArray(),
          database.networks
            .where('installationId')
            .equals(effectiveInstallationId)
            .toArray(),
          database.devices
            .where('installationId')
            .equals(effectiveInstallationId)
            .toArray(),
          database.ipAddresses
            .where('installationId')
            .equals(effectiveInstallationId)
            .toArray(),
        ]);

      const groupByName = new Map<string, Group>();
      for (const g of existingGroups) {
        groupByName.set(normalizeForSearch(g.name), g);
      }

      // 1. Crear armarios nuevos
      const requiredCabNames = new Map<string, Group['type']>();
      for (const cab of draft.cabinets) {
        if (cab.selected && cab.name.trim()) {
          requiredCabNames.set(cab.name.trim(), cab.groupType);
        }
      }
      for (const dev of draft.devices) {
        if (dev.selected && dev.cabinetName.trim()) {
          if (!requiredCabNames.has(dev.cabinetName.trim())) {
            requiredCabNames.set(dev.cabinetName.trim(), 'cabinet');
          }
        }
      }

      let sortIdx = existingGroups.length;
      for (const [cabName, gType] of requiredCabNames.entries()) {
        const key = normalizeForSearch(cabName);
        if (!groupByName.has(key)) {
          sortIdx += 1;
          const newGrp: Group = {
            id: generateId(),
            installationId: effectiveInstallationId,
            name: cabName,
            type: gType,
            collapsed: false,
            hidden: false,
            sortOrder: sortIdx,
            notes: '',
            createdAt: ts,
            updatedAt: ts,
          };
          await database.groups.add(newGrp);
          groupByName.set(key, newGrp);
          cabinetsCreated += 1;
        }
      }

      // 2. Crear subredes CIDR nuevas
      const netByCidr = new Map<string, Network>();
      for (const n of existingNets) {
        netByCidr.set(n.cidr, n);
      }

      for (const net of draft.networks) {
        if (!net.selected) continue;
        const [addr] = net.cidr.split('/');
        const addrInt = parseIpv4ToInt(addr);
        if (addrInt === null) continue;
        const spec = computeNetworkFromIpAndPrefix(addrInt, net.prefixLength);
        const canonicalCidr = `${spec.networkAddress}/${net.prefixLength}`;
        if (netByCidr.has(canonicalCidr)) continue;

        const newNet: Network = {
          id: generateId(),
          installationId: effectiveInstallationId,
          name: net.name || canonicalCidr,
          subsystem: net.subsystem,
          cidr: canonicalCidr,
          networkInt: spec.networkInt,
          broadcastInt: spec.broadcastInt,
          prefixLength: net.prefixLength,
          defaultGateway: net.gateway,
          vlanId: net.vlanId,
          zoneOrVrf: net.vrfScope,
          notes: '',
          createdAt: ts,
          updatedAt: ts,
        };
        await database.networks.add(newNet);
        netByCidr.set(canonicalCidr, newNet);
        networksCreated += 1;
      }

      // 3. Crear o reutilizar dispositivos e insertar sus direcciones IPv4
      const deviceByName = new Map<string, Device>();
      for (const d of existingDevs) {
        deviceByName.set(normalizeForSearch(d.name), d);
      }
      const existingIpAddrs = new Set(existingIps.map((i) => i.address));

      for (const dDraft of draft.devices) {
        if (!dDraft.selected || !dDraft.name.trim()) continue;
        const normName = normalizeForSearch(dDraft.name);
        const grp = dDraft.cabinetName
          ? groupByName.get(normalizeForSearch(dDraft.cabinetName))
          : undefined;

        let targetDev = deviceByName.get(normName);
        if (!targetDev) {
          targetDev = {
            id: generateId(),
            installationId: effectiveInstallationId,
            groupId: grp?.id,
            name: sanitizeText(dDraft.name),
            role: dDraft.role,
            vendor: sanitizeText(dDraft.vendor),
            model: dDraft.model ? sanitizeText(dDraft.model) : undefined,
            serialNumber: dDraft.serialNumber
              ? sanitizeText(dDraft.serialNumber)
              : undefined,
            isHidden: false,
            isVirtual: dDraft.role === 'vm',
            incomingPorts: dDraft.incomingPorts,
            outgoingPorts: dDraft.outgoingPorts,
            externalAccess: dDraft.externalAccess,
            customFields: {},
            notes: sanitizeText(dDraft.notes),
            createdAt: ts,
            updatedAt: ts,
          };
          await database.devices.add(targetDev);
          deviceByName.set(normName, targetDev);
          devicesCreated += 1;
        }

        let firstLocalIpId: string | undefined;
        for (const ipDraft of dDraft.ips) {
          if (existingIpAddrs.has(ipDraft.address)) {
            continue;
          }
          const ipInt = parseIpv4ToInt(ipDraft.address);
          if (ipInt === null) {
            continue;
          }
          let matchedNetId: string | undefined;
          for (const net of netByCidr.values()) {
            if (ipInt >= net.networkInt && ipInt <= net.broadcastInt) {
              matchedNetId = net.id;
              break;
            }
          }

          const newIp: IpAddress = {
            id: generateId(),
            installationId: effectiveInstallationId,
            deviceId: targetDev.id,
            linkedLocalIpId:
              ipDraft.category === 'nat_corporate' ||
              ipDraft.category === 'tso_telecontrol'
                ? firstLocalIpId
                : undefined,
            category: ipDraft.category,
            vrfScope: ipDraft.vrfScope,
            address: ipDraft.address,
            ipInt,
            prefixLength: ipDraft.prefixLength,
            gateway: ipDraft.gateway,
            networkId: matchedNetId,
            vlanId: ipDraft.vlanId,
            notes: ipDraft.functionalLabel ?? '',
            createdAt: ts,
            updatedAt: ts,
          };
          await database.ipAddresses.add(newIp);
          existingIpAddrs.add(ipDraft.address);
          if (ipDraft.category === 'local' && !firstLocalIpId) {
            firstLocalIpId = newIp.id;
          }
          ipsCreated += 1;
        }
      }

      // 4. Crear enlaces/bocas opcionales si el usuario activó la casilla
      if (createDetectedLinks) {
        for (const lnk of draft.links) {
          if (!lnk.selected) continue;
          const srcDev = deviceByName.get(
            normalizeForSearch(lnk.sourceDeviceName)
          );
          const dstDev = deviceByName.get(
            normalizeForSearch(lnk.targetDeviceName)
          );
          if (!srcDev || !dstDev || srcDev.id === dstDev.id) continue;

          let srcIfaceId: string | undefined;
          if (lnk.sourcePortLabel) {
            const iface: NetworkInterface = {
              id: generateId(),
              deviceId: srcDev.id,
              installationId: effectiveInstallationId,
              name: lnk.sourcePortLabel,
              kind: 'physical',
              portLabel: lnk.sourcePortLabel,
              hidden: false,
              notes: '',
              createdAt: ts,
              updatedAt: ts,
            };
            await database.interfaces.add(iface);
            srcIfaceId = iface.id;
          }

          const conn: Connection = {
            id: generateId(),
            installationId: effectiveInstallationId,
            sourceDeviceId: srcDev.id,
            sourceInterfaceId: srcIfaceId,
            sourcePortLabel: lnk.sourcePortLabel,
            targetDeviceId: dstDev.id,
            targetPortLabel: lnk.targetPortLabel,
            mediumType: lnk.mediumType,
            validationState: 'suggested',
            notes: `Detectado desde ${draft.sourceFileName}`,
            createdAt: ts,
            updatedAt: ts,
          };
          await database.connections.add(conn);
          linksCreated += 1;
        }
      }

      const logSummary = `Importado esquema externo «${draft.sourceFileName}» en «${effectiveInstallationName}»: ${devicesCreated} equipos, ${ipsCreated} IPs, ${cabinetsCreated} armarios y ${networksCreated} redes.`;
      if (!installationCreated) {
        await markPendingReviewIfValidated(
          database,
          effectiveInstallationId,
          logSummary
        );
      }
      await database.changeLogs.add({
        id: generateId(),
        timestamp: ts,
        installationId: effectiveInstallationId,
        operation: 'update',
        entityType: 'installation',
        entityId: effectiveInstallationId,
        summary: logSummary,
      });
    }
  );

  return {
    installationId: effectiveInstallationId,
    installationName: effectiveInstallationName,
    installationCreated,
    cabinetsCreated,
    networksCreated,
    devicesCreated,
    ipsCreated,
    linksCreated,
  };
}
