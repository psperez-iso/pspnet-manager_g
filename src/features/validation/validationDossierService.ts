import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import {
  CONNECTION_MEDIUM_LABELS,
  CONNECTION_STATE_LABELS,
  DEVICE_ROLE_LABELS,
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORY_LABELS,
  VALIDATION_STATUS_LABELS,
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
  ValidationVersion,
  WindTurbine,
} from '../../domain/models/entities';
import {
  evaluateIpCoherence,
  prefixToMask,
} from '../../domain/ipv4/ipv4Engine';
import { appActionUndoService } from '../../storage/appActionUndoService';
import { db, type PSPnetDatabase } from '../../storage/db';
import {
  createValidatedSnapshot,
  getSnapshotTransactionTables,
} from '../../storage/repositories/versioningHelper';
import { generateId, nowIso } from '../../utils/id';
import {
  formatDateTimeEs,
  getSpainFileTimestamp,
  normalizeForSearch,
  sanitizeText,
} from '../../utils/sanitize';

export type ValidationCheckStatus = 'ok' | 'warning' | 'error' | 'acknowledged';

export interface ValidationCheckDetailEntry {
  key: string;
  text: string;
  acknowledgedAt?: string;
  acknowledgedNote?: string;
}

export interface ValidationCheckItem {
  id: string;
  title: string;
  rawStatus: 'ok' | 'warning' | 'error';
  status: ValidationCheckStatus;
  summary: string;
  details: string[];
  detailEntries: ValidationCheckDetailEntry[];
  blockAcknowledgedAt?: string;
  acknowledgedCount: number;
  unacknowledgedCount: number;
  actionRoute?: string;
  actionLabel?: string;
}

export interface InstallationValidationAudit {
  installation: Installation;
  activeVersion?: ValidationVersion;
  referenceValidatedVersion?: ValidationVersion;
  changesSinceValidatedVersion?: VersionComparisonSummary;
  counts: {
    devices: number;
    groups: number;
    ips: number;
    networks: number;
    connections: number;
    turbines: number;
    versions: number;
  };
  okCount: number;
  acknowledgedChecksCount: number;
  warningCount: number;
  errorCount: number;
  readyForCleanValidation: boolean;
  checks: ValidationCheckItem[];
}

export interface SnapshotBundleData {
  installation: Installation;
  groups: Group[];
  devices: Device[];
  interfaces: NetworkInterface[];
  networks: Network[];
  ipAddresses: IpAddress[];
  connections: Connection[];
  diagrams: Diagram[];
  windTurbines: WindTurbine[];
}

export interface VersionComparisonSummary {
  versionId: string;
  versionNumber: number;
  versionCreatedAt: string;
  identicalToLive: boolean;
  totalDifferences: number;
  lines: string[];
}

function getSafeRoleName(role: DeviceRole | string): string {
  return (DEVICE_ROLE_LABELS as Record<string, string>)[role] ?? role;
}

async function loadLiveBundle(
  installationId: string,
  database: PSPnetDatabase = db
): Promise<SnapshotBundleData> {
  const [
    installation,
    groups,
    devices,
    interfaces,
    networks,
    ipAddresses,
    connections,
    diagrams,
    windTurbines,
  ] = await Promise.all([
    database.installations.get(installationId),
    database.groups.where('installationId').equals(installationId).toArray(),
    database.devices.where('installationId').equals(installationId).toArray(),
    database.interfaces.where('installationId').equals(installationId).toArray(),
    database.networks.where('installationId').equals(installationId).toArray(),
    database.ipAddresses.where('installationId').equals(installationId).toArray(),
    database.connections.where('installationId').equals(installationId).toArray(),
    database.diagrams.where('installationId').equals(installationId).toArray(),
    database.windTurbines.where('installationId').equals(installationId).toArray(),
  ]);

  if (!installation) {
    throw new Error('No se encontró la instalación seleccionada.');
  }

  return {
    installation,
    groups,
    devices,
    interfaces,
    networks,
    ipAddresses,
    connections,
    diagrams,
    windTurbines,
  };
}

function extractBundleFromVersion(version: ValidationVersion): SnapshotBundleData {
  const snap = version.snapshot as Partial<SnapshotBundleData>;
  if (!snap.installation) {
    throw new Error('La instantánea seleccionada no contiene datos válidos de instalación.');
  }
  return {
    installation: snap.installation,
    groups: Array.isArray(snap.groups) ? snap.groups : [],
    devices: Array.isArray(snap.devices) ? snap.devices : [],
    interfaces: Array.isArray(snap.interfaces) ? snap.interfaces : [],
    networks: Array.isArray(snap.networks) ? snap.networks : [],
    ipAddresses: Array.isArray(snap.ipAddresses) ? snap.ipAddresses : [],
    connections: Array.isArray(snap.connections) ? snap.connections : [],
    diagrams: Array.isArray(snap.diagrams) ? snap.diagrams : [],
    windTurbines: Array.isArray(snap.windTurbines) ? snap.windTurbines : [],
  };
}

/**
 * Ejecuta el Checklist Automático Pre-Validación sobre una instalación en IndexedDB.
 */
export async function evaluateInstallationValidationChecklist(
  installationId: string,
  database: PSPnetDatabase = db
): Promise<InstallationValidationAudit> {
  const [bundle, allInstallations, rawVersions] = await Promise.all([
    loadLiveBundle(installationId, database),
    database.installations.toArray(),
    database.validationVersions
      .where('installationId')
      .equals(installationId)
      .toArray(),
  ]);

  const versions = [...rawVersions].sort(
    (a, b) => b.versionNumber - a.versionNumber
  );

  const {
    installation,
    groups,
    devices,
    interfaces,
    networks,
    ipAddresses,
    connections,
    windTurbines,
  } = bundle;

  const activeVersion = installation.activeValidatedVersionId
    ? versions.find((v) => v.id === installation.activeValidatedVersionId)
    : undefined;

  const referenceValidatedVersion = activeVersion ?? versions[0];
  let changesSinceValidatedVersion: VersionComparisonSummary | undefined;
  if (referenceValidatedVersion) {
    const cmp = await compareValidatedVersionWithLive(
      referenceValidatedVersion.id,
      database
    );
    if (!cmp.identicalToLive || installation.status === 'pending_review') {
      changesSinceValidatedVersion = cmp;
    }
  }

  const ackMap = installation.acknowledgedValidationItems ?? {};

  const finalizeCheckItem = (params: {
    id: string;
    title: string;
    rawStatus: 'ok' | 'warning' | 'error';
    okSummary: string;
    issueSummaryPrefix: string;
    details: string[];
    actionRoute?: string;
    actionLabel?: string;
  }): ValidationCheckItem => {
    const blockAck = ackMap[`${params.id}::__block__`];
    const detailEntries: ValidationCheckDetailEntry[] = params.details.map(
      (txt) => {
        const dKey = `${params.id}::${txt}`;
        const itemAck = ackMap[dKey] ?? blockAck;
        return {
          key: dKey,
          text: txt,
          acknowledgedAt: itemAck?.acknowledgedAt,
          acknowledgedNote: itemAck?.note,
        };
      }
    );

    const acknowledgedCount = detailEntries.filter((d) =>
      Boolean(d.acknowledgedAt)
    ).length;
    const unacknowledgedCount = detailEntries.length - acknowledgedCount;

    let effectiveStatus: ValidationCheckStatus = params.rawStatus;
    if (
      params.rawStatus !== 'ok' &&
      (Boolean(blockAck) ||
        (detailEntries.length > 0 && unacknowledgedCount === 0))
    ) {
      effectiveStatus = 'acknowledged';
    }

    const summary =
      params.details.length === 0
        ? params.okSummary
        : effectiveStatus === 'acknowledged'
          ? `Comprobado / validado manualmente (${detailEntries.length} punto${detailEntries.length === 1 ? '' : 's'} dado${detailEntries.length === 1 ? '' : 's'} por válido${detailEntries.length === 1 ? '' : 's'}).`
          : acknowledgedCount > 0
            ? `${unacknowledgedCount} pendiente(s) de revisar · ${acknowledgedCount} ya comprobado(s) manualmente.`
            : `${params.details.length} ${params.issueSummaryPrefix}`;

    return {
      id: params.id,
      title: params.title,
      rawStatus: params.rawStatus,
      status: effectiveStatus,
      summary,
      details: params.details,
      detailEntries,
      blockAcknowledgedAt: blockAck?.acknowledgedAt,
      acknowledgedCount,
      unacknowledgedCount,
      actionRoute: params.actionRoute,
      actionLabel: params.actionLabel,
    };
  };

  const checks: ValidationCheckItem[] = [];

  const masterDetails: string[] = [];
  let masterStatus: 'ok' | 'warning' | 'error' = 'ok';
  if (!installation.location.trim()) {
    masterStatus = 'warning';
    masterDetails.push('Falta completar la Ubicación / Provincia en la ficha del parque.');
  }
  if (
    installation.nominalPowerMw !== undefined &&
    installation.releasedPowerMw !== undefined &&
    installation.releasedPowerMw > installation.nominalPowerMw
  ) {
    masterStatus = 'warning';
    masterDetails.push(
      `La Potencia Liberada (${installation.releasedPowerMw} MW) supera a la Potencia Nominal (${installation.nominalPowerMw} MW).`
    );
  }
  const needsEvacSet =
    installation.type === 'wind' ||
    installation.type === 'pv' ||
    installation.type === 'bess' ||
    installation.type === 'thermosolar';
  if (
    needsEvacSet &&
    !installation.evacuationSubstationId &&
    !installation.evacuationSubstationName
  ) {
    masterStatus = 'warning';
    masterDetails.push('No se ha vinculado todavía ninguna SET de evacuación.');
  } else if (installation.evacuationSubstationId) {
    const evacExists = allInstallations.some(
      (i) => i.id === installation.evacuationSubstationId
    );
    if (!evacExists) {
      masterStatus = 'error';
      masterDetails.push('La SET de evacuación asociada ya no existe en la base de datos.');
    }
  }

  checks.push(
    finalizeCheckItem({
      id: 'master_data',
      title: '1. Datos maestros, potencias y evacuación',
      rawStatus: masterStatus,
      okSummary: 'Ficha general, ubicación, potencias y evacuación coherentes.',
      issueSummaryPrefix: 'observación(es) en datos maestros.',
      details: masterDetails,
      actionRoute: '/instalaciones',
      actionLabel: 'Revisar en Instalaciones',
    })
  );

  const invDetails: string[] = [];
  let invStatus: 'ok' | 'warning' | 'error' = 'ok';
  const realDevices = devices.filter((d) => d.role !== 'device_cluster');
  if (realDevices.length === 0) {
    invStatus = 'warning';
    invDetails.push('La instalación aún no tiene dispositivos de red registrados en Inventario.');
  } else {
    const unassigned = realDevices.filter(
      (d) => !d.isHidden && !d.isVirtual && !d.parentDeviceId && !d.groupId
    );
    if (unassigned.length > 0) {
      invStatus = 'warning';
      invDetails.push(
        `${unassigned.length} equipo(s) físico(s) sin armario o ubicación asignada (${unassigned
          .slice(0, 4)
          .map((d) => d.name)
          .join(', ')}${unassigned.length > 4 ? '…' : ''}).`
      );
    }
    const freq = new Map<string, string[]>();
    for (const d of realDevices) {
      const k = normalizeForSearch(d.name);
      const list = freq.get(k) ?? [];
      list.push(d.name);
      freq.set(k, list);
    }
    const dupNames = Array.from(freq.values()).filter((arr) => arr.length > 1);
    if (dupNames.length > 0) {
      invStatus = 'warning';
      invDetails.push(
        `Nombres repetidos en la misma planta: ${dupNames
          .map((a) => `«${a[0]}» (×${a.length})`)
          .join(', ')}.`
      );
    }
  }

  checks.push(
    finalizeCheckItem({
      id: 'inventory_groups',
      title: '2. Inventario de equipos y armarios',
      rawStatus: invStatus,
      okSummary: `${realDevices.length} equipo(s) y ${groups.length} armario(s)/ubicaciones sin incidencias.`,
      issueSummaryPrefix: 'aviso(s) en equipos o armarios.',
      details: invDetails,
      actionRoute: `/inventario?installationId=${installation.id}`,
      actionLabel: 'Abrir Inventario',
    })
  );

  const ipDetails: string[] = [];
  let ipStatus: 'ok' | 'warning' | 'error' = 'ok';
  const netById = new Map(networks.map((n) => [n.id, n]));
  const devById = new Map(devices.map((d) => [d.id, d]));
  const addrOwners = new Map<string, string[]>();
  for (const ip of ipAddresses) {
    const key = `${ip.category}::${ip.address}`;
    const list = addrOwners.get(key) ?? [];
    list.push(devById.get(ip.deviceId)?.name ?? ip.deviceId.slice(0, 6));
    addrOwners.set(key, list);

    const assocNet = ip.networkId ? netById.get(ip.networkId) : undefined;
    const issues = evaluateIpCoherence({
      address: ip.address,
      prefixLength: ip.prefixLength,
      gateway: ip.gateway,
      associatedNetworkCidr: assocNet?.cidr,
      associatedNetworkVlan: assocNet?.vlanId,
      ipVlanId: ip.vlanId,
    });
    for (const iss of issues) {
      if (iss.severity === 'error') ipStatus = 'error';
      else if (ipStatus === 'ok') ipStatus = 'warning';
      const ownerName = devById.get(ip.deviceId)?.name ?? 'Equipo';
      ipDetails.push(`${ownerName} (${ip.address}/${ip.prefixLength}): ${iss.message}`);
    }
  }
  for (const [key, owners] of addrOwners.entries()) {
    if (owners.length > 1) {
      const [, addr] = key.split('::');
      if (ipStatus === 'ok') ipStatus = 'warning';
      ipDetails.push(
        `IP repetida ${addr} en la misma categoría entre: ${owners.join(', ')}.`
      );
    }
  }

  checks.push(
    finalizeCheckItem({
      id: 'ipv4_coherence',
      title: '3. Coherencia IPv4, Gateways y VLANs',
      rawStatus: ipStatus,
      okSummary:
        ipAddresses.length === 0
          ? 'Sin direcciones IPv4 registradas todavía.'
          : `${ipAddresses.length} dirección(es) IPv4 y ${networks.length} subred(es) CIDR validadas sin conflictos.`,
      issueSummaryPrefix: 'anomalía(s) detectadas en direccionamiento IPv4.',
      details: ipDetails.slice(0, 14),
      actionRoute: `/inventario?installationId=${installation.id}`,
      actionLabel: 'Revisar Direccionamiento',
    })
  );

  const topoDetails: string[] = [];
  let topoStatus: 'ok' | 'warning' | 'error' = 'ok';
  const suggestedConns = connections.filter((c) => c.validationState === 'suggested');
  const pendingConns = connections.filter(
    (c) => c.validationState === 'pending_validation'
  );
  const unconfirmedIfaces = interfaces.filter(
    (i) =>
      i.validationState === 'suggested' ||
      i.validationState === 'pending_validation'
  );
  if (suggestedConns.length > 0) {
    topoStatus = 'warning';
    topoDetails.push(
      `Hay ${suggestedConns.length} enlace(s) en estado «Sugerido» pendientes de confirmar o descartar en el esquema.`
    );
  }
  if (pendingConns.length > 0) {
    topoStatus = 'warning';
    topoDetails.push(
      `Hay ${pendingConns.length} enlace(s) marcados como «Pendiente de validar».`
    );
  }
  if (unconfirmedIfaces.length > 0) {
    if (topoStatus === 'ok') topoStatus = 'warning';
    topoDetails.push(
      `Hay ${unconfirmedIfaces.length} boca(s)/interfaz(ces) pendientes de confirmación física.`
    );
  }
  if (realDevices.length >= 2 && connections.length === 0) {
    if (topoStatus === 'ok') topoStatus = 'warning';
    topoDetails.push('Existen varios dispositivos pero 0 enlaces topológicos definidos en Esquemas.');
  }

  checks.push(
    finalizeCheckItem({
      id: 'topology_links',
      title: '4. Enlaces topológicos y confirmación de bocas',
      rawStatus: topoStatus,
      okSummary: `${connections.length} enlace(s) confirmados y 0 sugerencias pendientes.`,
      issueSummaryPrefix: 'punto(s) de topología por confirmar.',
      details: topoDetails,
      actionRoute: `/esquemas?installationId=${installation.id}`,
      actionLabel: 'Abrir Esquemas',
    })
  );

  if (installation.type === 'wind' || windTurbines.length > 0) {
    const windDetails: string[] = [];
    let windStatus: 'ok' | 'warning' | 'error' = 'ok';
    const expectedCount = installation.turbineCount ?? 0;
    if (expectedCount !== windTurbines.length) {
      windStatus = 'error';
      windDetails.push(
        `Desajuste de máquinas: la ficha indica ${expectedCount} aero(s) pero hay ${windTurbines.length} registrados en Aerogeneradores.`
      );
    }
    if (windTurbines.length === 0) {
      if (windStatus === 'ok') windStatus = 'warning';
      windDetails.push('El parque eólico tiene 0 aerogeneradores dados de alta.');
    } else {
      const withoutTech = windTurbines.filter((t) => !t.technologist.trim());
      if (withoutTech.length > 0) {
        if (windStatus === 'ok') windStatus = 'warning';
        windDetails.push(
          `${withoutTech.length} aerogenerador(es) no tienen tecnólogo asignado.`
        );
      }
    }

    checks.push(
      finalizeCheckItem({
        id: 'wind_turbines',
        title: '5. Sincronización de Aerogeneradores y Fauna',
        rawStatus: windStatus,
        okSummary: `${windTurbines.length} aerogenerador(es) sincronizados con tecnólogo y configuración ambiental.`,
        issueSummaryPrefix: 'incidencia(s) en aerogeneradores.',
        details: windDetails,
        actionRoute: `/aerogeneradores?installationId=${installation.id}`,
        actionLabel: 'Abrir Aerogeneradores',
      })
    );
  }

  const okCount = checks.filter((c) => c.status === 'ok').length;
  const acknowledgedChecksCount = checks.filter(
    (c) => c.status === 'acknowledged'
  ).length;
  const warningCount = checks.filter((c) => c.status === 'warning').length;
  const errorCount = checks.filter((c) => c.status === 'error').length;

  return {
    installation,
    activeVersion,
    referenceValidatedVersion,
    changesSinceValidatedVersion,
    counts: {
      devices: realDevices.length,
      groups: groups.length,
      ips: ipAddresses.length,
      networks: networks.length,
      connections: connections.length,
      turbines: windTurbines.length,
      versions: versions.length,
    },
    okCount,
    acknowledgedChecksCount,
    warningCount,
    errorCount,
    readyForCleanValidation: errorCount === 0,
    checks,
  };
}

export async function listInstallationValidatedVersions(
  installationId: string,
  database: PSPnetDatabase = db
): Promise<ValidationVersion[]> {
  const list = await database.validationVersions
    .where('installationId')
    .equals(installationId)
    .toArray();
  return list.sort((a, b) => b.versionNumber - a.versionNumber);
}

/**
 * Emite una nueva Versión Validada Oficial (`v1`, `v2`…) inmutable de la instalación,
 * marcándola como `validated` y bloqueando opcionalmente los 3 modos de su esquema.
 */
export async function issueOfficialValidatedVersion(params: {
  installationId: string;
  summaryNote: string;
  lockAllDiagramModes?: boolean;
  database?: PSPnetDatabase;
}): Promise<ValidationVersion> {
  const {
    installationId,
    summaryNote,
    lockAllDiagramModes = true,
    database = db,
  } = params;

  database.assertWritable();
  const inst = await database.installations.get(installationId);
  if (!inst) {
    throw new Error('Instalación no encontrada.');
  }

  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Emisión de versión validada oficial en «${inst.name}»`
    );
  }

  const cleanSummary =
    sanitizeText(summaryNote) ||
    `Validación oficial de «${inst.name}»`;

  let createdVersion!: ValidationVersion;

  await database.transaction(
    'rw',
    getSnapshotTransactionTables(database),
    async () => {
      const now = nowIso();

      if (lockAllDiagramModes) {
        const diags = await database.diagrams
          .where('installationId')
          .equals(installationId)
          .toArray();
        for (const d of diags) {
          await database.diagrams.put({
            ...d,
            lockedModes: {
              with_cabinets: true,
              without_cabinets: true,
              simple: true,
            },
            unconfiguredInLockedModes: {
              with_cabinets: [],
              without_cabinets: [],
              simple: [],
            },
            updatedAt: now,
          });
        }
      }

      // Actualizar estado a validated antes de tomar la foto para que el snapshot quede con status validated
      const updatedInst: Installation = {
        ...inst,
        status: 'validated',
        updatedAt: now,
      };
      await database.installations.put(updatedInst);

      createdVersion = await createValidatedSnapshot(
        database,
        installationId,
        cleanSummary
      );

      await database.installations.put({
        ...updatedInst,
        activeValidatedVersionId: createdVersion.id,
        updatedAt: now,
      });

      await database.changeLogs.add({
        id: generateId(),
        timestamp: now,
        installationId,
        operation: 'create',
        entityType: 'validationVersion',
        entityId: createdVersion.id,
        summary: `Emitida versión oficial v${createdVersion.versionNumber} de «${inst.name}»: ${cleanSummary}`,
      });
    }
  );

  return createdVersion;
}

/**
 * Compara cualquier versión validada histórica (`v1`, `v2`…) contra el estado actual en vivo de la instalación.
 */
export async function compareValidatedVersionWithLive(
  versionId: string,
  database: PSPnetDatabase = db
): Promise<VersionComparisonSummary> {
  const version = await database.validationVersions.get(versionId);
  if (!version) {
    throw new Error('Versión validada no encontrada.');
  }

  const snapBundle = extractBundleFromVersion(version);
  const liveBundle = await loadLiveBundle(version.installationId, database);

  const lines: string[] = [];
  let totalDifferences = 0;

  const diffCollectionById = <T extends { id: string }>(
    label: string,
    liveArr: T[],
    snapArr: T[],
    getName: (item: T) => string,
    ignoreKeys: string[] = ['updatedAt', 'createdAt']
  ) => {
    const strip = (obj: T) => {
      const rec = { ...(obj as unknown as Record<string, unknown>) };
      for (const k of ignoreKeys) delete rec[k];
      return JSON.stringify(rec);
    };

    const liveMap = new Map(liveArr.map((x) => [x.id, x]));
    const snapMap = new Map(snapArr.map((x) => [x.id, x]));

    const added: string[] = [];
    const removed: string[] = [];
    const modified: string[] = [];

    for (const [id, lItem] of liveMap.entries()) {
      const sItem = snapMap.get(id);
      if (!sItem) {
        added.push(getName(lItem));
      } else if (strip(lItem) !== strip(sItem)) {
        modified.push(getName(lItem));
      }
    }
    for (const [id, sItem] of snapMap.entries()) {
      if (!liveMap.has(id)) {
        removed.push(getName(sItem));
      }
    }

    const count = added.length + removed.length + modified.length;
    totalDifferences += count;

    if (added.length > 0) {
      lines.push(
        `${label} añadidos después de v${version.versionNumber} (+${added.length}): ${added.slice(0, 5).join(', ')}${added.length > 5 ? '…' : ''}`
      );
    }
    if (removed.length > 0) {
      lines.push(
        `${label} eliminados respecto a v${version.versionNumber} (-${removed.length}): ${removed.slice(0, 5).join(', ')}${removed.length > 5 ? '…' : ''}`
      );
    }
    if (modified.length > 0) {
      lines.push(
        `${label} modificados desde v${version.versionNumber} (~${modified.length}): ${modified.slice(0, 5).join(', ')}${modified.length > 5 ? '…' : ''}`
      );
    }
  };

  const formatMasterVal = (val: unknown): string => {
    if (val === undefined || val === null || val === '') return '—';
    if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : '—';
    if (typeof val === 'boolean') return val ? 'Sí' : 'No';
    if (typeof val === 'object') return 'Configuración actualizada';
    return String(val);
  };

  const masterFields: Array<[keyof Installation, string]> = [
    ['name', 'Nombre'],
    ['code', 'Siglas'],
    ['type', 'Tipología'],
    ['location', 'Ubicación'],
    ['nominalPowerMw', 'Potencia Nominal (MW)'],
    ['releasedPowerMw', 'Potencia Liberada (MW)'],
    ['turbineCount', 'Nº Aerogeneradores'],
    ['turbineTechnologists', 'Tecnólogos Eólicos'],
    ['evacuationSubstationId', 'SET de Evacuación'],
    ['evacuationSubstationName', 'SET de Evacuación (Manual)'],
    ['pvConfig', 'Configuración Fotovoltaica'],
    ['avifaunaConfig', 'Configuración Avifauna'],
    ['chiropteraConfig', 'Configuración Quirópteros'],
    ['notes', 'Observaciones'],
  ];

  for (const [k, lbl] of masterFields) {
    const liveV = liveBundle.installation[k];
    const snapV = snapBundle.installation[k];
    if (JSON.stringify(liveV ?? null) !== JSON.stringify(snapV ?? null)) {
      totalDifferences += 1;
      if (typeof liveV === 'object' || typeof snapV === 'object') {
        lines.push(`Ficha de instalación — ${lbl}: modificado respecto a v${version.versionNumber}.`);
      } else {
        lines.push(
          `Ficha de instalación — ${lbl}: «${formatMasterVal(snapV)}» → «${formatMasterVal(liveV)}».`
        );
      }
    }
  }

  const devNameMap = new Map<string, string>();
  for (const d of [...snapBundle.devices, ...liveBundle.devices]) {
    devNameMap.set(d.id, d.name);
  }

  diffCollectionById('Armarios', liveBundle.groups, snapBundle.groups, (g) => g.name);
  diffCollectionById('Dispositivos', liveBundle.devices, snapBundle.devices, (d) => d.name);
  diffCollectionById(
    'Direcciones IP',
    liveBundle.ipAddresses,
    snapBundle.ipAddresses,
    (ip) => `${ip.address}/${ip.prefixLength}`
  );
  diffCollectionById('Redes CIDR', liveBundle.networks, snapBundle.networks, (n) => n.name);
  diffCollectionById(
    'Enlaces',
    liveBundle.connections,
    snapBundle.connections,
    (c) =>
      `${devNameMap.get(c.sourceDeviceId) ?? 'A'} ↔ ${devNameMap.get(c.targetDeviceId) ?? 'B'}`
  );
  diffCollectionById(
    'Aerogeneradores',
    liveBundle.windTurbines,
    snapBundle.windTurbines,
    (t) => t.turbineNumber
  );
  diffCollectionById(
    'Esquemas',
    liveBundle.diagrams,
    snapBundle.diagrams,
    (d) => d.name,
    ['updatedAt', 'createdAt', 'viewport']
  );

  return {
    versionId: version.id,
    versionNumber: version.versionNumber,
    versionCreatedAt: version.createdAt,
    identicalToLive: totalDifferences === 0,
    totalDifferences,
    lines,
  };
}

/**
 * Restaura íntegramente una instalación al estado exacto guardado en una Versión Validada Oficial (`vN`).
 */
export async function restoreOfficialValidatedVersion(
  versionId: string,
  database: PSPnetDatabase = db
): Promise<Installation> {
  database.assertWritable();
  const version = await database.validationVersions.get(versionId);
  if (!version) {
    throw new Error('La versión validada solicitada no existe.');
  }

  const snap = extractBundleFromVersion(version);
  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Restauración de versión oficial v${version.versionNumber} en «${snap.installation.name}»`
    );
  }

  let restoredInst!: Installation;

  await database.transaction(
    'rw',
    getSnapshotTransactionTables(database),
    async () => {
      const instId = version.installationId;
      const now = nowIso();

      await Promise.all([
        database.groups.where('installationId').equals(instId).delete(),
        database.devices.where('installationId').equals(instId).delete(),
        database.interfaces.where('installationId').equals(instId).delete(),
        database.networks.where('installationId').equals(instId).delete(),
        database.ipAddresses.where('installationId').equals(instId).delete(),
        database.connections.where('installationId').equals(instId).delete(),
        database.diagrams.where('installationId').equals(instId).delete(),
        database.windTurbines.where('installationId').equals(instId).delete(),
      ]);

      if (snap.groups.length > 0) await database.groups.bulkPut(snap.groups);
      if (snap.devices.length > 0) await database.devices.bulkPut(snap.devices);
      if (snap.interfaces.length > 0) {
        await database.interfaces.bulkPut(snap.interfaces);
      }
      if (snap.networks.length > 0) await database.networks.bulkPut(snap.networks);
      if (snap.ipAddresses.length > 0) {
        await database.ipAddresses.bulkPut(snap.ipAddresses);
      }
      if (snap.connections.length > 0) {
        await database.connections.bulkPut(snap.connections);
      }
      if (snap.diagrams.length > 0) await database.diagrams.bulkPut(snap.diagrams);
      if (snap.windTurbines.length > 0) {
        await database.windTurbines.bulkPut(snap.windTurbines);
      }

      restoredInst = {
        ...snap.installation,
        id: instId,
        status: 'validated',
        activeValidatedVersionId: version.id,
        updatedAt: now,
      };
      await database.installations.put(restoredInst);

      await database.changeLogs.add({
        id: generateId(),
        timestamp: now,
        installationId: instId,
        operation: 'restore',
        entityType: 'validationVersion',
        entityId: version.id,
        summary: `Restaurada la instalación «${restoredInst.name}» a su versión oficial v${version.versionNumber}.`,
      });
    }
  );

  return restoredInst;
}

export async function deleteValidatedVersionSnapshot(
  versionId: string,
  database: PSPnetDatabase = db
): Promise<void> {
  database.assertWritable();
  const ver = await database.validationVersions.get(versionId);
  if (!ver) return;

  const inst = await database.installations.get(ver.installationId);
  if (inst?.activeValidatedVersionId === versionId) {
    throw new Error(
      'No puedes eliminar la versión oficial que está actualmente activa en la instalación. Emite o activa otra versión primero.'
    );
  }

  await database.validationVersions.delete(versionId);
}

function styleWorkbookSheetHeader(
  ws: ExcelJS.Worksheet,
  bannerTitle: string,
  bannerSubtitle: string,
  columns: Array<{ header: string; key: string; width: number }>
): void {
  ws.properties.tabColor = { argb: 'FF0F766E' };
  ws.columns = columns.map((c) => ({ key: c.key, width: c.width }));

  const colCount = Math.max(2, columns.length);
  const lastColLetter = ws.getColumn(colCount).letter;

  ws.mergeCells(`A1:${lastColLetter}1`);
  const r1 = ws.getRow(1);
  r1.height = 28;
  const c1 = ws.getCell('A1');
  c1.value = bannerTitle;
  c1.font = { name: 'Calibri', bold: true, size: 12.5, color: { argb: 'FFFFFFFF' } };
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.mergeCells(`A2:${lastColLetter}2`);
  const r2 = ws.getRow(2);
  r2.height = 20;
  const c2 = ws.getCell('A2');
  c2.value = bannerSubtitle;
  c2.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF065F46' } };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.getRow(3).height = 8;

  const hdrRow = ws.getRow(4);
  hdrRow.height = 24;
  columns.forEach((col, idx) => {
    const cell = hdrRow.getCell(idx + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  });

  ws.views = [{ state: 'frozen', ySplit: 4 }];
}

function appendZebraRows(
  ws: ExcelJS.Worksheet,
  rows: Array<Record<string, string | number>>
): void {
  const colCount = ws.columns.length;
  rows.forEach((rowObj, idx) => {
    const r = ws.addRow(rowObj);
    r.height = 20;
    const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    for (let c = 1; c <= colCount; c += 1) {
      const cell = r.getCell(c);
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }
  });
}

/**
 * Construye el libro ExcelJS multipestaña del Dossier Técnico Consolidado (estado en vivo o versión oficial `vN`).
 */
export async function buildInstallationTechnicalDossierWorkbook(params: {
  installationId: string;
  sourceVersionId?: 'live' | string;
  database?: PSPnetDatabase;
}): Promise<{ workbook: ExcelJS.Workbook; suggestedFileName: string }> {
  const { installationId, sourceVersionId = 'live', database = db } = params;

  let bundle: SnapshotBundleData;
  let versionTag = 'Estado_Actual';
  let subtitleScope = '';

  if (sourceVersionId !== 'live') {
    const ver = await database.validationVersions.get(sourceVersionId);
    if (!ver) throw new Error('Versión validada no encontrada.');
    bundle = extractBundleFromVersion(ver);
    versionTag = `v${ver.versionNumber}_Validada`;
    subtitleScope = `Fuente: Versión Validada Oficial v${ver.versionNumber} (${formatDateTimeEs(ver.createdAt)}) — ${ver.summary}`;
  } else {
    bundle = await loadLiveBundle(installationId, database);
    subtitleScope = `Fuente: Base Local Actual (${VALIDATION_STATUS_LABELS[bundle.installation.status]}) · Extraído: ${formatDateTimeEs(nowIso())}`;
  }

  const [audit, allVersions] = await Promise.all([
    evaluateInstallationValidationChecklist(installationId, database),
    listInstallationValidatedVersions(installationId, database),
  ]);

  const { installation, groups, devices, networks, ipAddresses, connections, windTurbines } =
    bundle;

  const grpMap = new Map(groups.map((g) => [g.id, g.name]));
  const devMap = new Map(devices.map((d) => [d.id, d.name]));
  const netMap = new Map(networks.map((n) => [n.id, n]));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';

  // Pestaña 1: Ficha Maestra y Checklist de Auditoría
  const wsSummary = wb.addWorksheet('1_Ficha_y_Auditoria');
  styleWorkbookSheetHeader(
    wsSummary,
    `DOSSIER TÉCNICO DE RED Y COMUNICACIONES — ${installation.name.toUpperCase()}`,
    subtitleScope,
    [
      { header: 'SECCIÓN / CONTROL', key: 'section', width: 34 },
      { header: 'VALOR / ESTADO', key: 'status', width: 24 },
      { header: 'DETALLE TÉCNICO CONSOLIDADO', key: 'detail', width: 78 },
    ]
  );

  const summaryRows: Array<Record<string, string | number>> = [
    {
      section: 'Instalación / Código',
      status: installation.code || '—',
      detail: `${installation.name} (${INSTALLATION_TYPE_LABELS[installation.type]})`,
    },
    {
      section: 'Estado Documental',
      status: VALIDATION_STATUS_LABELS[installation.status],
      detail: audit.activeVersion
        ? `Versión oficial activa: v${audit.activeVersion.versionNumber} (${formatDateTimeEs(audit.activeVersion.createdAt)})`
        : 'Sin versión oficial emitida todavía',
    },
    {
      section: 'Ubicación / Potencias',
      status: `${installation.nominalPowerMw ?? '—'} MW Nom.`,
      detail: `Ubicación: ${installation.location || '—'} · Potencia Liberada: ${installation.releasedPowerMw ?? '—'} MW`,
    },
    {
      section: 'Recuento Inventario Red',
      status: `${devices.filter((d) => d.role !== 'device_cluster').length} equipos`,
      detail: `${groups.length} armarios/ubicaciones · ${ipAddresses.length} direcciones IPv4 · ${networks.length} subredes CIDR · ${connections.length} enlaces`,
    },
  ];

  if (installation.type === 'wind' || windTurbines.length > 0) {
    summaryRows.push({
      section: 'Parque Eólico / Fauna',
      status: `${windTurbines.length} aerogeneradores`,
      detail: `Tecnólogos: ${(installation.turbineTechnologists ?? []).join(', ') || '—'} · Avifauna: ${installation.avifaunaConfig?.enabled ? 'Activa' : 'No'} · Quirópteros: ${installation.chiropteraConfig?.enabled ? 'Activos' : 'No'}`,
    });
  }

  for (const chk of audit.checks) {
    summaryRows.push({
      section: chk.title,
      status:
        chk.status === 'ok'
          ? 'CORRECTO'
          : chk.status === 'acknowledged'
            ? 'COMPROBADO / VALIDADO'
            : chk.status === 'warning'
              ? 'AVISO'
              : 'ERROR A REVISAR',
      detail:
        chk.details.length > 0
          ? `${chk.summary} (${chk.details.join(' | ')})`
          : chk.summary,
    });
  }
  appendZebraRows(wsSummary, summaryRows);

  // Pestaña 2: Inventario y Armarios
  const wsInv = wb.addWorksheet('2_Inventario_y_Armarios');
  styleWorkbookSheetHeader(
    wsInv,
    `INVENTARIO DE DISPOSITIVOS Y ARMARIOS — ${installation.name}`,
    subtitleScope,
    [
      { header: 'DISPOSITIVO', key: 'name', width: 26 },
      { header: 'TIPO / ROL TÉCNICO', key: 'role', width: 28 },
      { header: 'ARMARIO / UBICACIÓN', key: 'group', width: 24 },
      { header: 'PROVEEDOR', key: 'vendor', width: 18 },
      { header: 'MODELO', key: 'model', width: 18 },
      { header: 'Nº SERIE', key: 'serial', width: 18 },
      { header: 'DIRECCIONES IP', key: 'ips', width: 32 },
      { header: 'OBSERVACIONES', key: 'notes', width: 32 },
    ]
  );

  const ipsByDev = new Map<string, string[]>();
  for (const ip of ipAddresses) {
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push(`${ip.address}/${ip.prefixLength}`);
    ipsByDev.set(ip.deviceId, arr);
  }

  const sortedDevs = devices
    .filter((d) => d.role !== 'device_cluster')
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  appendZebraRows(
    wsInv,
    sortedDevs.map((d) => ({
      name: d.name,
      role: getSafeRoleName(d.role),
      group: d.groupId ? grpMap.get(d.groupId) ?? '—' : 'Sin armario',
      vendor: d.vendor || '—',
      model: d.model || '—',
      serial: d.serialNumber || '—',
      ips: (ipsByDev.get(d.id) ?? []).join(', ') || '—',
      notes: d.notes || '',
    }))
  );

  // Pestaña 3: Direccionamiento IPv4 y VLANs
  const wsIps = wb.addWorksheet('3_Direccionamiento_IP');
  styleWorkbookSheetHeader(
    wsIps,
    `DIRECCIONAMIENTO IPv4, MÁSCARAS, GATEWAYS Y VLANs — ${installation.name}`,
    subtitleScope,
    [
      { header: 'DIRECCIÓN IPv4', key: 'ip', width: 18 },
      { header: 'PREFIJO / MÁSCARA', key: 'mask', width: 22 },
      { header: 'GATEWAY', key: 'gw', width: 18 },
      { header: 'DISPOSITIVO', key: 'device', width: 24 },
      { header: 'CATEGORÍA', key: 'cat', width: 22 },
      { header: 'VRF / ÁMBITO', key: 'vrf', width: 14 },
      { header: 'VLAN', key: 'vlan', width: 10 },
      { header: 'SUBRED ASOCIADA', key: 'subnet', width: 24 },
      { header: 'NOTAS', key: 'notes', width: 28 },
    ]
  );

  const sortedIps = [...ipAddresses].sort((a, b) => a.ipInt - b.ipInt);
  appendZebraRows(
    wsIps,
    sortedIps.map((ip) => {
      const net = ip.networkId ? netMap.get(ip.networkId) : undefined;
      return {
        ip: ip.address,
        mask: `/${ip.prefixLength} (${prefixToMask(ip.prefixLength)})`,
        gw: ip.gateway || '—',
        device: devMap.get(ip.deviceId) ?? '—',
        cat: IP_CATEGORY_LABELS[ip.category],
        vrf: ip.vrfScope || '—',
        vlan: ip.vlanId ?? net?.vlanId ?? '—',
        subnet: net ? `${net.name} (${net.cidr})` : '—',
        notes: ip.notes || '',
      };
    })
  );

  // Pestaña 4: Matriz de Conexiones
  const wsConns = wb.addWorksheet('4_Matriz_Conexiones');
  styleWorkbookSheetHeader(
    wsConns,
    `MATRIZ DE CONEXIONES FÍSICAS Y LÓGICAS — ${installation.name}`,
    subtitleScope,
    [
      { header: 'EQUIPO ORIGEN', key: 'srcDev', width: 24 },
      { header: 'BOCA ORIGEN', key: 'srcPort', width: 16 },
      { header: 'EQUIPO DESTINO', key: 'tgtDev', width: 24 },
      { header: 'BOCA DESTINO', key: 'tgtPort', width: 16 },
      { header: 'MEDIO', key: 'medium', width: 18 },
      { header: 'PROTOCOLO / ETIQUETA', key: 'proto', width: 22 },
      { header: 'ESTADO VALIDACIÓN', key: 'state', width: 20 },
      { header: 'OBSERVACIONES', key: 'notes', width: 28 },
    ]
  );

  appendZebraRows(
    wsConns,
    connections.map((c) => ({
      srcDev: devMap.get(c.sourceDeviceId) ?? c.sourceDeviceId.slice(0, 8),
      srcPort: c.sourcePortLabel || '—',
      tgtDev: devMap.get(c.targetDeviceId) ?? c.targetDeviceId.slice(0, 8),
      tgtPort: c.targetPortLabel || '—',
      medium: CONNECTION_MEDIUM_LABELS[c.mediumType],
      proto:
        [c.isNatLink ? 'NAT' : '', c.protocolLabel ?? '', c.label ?? '']
          .filter(Boolean)
          .join(' · ') || '—',
      state: CONNECTION_STATE_LABELS[c.validationState],
      notes: c.notes || '',
    }))
  );

  // Pestaña 5 (Eólica): Aerogeneradores
  if (installation.type === 'wind' || windTurbines.length > 0) {
    const wsTb = wb.addWorksheet('5_Aerogeneradores');
    styleWorkbookSheetHeader(
      wsTb,
      `PARQUE DE AEROGENERADORES Y SISTEMAS AMBIENTALES — ${installation.name}`,
      subtitleScope,
      [
        { header: 'MÁQUINA', key: 'num', width: 14 },
        { header: 'TECNÓLOGO', key: 'tech', width: 18 },
        { header: 'MODELO', key: 'model', width: 16 },
        { header: 'TIPO PLC', key: 'plc', width: 18 },
        { header: 'VERSIÓN SW', key: 'sw', width: 15 },
        { header: 'VERSIÓN ALARMAS', key: 'alarms', width: 17 },
        { header: 'AVIFAUNA', key: 'avi', width: 22 },
        { header: 'QUIRÓPTEROS', key: 'chiro', width: 22 },
        { header: 'OBSERVACIONES', key: 'notes', width: 28 },
      ]
    );

    const sortedTb = [...windTurbines].sort((a, b) =>
      a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
    );
    appendZebraRows(
      wsTb,
      sortedTb.map((t) => ({
        num: t.turbineNumber,
        tech: t.technologist || '—',
        model: t.model || '—',
        plc: t.plcType || '—',
        sw: t.swVersion || '—',
        alarms: t.alarmsVersion || '—',
        avi:
          t.avifaunaMode === 'auto'
            ? `Automática${t.avifaunaTechnologist ? ` (${t.avifaunaTechnologist})` : ''}`
            : t.avifaunaMode === 'manual'
              ? 'Manual'
              : 'No',
        chiro: t.hasChiroptera
          ? `Sí${t.chiropteraTechnologist ? ` (${t.chiropteraTechnologist})` : ''}`
          : 'No',
        notes: t.notes || '',
      }))
    );
  }

  // Pestaña final: Historial de Versiones Oficiales
  const wsVer = wb.addWorksheet('Historial_Versiones');
  styleWorkbookSheetHeader(
    wsVer,
    `HISTORIAL DE VERSIONES VALIDADAS OFICIALES — ${installation.name}`,
    subtitleScope,
    [
      { header: 'VERSIÓN', key: 'ver', width: 14 },
      { header: 'FECHA EMISIÓN (ESPAÑA)', key: 'date', width: 24 },
      { header: 'ACTIVA', key: 'active', width: 14 },
      { header: 'NOTA / RESUMEN DE VALIDACIÓN', key: 'summary', width: 72 },
    ]
  );

  appendZebraRows(
    wsVer,
    allVersions.map((v) => ({
      ver: `v${v.versionNumber}`,
      date: formatDateTimeEs(v.createdAt),
      active: installation.activeValidatedVersionId === v.id ? 'SÍ (ACTIVA)' : 'Histórica',
      summary: v.summary,
    }))
  );

  const safeSlug = installation.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const stamp = getSpainFileTimestamp(false);
  return {
    workbook: wb,
    suggestedFileName: `Dossier_Tecnico_${safeSlug}_${versionTag}_${stamp}.xlsx`,
  };
}

export async function exportInstallationTechnicalDossierExcel(params: {
  installationId: string;
  sourceVersionId?: 'live' | string;
  database?: PSPnetDatabase;
}): Promise<string> {
  const { workbook, suggestedFileName } =
    await buildInstallationTechnicalDossierWorkbook(params);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedFileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  return suggestedFileName;
}

/**
 * Exporta el Dossier Técnico Consolidado de la instalación en formato PDF A4 apaisado multi-sección.
 */
export async function exportInstallationTechnicalDossierPdf(params: {
  installationId: string;
  sourceVersionId?: 'live' | string;
  database?: PSPnetDatabase;
}): Promise<string> {
  const { installationId, sourceVersionId = 'live', database = db } = params;

  let bundle: SnapshotBundleData;
  let versionLabel = 'Estado Actual en Vivo';
  let fileVersionSlug = 'Estado_Actual';

  if (sourceVersionId !== 'live') {
    const ver = await database.validationVersions.get(sourceVersionId);
    if (!ver) throw new Error('Versión validada no encontrada.');
    bundle = extractBundleFromVersion(ver);
    versionLabel = `Version Validada Oficial v${ver.versionNumber} (${formatDateTimeEs(ver.createdAt)})`;
    fileVersionSlug = `v${ver.versionNumber}_Validada`;
  } else {
    bundle = await loadLiveBundle(installationId, database);
  }

  const audit = await evaluateInstallationValidationChecklist(
    installationId,
    database
  );

  const { installation, groups, devices, ipAddresses, connections, windTurbines } =
    bundle;
  const grpMap = new Map(groups.map((g) => [g.id, g.name]));
  const devMap = new Map(devices.map((d) => [d.id, d.name]));

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const usableW = pageW - margin * 2;
  let pageNum = 1;

  const drawPageBanner = (sectionSubtitle: string) => {
    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin, margin, usableW, 18, 2, 2, 'F');
    pdf.setTextColor(16, 185, 129);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(
      `PSPnet Manager  |  Dossier Tecnico Consolidado — ${installation.name}`,
      margin + 4,
      margin + 6.5
    );

    pdf.setTextColor(241, 245, 249);
    pdf.setFontSize(8.5);
    pdf.text(sectionSubtitle, margin + 4, margin + 11.8);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(203, 213, 225);
    pdf.text(
      `${INSTALLATION_TYPE_LABELS[installation.type]}  |  Estado: ${VALIDATION_STATUS_LABELS[installation.status]}  |  ${versionLabel}`,
      margin + 4,
      margin + 16
    );

    pdf.text(`Pag. ${pageNum}`, pageW - margin - 4, margin + 6.5, {
      align: 'right',
    });
  };

  // PÁGINA 1: Resumen Ejecutivo + Checklist de Auditoría Pre-Validación
  drawPageBanner('1. Ficha Maestra y Auditoria Tecnica de Validacion');
  let y = margin + 23;

  pdf.setFillColor(241, 245, 249);
  pdf.roundedRect(margin, y, usableW, 16, 1.5, 1.5, 'F');
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.text(
    `Siglas: ${installation.code || '—'}   |   Ubicacion: ${installation.location || '—'}   |   Pot. Nominal: ${installation.nominalPowerMw ?? '—'} MW   |   Pot. Liberada: ${installation.releasedPowerMw ?? '—'} MW`,
    margin + 3,
    y + 6
  );
  pdf.setFont('helvetica', 'normal');
  pdf.text(
    `Equipos: ${devices.filter((d) => d.role !== 'device_cluster').length}   |   Armarios: ${groups.length}   |   Direcciones IPv4: ${ipAddresses.length}   |   Enlaces: ${connections.length}   |   Aerogeneradores: ${windTurbines.length}`,
    margin + 3,
    y + 12
  );
  y += 21;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Resultado del Checklist Automatico de Consistencia:', margin, y);
  y += 5;

  for (const chk of audit.checks) {
    if (y + 12 > pageH - margin) {
      pdf.addPage('a4', 'landscape');
      pageNum += 1;
      drawPageBanner('1. Auditoria Tecnica (continuacion)');
      y = margin + 23;
    }
    const badgeText =
      chk.status === 'ok'
        ? '[OK]'
        : chk.status === 'acknowledged'
          ? '[COMPROBADO]'
          : chk.status === 'warning'
            ? '[AVISO]'
            : '[ERROR]';
    pdf.setFillColor(
      chk.status === 'ok' || chk.status === 'acknowledged' ? 236 : 254,
      chk.status === 'ok' || chk.status === 'acknowledged' ? 253 : chk.status === 'warning' ? 243 : 226,
      chk.status === 'ok' || chk.status === 'acknowledged' ? 245 : chk.status === 'warning' ? 199 : 226
    );
    pdf.roundedRect(margin, y, usableW, 9.5, 1.2, 1.2, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`${badgeText} ${chk.title}: ${chk.summary}`.slice(0, 145), margin + 3, y + 6);
    y += 11.5;
  }

  // Helper de tabla paginada para secciones 2, 3 y 4
  const renderSectionTable = (
    sectionTitle: string,
    cols: Array<{ label: string; widthMm: number }>,
    tableRows: string[][]
  ) => {
    if (tableRows.length === 0) return;
    pdf.addPage('a4', 'landscape');
    pageNum += 1;
    drawPageBanner(sectionTitle);

    const drawColsHeader = (topY: number) => {
      pdf.setFillColor(226, 232, 240);
      pdf.rect(margin, topY, usableW, 7, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.3);
      pdf.setTextColor(15, 23, 42);
      let curX = margin;
      for (const c of cols) {
        pdf.text(c.label, curX + 1.5, topY + 4.8);
        curX += c.widthMm;
      }
    };

    let rowY = margin + 22;
    drawColsHeader(rowY);
    rowY += 7;

    tableRows.forEach((rCells, idx) => {
      if (rowY + 6.6 > pageH - margin) {
        pdf.addPage('a4', 'landscape');
        pageNum += 1;
        drawPageBanner(`${sectionTitle} (continuacion)`);
        rowY = margin + 22;
        drawColsHeader(rowY);
        rowY += 7;
      }
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, rowY, usableW, 6.6, 'F');
      }
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.9);
      pdf.setTextColor(30, 41, 59);
      let curX = margin;
      cols.forEach((c, cIdx) => {
        const maxChars = Math.max(6, Math.floor(c.widthMm / 1.7));
        const txt = (rCells[cIdx] ?? '').slice(0, maxChars);
        pdf.text(txt, curX + 1.5, rowY + 4.5);
        curX += c.widthMm;
      });
      rowY += 6.6;
    });
  };

  // Sección 2: Inventario y Direccionamiento IP
  const ipsByDev = new Map<string, string[]>();
  for (const ip of ipAddresses) {
    const arr = ipsByDev.get(ip.deviceId) ?? [];
    arr.push(`${ip.address}/${ip.prefixLength}${ip.gateway ? ` (GW ${ip.gateway})` : ''}`);
    ipsByDev.set(ip.deviceId, arr);
  }

  const realDevs = devices
    .filter((d) => d.role !== 'device_cluster')
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

  renderSectionTable(
    `2. Inventario de Equipos y Direccionamiento IPv4 (${realDevs.length} equipos)`,
    [
      { label: 'DISPOSITIVO', widthMm: 46 },
      { label: 'TIPO / ROL', widthMm: 48 },
      { label: 'ARMARIO / UBICACION', widthMm: 42 },
      { label: 'PROVEEDOR / MODELO', widthMm: 46 },
      { label: 'DIRECCIONES IPv4 Y GATEWAY', widthMm: 95 },
    ],
    realDevs.map((d) => [
      d.name,
      getSafeRoleName(d.role),
      d.groupId ? grpMap.get(d.groupId) ?? '—' : 'Sin armario',
      [d.vendor, d.model].filter(Boolean).join(' ') || '—',
      (ipsByDev.get(d.id) ?? []).join('  |  ') || '—',
    ])
  );

  // Sección 3: Matriz de Conexiones
  renderSectionTable(
    `3. Matriz de Conexiones Topologicas (${connections.length} enlaces)`,
    [
      { label: 'EQUIPO ORIGEN', widthMm: 56 },
      { label: 'BOCA ORIGEN', widthMm: 30 },
      { label: 'EQUIPO DESTINO', widthMm: 56 },
      { label: 'BOCA DESTINO', widthMm: 30 },
      { label: 'MEDIO / PROTOCOLO', widthMm: 55 },
      { label: 'ESTADO', widthMm: 50 },
    ],
    connections.map((c) => [
      devMap.get(c.sourceDeviceId) ?? '—',
      c.sourcePortLabel || '—',
      devMap.get(c.targetDeviceId) ?? '—',
      c.targetPortLabel || '—',
      `${CONNECTION_MEDIUM_LABELS[c.mediumType]}${c.isNatLink ? ' · NAT' : ''}${c.protocolLabel ? ` · ${c.protocolLabel}` : ''}`,
      CONNECTION_STATE_LABELS[c.validationState],
    ])
  );

  // Sección 4: Aerogeneradores (si aplica)
  if (windTurbines.length > 0) {
    const sortedTb = [...windTurbines].sort((a, b) =>
      a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
    );
    renderSectionTable(
      `4. Parque de Aerogeneradores y Sistemas Ambientales (${sortedTb.length} maquinas)`,
      [
        { label: 'MAQUINA', widthMm: 25 },
        { label: 'TECNOLOGO', widthMm: 38 },
        { label: 'MODELO / PLC', widthMm: 54 },
        { label: 'SW / ALARMAS', widthMm: 48 },
        { label: 'AVIFAUNA', widthMm: 56 },
        { label: 'QUIROPTEROS', widthMm: 56 },
      ],
      sortedTb.map((t) => [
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

  const safeSlug = installation.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `Dossier_Tecnico_${safeSlug}_${fileVersionSlug}_${getSpainFileTimestamp(false)}.pdf`;
  pdf.save(fileName);
  return fileName;
}
