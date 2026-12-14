import { db } from './db';
import { getSpainFileTimestamp } from '../utils/sanitize';
import {
  flushOwnDeviceControlFileToFolder,
  markLocalDeviceSyncedInControl,
  reconcileOwnControlWithFolderHealth,
} from './multiDeviceControl';
import {
  storageMaintenanceRepository,
  type QuickFullSnapshotFile,
} from './repositories/storageMaintenanceRepository';

const HANDLE_DB_NAME = 'PSPnetLocalFolderHandleDB';
const HANDLE_STORE = 'handles';
const FOLDER_KEY = 'backupDirectory';

interface ExtendedDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  values?: () => AsyncIterable<FileSystemHandle>;
}

interface WindowWithPicker extends Window {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<ExtendedDirectoryHandle>;
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithPicker).showDirectoryPicker === 'function'
  );
}

async function openHandleStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(HANDLE_STORE)) {
        idb.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLinkedDirectoryHandle(
  handle: ExtendedDirectoryHandle
): Promise<void> {
  const idb = await openHandleStore();
  await new Promise<void>((resolve, reject) => {
    const tx = idb.transaction(HANDLE_STORE, 'readwrite');
    tx.objectStore(HANDLE_STORE).put(handle, FOLDER_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  idb.close();
}

export async function getLinkedDirectoryHandle(): Promise<ExtendedDirectoryHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const idb = await openHandleStore();
    const res = await new Promise<ExtendedDirectoryHandle | null>((resolve) => {
      const tx = idb.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(FOLDER_KEY);
      req.onsuccess = () =>
        resolve((req.result as ExtendedDirectoryHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
    idb.close();
    return res;
  } catch {
    return null;
  }
}

export async function pickAndLinkLocalBackupFolder(): Promise<ExtendedDirectoryHandle> {
  const win = window as WindowWithPicker;
  if (!win.showDirectoryPicker) {
    throw new Error(
      'Tu navegador no soporta vincular carpetas locales directamente. Usa Chrome o Edge, o busca el archivo manualmente.'
    );
  }
  const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
  await saveLinkedDirectoryHandle(handle);
  await flushOwnDeviceControlFileToFolder(false);
  return handle;
}

export type SyncStoreKey =
  | 'installations'
  | 'groups'
  | 'devices'
  | 'windTurbines'
  | 'interfaces'
  | 'networks'
  | 'ipAddresses'
  | 'connections'
  | 'diagrams'
  | 'diagnosticSessions'
  | 'appSettings';

export interface FieldDiffEntry {
  fieldKey: string;
  fieldLabel: string;
  appValue: string;
  jsonValue: string;
  isDifferent: boolean;
}

export interface EntityDiffCounter {
  label: string;
  onlyInApp: number;
  onlyInJson: number;
  modified: number;
  totalDiffs: number;
}

export interface DiscrepancyItemDetail {
  id: string;
  storeKey: SyncStoreKey;
  entityId: string;
  category: string;
  elementName: string;
  installationName: string;
  state: 'only_in_app' | 'only_in_json' | 'modified';
  changedFieldsSummary: string;
  appUpdatedAt?: string;
  jsonUpdatedAt?: string;
  professionalDetail: string;
  fieldDiffs: FieldDiffEntry[];
}

export interface DetailedDiscrepancyReport {
  identicalData: boolean;
  totalDiscrepancies: number;
  summaryLines: string[];
  categories: EntityDiffCounter[];
  items: DiscrepancyItemDetail[];
}

const HUMAN_FIELD_LABELS: Record<string, string> = {
  name: 'Nombre',
  code: 'Siglas / Código',
  type: 'Tipología',
  location: 'Ubicación',
  status: 'Estado de validación',
  nominalPowerMw: 'Potencia Nominal (MW)',
  releasedPowerMw: 'Potencia Liberada (MW)',
  turbineCount: 'Nº Aerogeneradores',
  turbineTechnologists: 'Tecnólogos Eólicos',
  turbineTechAssignments: 'Reparto Aeros por Tecnólogo',
  isHeaderSubstation: 'SET de Cabecera',
  evacuationSubstationId: 'SET de Evacuación Asociada',
  evacuationSubstationName: 'SET de Evacuación (Manual)',
  pvConfig: 'Configuración Fotovoltaica (CTs/Trackers)',
  avifaunaConfig: 'Configuración Avifauna',
  chiropteraConfig: 'Configuración Quirópteros',
  role: 'Tipo / Rol técnico',
  vendor: 'Proveedor / Fabricante',
  model: 'Modelo',
  serialNumber: 'Nº de Serie',
  groupId: 'Armario / Ubicación',
  parentDeviceId: 'Equipo Anfitrión',
  clusterParentId: 'Agrupación Contenedora',
  natFirewallDeviceId: 'Firewall NAT Asociado',
  iconOverride: 'Icono Estándar Individual',
  realisticIconOverride: 'Icono Realista 3D Individual',
  textColorOverride: 'Color de Texto Individual',
  isHidden: 'Oculto en Esquemas',
  isVirtual: 'Máquina Virtual',
  incomingPorts: 'Puertos Entrantes',
  outgoingPorts: 'Puertos Salientes',
  externalAccess: 'Acceso Externo',
  turbineNumber: 'Nº Máquina Aero',
  technologist: 'Tecnólogo Máquina',
  plcType: 'Tipo de PLC',
  swVersion: 'Versión SW',
  alarmsVersion: 'Versión Alarmas',
  avifaunaMode: 'Modo Avifauna',
  avifaunaTechnologist: 'Tecnólogo Avifauna',
  hasChiroptera: 'Sistema Quirópteros',
  chiropteraTechnologist: 'Tecnólogo Quirópteros',
  address: 'Dirección IPv4',
  prefixLength: 'Prefijo / Máscara CIDR',
  gateway: 'Gateway / Puerta de enlace',
  category: 'Categoría de IP',
  vrfScope: 'Ámbito / VRF',
  vlanId: 'VLAN ID',
  networkId: 'Subred Asociada',
  interfaceId: 'Interfaz Asociada',
  cidr: 'Rango CIDR',
  subsystem: 'Subsistema',
  defaultGateway: 'Gateway por Defecto',
  vlanTag: 'Etiqueta VLAN',
  colorOverride: 'Color Personalizado',
  kind: 'Clase de Puerto',
  portLabel: 'Etiqueta de Boca',
  vlanMode: 'Modo VLAN (Access/Trunk)',
  nativeVlanId: 'VLAN Nativa',
  protocolLabel: 'Protocolo',
  validationState: 'Estado Confirmación',
  sourceDeviceId: 'Dispositivo Origen',
  sourcePortLabel: 'Boca Origen',
  targetDeviceId: 'Dispositivo Destino',
  targetPortLabel: 'Boca Destino',
  mediumType: 'Medio Físico (ETH/FO/Serie)',
  isNatLink: 'Enlace NAT',
  label: 'Etiqueta Visible',
  collapsed: 'Armario Contraído',
  hidden: 'Oculto',
  viewMode: 'Modo Activo de Esquema',
  nodeLayouts: 'Posiciones (Con Armarios)',
  nodeLayoutsNoCabinets: 'Posiciones (Sin Armarios)',
  nodeLayoutsSimple: 'Posiciones (Esquema Simple)',
  edgeLayouts: 'Uniones/Estilos (Con Armarios)',
  edgeLayoutsNoCabinets: 'Uniones/Estilos (Sin Armarios)',
  edgeLayoutsSimple: 'Uniones/Estilos (Esquema Simple)',
  busSegments: 'Barras LAN / VLAN',
  freeRealisticNodes: 'Iconos Realistas Libres (WAN)',
  freeRealisticLinks: 'Líneas de Iconos Libres',
  clusterRealisticIcons: 'Iconos 3D de Conjuntos',
  cabinetStyles: 'Estilos de Recuadros de Armarios',
  lockedModes: 'Modos Validados/Bloqueados',
  theme: 'Tema Visual (Claro/Oscuro)',
  pdfDefaultTheme: 'Tema PDF por Defecto',
  clusterBoxColorHex: 'Color Recuadros Combinados',
  freeLinkDefaultColorHex: 'Color Líneas Iconos Libres',
  cabinetDefaultColorHex: 'Color Predeterminado Armarios',
  cabinetDefaultBorderStyle: 'Borde Predeterminado Armarios',
  techLogoDisplayStyle: 'Formato Global Logos Tecnólogos',
  installationTypeColors: 'Colores por Tipología',
  subnetColorRules: 'Reglas Globales de Color CIDR',
  roleDefaultIcons: 'Iconos Estándar por Tipo',
  realisticRoleIcons: 'Iconos Realistas por Tipo',
  customDeviceTypes: 'Tipos de Dispositivo Manuales',
  customRealisticIcons: 'Iconos Realistas Manuales',
  symptom: 'Síntoma Diagnosticado',
  sessionStatus: 'Estado de Sesión',
  resolutionSummary: 'Resumen de Resolución',
  checks: 'Pasos de Comprobación',
  notes: 'Observaciones / Notas',
  customFields: 'Campos Personalizados',
};

const IGNORED_META_KEYS = new Set([
  'id',
  'installationId',
  'createdAt',
  'updatedAt',
  'initializedAt',
  'lastBackupAt',
  'ipInt',
  'networkInt',
  'broadcastInt',
  'viewport',
  'sortOrder',
  'appVersion',
  'schemaVersion',
  'persistentStorageGranted',
]);

function getHumanItemLabel(
  storeKey: SyncStoreKey,
  category: string,
  item: Record<string, unknown>,
  devNameMap: Map<string, string>
): string {
  if (storeKey === 'appSettings') {
    return 'Ajustes Globales de Administración';
  }
  if (typeof item.symptom === 'string' && item.symptom.trim()) {
    return `Diagnóstico: ${item.symptom.slice(0, 48)}`;
  }
  if (typeof item.name === 'string' && item.name.trim()) return item.name;
  if (typeof item.turbineNumber === 'string' && item.turbineNumber.trim()) {
    return `Aero ${item.turbineNumber}`;
  }
  if (typeof item.address === 'string') {
    const owner = devNameMap.get(String(item.deviceId ?? ''));
    return `${item.address}/${item.prefixLength ?? 24}${owner ? ` (${owner})` : ''}`;
  }
  if (typeof item.cidr === 'string') return item.cidr;
  if (item.sourceDeviceId && item.targetDeviceId) {
    const s = devNameMap.get(String(item.sourceDeviceId)) ?? 'Equipo A';
    const t = devNameMap.get(String(item.targetDeviceId)) ?? 'Equipo B';
    return `Enlace ${s} ↔ ${t}`;
  }
  return `${category} #${String(item.id ?? '').slice(0, 8)}`;
}

function summarizeDiagramLayoutObject(
  fieldKey: string,
  val: unknown,
  devNameMap: Map<string, string>,
  grpNameMap: Map<string, string>
): string {
  if (!val || typeof val !== 'object') return '—';
  if (Array.isArray(val)) {
    if (val.length === 0) return 'Ninguno (0)';
    const names = val
      .slice(0, 4)
      .map((x) =>
        x && typeof x === 'object'
          ? String((x as Record<string, unknown>).label ?? (x as Record<string, unknown>).id ?? '')
          : String(x)
      )
      .filter(Boolean);
    return `${val.length} elem.${names.length ? `: ${names.join(', ')}` : ''}`;
  }

  const rec = val as Record<string, Record<string, unknown>>;
  const keys = Object.keys(rec);
  if (keys.length === 0) return 'Sin posiciones guardadas';

  if (fieldKey.startsWith('nodeLayouts')) {
    const sample = keys.slice(0, 5).map((k) => {
      const entry = rec[k];
      const eName =
        devNameMap.get(k) ?? grpNameMap.get(k) ?? k.slice(0, 8);
      return `${eName} (${entry?.x ?? 0}, ${entry?.y ?? 0}${entry?.width ? ` · ${entry.width}×${entry.height}` : ''})`;
    });
    return `${keys.length} nodos ubicados — ${sample.join(' · ')}${keys.length > 5 ? ' …' : ''}`;
  }

  if (fieldKey.startsWith('edgeLayouts')) {
    return `${keys.length} línea(s) con puntos o estilo personalizado`;
  }

  return JSON.stringify(val);
}

function formatReadableFieldValue(
  fieldKey: string,
  val: unknown,
  ctx: {
    instNameMap: Map<string, string>;
    devNameMap: Map<string, string>;
    grpNameMap: Map<string, string>;
  }
): string {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Sí' : 'No';
  if (typeof val === 'number') return String(val);

  if (typeof val === 'string') {
    if (fieldKey === 'groupId') {
      return ctx.grpNameMap.get(val) ?? val;
    }
    if (
      fieldKey === 'deviceId' ||
      fieldKey === 'parentDeviceId' ||
      fieldKey === 'sourceDeviceId' ||
      fieldKey === 'targetDeviceId' ||
      fieldKey === 'natFirewallDeviceId' ||
      fieldKey === 'clusterParentId'
    ) {
      return ctx.devNameMap.get(val) ?? val;
    }
    if (fieldKey === 'evacuationSubstationId') {
      return ctx.instNameMap.get(val) ?? val;
    }
    if (val.startsWith('data:image/')) {
      return `[Imagen personalizada (${Math.round(val.length / 1024)} KB)]`;
    }
    return val;
  }

  if (Array.isArray(val)) {
    if (val.length === 0) return '—';
    if (val.every((x) => typeof x === 'string' || typeof x === 'number')) {
      return val.join(', ');
    }
    return summarizeDiagramLayoutObject(fieldKey, val, ctx.devNameMap, ctx.grpNameMap);
  }

  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if (
      fieldKey.startsWith('nodeLayouts') ||
      fieldKey.startsWith('edgeLayouts')
    ) {
      return summarizeDiagramLayoutObject(
        fieldKey,
        val,
        ctx.devNameMap,
        ctx.grpNameMap
      );
    }
    if (fieldKey === 'pvConfig') {
      return `CTs: ${rec.ctCount ?? 0} · Inversores: ${rec.invertersCount ?? 0} · Trackers: ${rec.trackersCount ?? 0}`;
    }
    if (fieldKey === 'avifaunaConfig') {
      if (!rec.enabled) return 'Desactivada';
      const autoTxt = rec.allTurbinesAuto
        ? 'Todos Auto'
        : rec.autoTurbinesList
          ? `Auto [${rec.autoTurbinesList}]`
          : '';
      const manTxt = rec.allTurbinesManual
        ? 'Todos Manual'
        : rec.manualTurbinesList
          ? `Manual [${rec.manualTurbinesList}]`
          : '';
      const techTxt = rec.autoTechnologist ? ` (${rec.autoTechnologist})` : '';
      return [autoTxt, manTxt].filter(Boolean).join(' · ') + techTxt || 'Activa';
    }
    if (fieldKey === 'chiropteraConfig') {
      if (!rec.enabled) return 'Desactivado';
      const listTxt = rec.allTurbinesAuto
        ? 'Todos los aeros'
        : `[${rec.autoTurbinesList ?? ''}]`;
      return `${listTxt}${rec.technologist ? ` (${rec.technologist})` : ''}`;
    }
    const entries = Object.entries(rec).filter(
      ([, v]) => v !== undefined && v !== '' && v !== false
    );
    if (entries.length === 0) return '—';
    return entries
      .slice(0, 6)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(' · ');
  }

  return String(val);
}

interface DiffHumanContext {
  instNameMap: Map<string, string>;
  devNameMap: Map<string, string>;
  grpNameMap: Map<string, string>;
  connNameMap: Map<string, string>;
}

const MODE_HUMAN_LABELS: Record<string, string> = {
  with_cabinets: 'Con Armarios',
  without_cabinets: 'Sin Armarios',
  simple: 'Esquema Simple',
};

const DASH_HUMAN_LABELS: Record<string, string> = {
  solid: 'continuo',
  dashed: 'discontinuo',
  dotted: 'punteado',
};

const LAYER_FLAG_HUMAN_LABELS: Record<string, string> = {
  showDeviceNames: 'Nombres',
  showDeviceIps: 'IPs',
  showLineLabels: 'Texto en líneas',
  showInterfaces: 'Puertos ETH',
  showVlans: 'VLANs',
  showNatIps: 'NAT',
  showSuggestedLinks: 'Sugeridos',
  showUnconnectedDevices: 'Sin conexión',
};

function explainDiagramFieldDifference(
  fieldKey: string,
  appVal: unknown,
  jsonVal: unknown,
  appDiagramRaw: Record<string, unknown> | undefined,
  jsonDiagramRaw: Record<string, unknown> | undefined,
  ctx: DiffHumanContext
): {
  shortSummary: string;
  appText: string;
  jsonText: string;
} | null {
  // 1. Posiciones y tamaños de dispositivos y armarios (nodeLayouts / nodeLayoutsNoCabinets / nodeLayoutsSimple)
  if (fieldKey.startsWith('nodeLayouts')) {
    const modeTitle =
      fieldKey === 'nodeLayoutsSimple'
        ? 'Esquema Simple'
        : fieldKey === 'nodeLayoutsNoCabinets'
          ? 'Sin Armarios'
          : 'Con Armarios';

    const aRec = (appVal && typeof appVal === 'object' ? appVal : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const jRec = (jsonVal && typeof jsonVal === 'object' ? jsonVal : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const allIds = Array.from(
      new Set([...Object.keys(aRec), ...Object.keys(jRec)])
    );

    const movedNames: string[] = [];
    const resizedNames: string[] = [];
    const visChangedNames: string[] = [];
    const appDetails: string[] = [];
    const jsonDetails: string[] = [];

    for (const id of allIds) {
      const aNode = aRec[id];
      const jNode = jRec[id];
      if (JSON.stringify(aNode ?? null) === JSON.stringify(jNode ?? null)) {
        continue;
      }
      const name =
        ctx.devNameMap.get(id) ??
        ctx.grpNameMap.get(id) ??
        `Elemento ${id.slice(0, 6)}`;
      const isCabinet = ctx.grpNameMap.has(id) || aNode?.entityKind === 'group' || jNode?.entityKind === 'group';
      const prefix = isCabinet ? `Armario «${name}»` : `«${name}»`;

      if (aNode && !jNode) {
        movedNames.push(name);
        appDetails.push(
          `${prefix}: ubicado en posición (X:${aNode.x}, Y:${aNode.y})`
        );
        jsonDetails.push(`${prefix}: aún no tenía posición guardada en este modo`);
        continue;
      }
      if (!aNode && jNode) {
        movedNames.push(name);
        appDetails.push(`${prefix}: sin posición personalizada en la App`);
        jsonDetails.push(
          `${prefix}: estaba ubicado en (X:${jNode.x}, Y:${jNode.y})`
        );
        continue;
      }
      if (aNode && jNode) {
        const posChanged = aNode.x !== jNode.x || aNode.y !== jNode.y;
        const sizeChanged =
          aNode.width !== jNode.width || aNode.height !== jNode.height;
        const hidChanged = Boolean(aNode.hidden) !== Boolean(jNode.hidden);

        if (posChanged) movedNames.push(name);
        if (sizeChanged) resizedNames.push(name);
        if (hidChanged) visChangedNames.push(name);

        const aParts: string[] = [];
        const jParts: string[] = [];
        if (posChanged) {
          aParts.push(`movido a (X:${aNode.x}, Y:${aNode.y})`);
          jParts.push(`estaba en (X:${jNode.x}, Y:${jNode.y})`);
        }
        if (sizeChanged) {
          aParts.push(
            `tamaño ${aNode.width ?? 'auto'}×${aNode.height ?? 'auto'} px`
          );
          jParts.push(
            `tamaño ${jNode.width ?? 'auto'}×${jNode.height ?? 'auto'} px`
          );
        }
        if (hidChanged) {
          aParts.push(aNode.hidden ? 'oculto' : 'visible');
          jParts.push(jNode.hidden ? 'oculto' : 'visible');
        }
        appDetails.push(`${prefix}: ${aParts.join(', ') || 'ajustado'}`);
        jsonDetails.push(`${prefix}: ${jParts.join(', ') || 'estado previo'}`);
      }
    }

    const summaryChunks: string[] = [];
    if (movedNames.length > 0) {
      summaryChunks.push(
        `se ha movido ${movedNames.slice(0, 3).map((n) => `«${n}»`).join(', ')}${movedNames.length > 3 ? ` (+${movedNames.length - 3})` : ''}`
      );
    }
    if (resizedNames.length > 0) {
      summaryChunks.push(
        `cambiado tamaño de ${resizedNames.slice(0, 2).map((n) => `«${n}»`).join(', ')}`
      );
    }
    if (visChangedNames.length > 0) {
      summaryChunks.push(
        `visibilidad cambiada en ${visChangedNames.slice(0, 2).map((n) => `«${n}»`).join(', ')}`
      );
    }

    return {
      shortSummary: `${modeTitle}: ${summaryChunks.join(' y ') || 'disposición visual actualizada'}`,
      appText: appDetails.slice(0, 8).join('  |  ') + (appDetails.length > 8 ? ' …' : ''),
      jsonText: jsonDetails.slice(0, 8).join('  |  ') + (jsonDetails.length > 8 ? ' …' : ''),
    };
  }

  // 2. Uniones manuales, colores/estilos de línea y posición de etiquetas (edgeLayouts*)
  if (fieldKey.startsWith('edgeLayouts')) {
    const modeTitle =
      fieldKey === 'edgeLayoutsSimple'
        ? 'Esquema Simple'
        : fieldKey === 'edgeLayoutsNoCabinets'
          ? 'Sin Armarios'
          : 'Con Armarios';

    const aRec = (appVal && typeof appVal === 'object' ? appVal : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const jRec = (jsonVal && typeof jsonVal === 'object' ? jsonVal : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const allIds = Array.from(
      new Set([...Object.keys(aRec), ...Object.keys(jRec)])
    );

    const shortParts: string[] = [];
    const appDetails: string[] = [];
    const jsonDetails: string[] = [];

    const describeEdgeEntry = (entry?: Record<string, unknown>): string => {
      if (!entry) return 'Automático por defecto (sin estilo ni puntos forzados)';
      const st = (entry.styleOverride ?? {}) as Record<string, unknown>;
      const bits: string[] = [];
      if (st.strokeColor) bits.push(`color ${String(st.strokeColor)}`);
      if (st.dashStyle) {
        bits.push(`trazo ${DASH_HUMAN_LABELS[String(st.dashStyle)] ?? String(st.dashStyle)}`);
      }
      if (st.strokeWidth !== undefined) bits.push(`grosor ${st.strokeWidth} px`);
      if (st.animated) bits.push('animación activa');
      if (
        st.centerLabelPosRatio !== undefined ||
        st.sourcePillPosRatio !== undefined ||
        st.targetPillPosRatio !== undefined
      ) {
        bits.push('etiqueta desplazada sobre la línea');
      }
      if (entry.manualSourceHandle || entry.manualTargetHandle) {
        bits.push('punto de unión fijado manualmente');
      }
      return bits.length > 0 ? bits.join(', ') : 'Automático por defecto';
    };

    for (const cid of allIds) {
      const aE = aRec[cid];
      const jE = jRec[cid];
      if (JSON.stringify(aE ?? null) === JSON.stringify(jE ?? null)) continue;

      const cName = ctx.connNameMap.get(cid) ?? `Línea #${cid.slice(0, 6)}`;
      const aSt = (aE?.styleOverride ?? {}) as Record<string, unknown>;
      const jSt = (jE?.styleOverride ?? {}) as Record<string, unknown>;

      const whatChanged: string[] = [];
      if (aSt.strokeColor !== jSt.strokeColor) whatChanged.push('color');
      if (aSt.dashStyle !== jSt.dashStyle) whatChanged.push('tipo de trazo');
      if (aSt.strokeWidth !== jSt.strokeWidth) whatChanged.push('grosor');
      if (Boolean(aSt.animated) !== Boolean(jSt.animated)) whatChanged.push('animación');
      if (
        aSt.centerLabelPosRatio !== jSt.centerLabelPosRatio ||
        aSt.sourcePillPosRatio !== jSt.sourcePillPosRatio ||
        aSt.targetPillPosRatio !== jSt.targetPillPosRatio
      ) {
        whatChanged.push('posición de etiqueta en la línea');
      }
      if (
        aE?.manualSourceHandle !== jE?.manualSourceHandle ||
        aE?.manualTargetHandle !== jE?.manualTargetHandle
      ) {
        whatChanged.push('punto de unión');
      }

      shortParts.push(
        `${cName} (${whatChanged.join(', ') || 'estilo restaurado'})`
      );
      appDetails.push(`${cName}: ${describeEdgeEntry(aE)}`);
      jsonDetails.push(`${cName}: ${describeEdgeEntry(jE)}`);
    }

    return {
      shortSummary: `${modeTitle}: cambio en línea ${shortParts.slice(0, 2).join(' · ')}${shortParts.length > 2 ? ` (+${shortParts.length - 2})` : ''}`,
      appText: appDetails.join('  |  ') || 'Estilo por defecto',
      jsonText: jsonDetails.join('  |  ') || 'Estilo por defecto',
    };
  }

  // 3. Iconos realistas libres y Logos de Tecnólogos (freeRealisticNodes)
  if (fieldKey === 'freeRealisticNodes') {
    const aArr = (Array.isArray(appVal) ? appVal : []) as Array<
      Record<string, unknown>
    >;
    const jArr = (Array.isArray(jsonVal) ? jsonVal : []) as Array<
      Record<string, unknown>
    >;
    const aMap = new Map(aArr.map((x) => [String(x.id), x]));
    const jMap = new Map(jArr.map((x) => [String(x.id), x]));
    const allIds = Array.from(new Set([...aMap.keys(), ...jMap.keys()]));

    const actions: string[] = [];
    const appDetails: string[] = [];
    const jsonDetails: string[] = [];

    for (const id of allIds) {
      const aF = aMap.get(id);
      const jF = jMap.get(id);
      if (JSON.stringify(aF ?? null) === JSON.stringify(jF ?? null)) continue;

      if (aF && !jF) {
        actions.push(`añadido icono libre «${aF.label}»`);
        appDetails.push(`«${aF.label}»: insertado en el esquema`);
        jsonDetails.push(`«${aF.label}»: no existía en el JSON`);
      } else if (!aF && jF) {
        actions.push(`eliminado icono libre «${jF.label}»`);
        appDetails.push(`«${jF.label}»: eliminado en la App`);
        jsonDetails.push(`«${jF.label}»: existía en el JSON`);
      } else if (aF && jF) {
        const subChanges: string[] = [];
        if (aF.label !== jF.label) {
          subChanges.push(`renombrado de «${jF.label}» a «${aF.label}»`);
        }
        if (aF.iconSpec !== jF.iconSpec) {
          subChanges.push('cambiado su icono/logo');
        }
        if (
          JSON.stringify(aF.positionsByMode ?? {}) !==
          JSON.stringify(jF.positionsByMode ?? {})
        ) {
          const aPos = (aF.positionsByMode ?? {}) as Record<
            string,
            { x?: number; y?: number }
          >;
          const jPos = (jF.positionsByMode ?? {}) as Record<
            string,
            { x?: number; y?: number }
          >;
          const movedModes = Object.keys({ ...aPos, ...jPos })
            .filter((m) => JSON.stringify(aPos[m]) !== JSON.stringify(jPos[m]))
            .map((m) => MODE_HUMAN_LABELS[m] ?? m);
          subChanges.push(
            `movido de posición (${movedModes.join(', ') || 'esquema'})`
          );
        }
        if (
          JSON.stringify(aF.visibleInModes ?? {}) !==
          JSON.stringify(jF.visibleInModes ?? {})
        ) {
          subChanges.push('cambiada visibilidad por modo');
        }
        if (Boolean(aF.showLabel) !== Boolean(jF.showLabel)) {
          subChanges.push(aF.showLabel ? 'texto mostrado' : 'texto ocultado');
        }

        const desc = subChanges.join(', ') || 'modificado';
        actions.push(`icono libre «${aF.label}» (${desc})`);
        appDetails.push(`«${aF.label}»: ${desc}`);
        jsonDetails.push(`«${jF.label}»: estado anterior en el JSON`);
      }
    }

    return {
      shortSummary: actions.slice(0, 2).join(' · ') + (actions.length > 2 ? ` (+${actions.length - 2})` : ''),
      appText: appDetails.join('  |  ') || 'Sin iconos libres',
      jsonText: jsonDetails.join('  |  ') || 'Sin iconos libres',
    };
  }

  // 4. Líneas de unión de iconos libres / logos de tecnólogos (freeRealisticLinks)
  if (fieldKey === 'freeRealisticLinks') {
    const aArr = (Array.isArray(appVal) ? appVal : []) as Array<
      Record<string, unknown>
    >;
    const jArr = (Array.isArray(jsonVal) ? jsonVal : []) as Array<
      Record<string, unknown>
    >;
    const freeNodeNames = new Map<string, string>();
    for (const rawDiag of [appDiagramRaw, jsonDiagramRaw]) {
      const fnList = (
        Array.isArray(rawDiag?.freeRealisticNodes)
          ? rawDiag!.freeRealisticNodes
          : []
      ) as Array<Record<string, unknown>>;
      for (const fn of fnList) {
        if (fn.id && fn.label) {
          freeNodeNames.set(String(fn.id), String(fn.label));
        }
      }
    }

    const resolveEndpoint = (epId: string) =>
      freeNodeNames.get(epId) ?? ctx.devNameMap.get(epId) ?? epId.slice(0, 6);

    const aMap = new Map(aArr.map((x) => [String(x.id), x]));
    const jMap = new Map(jArr.map((x) => [String(x.id), x]));
    const allIds = Array.from(new Set([...aMap.keys(), ...jMap.keys()]));

    const actions: string[] = [];
    const appDetails: string[] = [];
    const jsonDetails: string[] = [];

    for (const id of allIds) {
      const aL = aMap.get(id);
      const jL = jMap.get(id);
      if (JSON.stringify(aL ?? null) === JSON.stringify(jL ?? null)) continue;

      const ref = aL ?? jL!;
      const pairTitle = `Línea «${resolveEndpoint(String(ref.sourceId))} ↔ ${resolveEndpoint(String(ref.targetId))}»`;

      if (aL && !jL) {
        actions.push(`añadida ${pairTitle}`);
        appDetails.push(
          `${pairTitle}: creada${aL.label ? ` con etiqueta «${aL.label}»` : ''}`
        );
        jsonDetails.push(`${pairTitle}: no existía en el JSON`);
      } else if (!aL && jL) {
        actions.push(`eliminada ${pairTitle}`);
        appDetails.push(`${pairTitle}: eliminada en la App`);
        jsonDetails.push(`${pairTitle}: existía en el JSON`);
      } else if (aL && jL) {
        const sub: string[] = [];
        if ((aL.label ?? '') !== (jL.label ?? '')) {
          sub.push(
            `texto cambiado («${jL.label || 'sin texto'}» → «${aL.label || 'sin texto'}»)`
          );
        }
        if (
          JSON.stringify(aL.styleByMode ?? {}) !==
          JSON.stringify(jL.styleByMode ?? {})
        ) {
          sub.push('cambiado color, estilo o posición de etiqueta');
        }
        if (
          aL.sourceHandle !== jL.sourceHandle ||
          aL.targetHandle !== jL.targetHandle
        ) {
          sub.push('cambiado punto de unión');
        }
        const desc = sub.join(', ') || 'actualizada';
        actions.push(`${pairTitle} (${desc})`);
        appDetails.push(`${pairTitle}: ${desc}`);
        jsonDetails.push(`${pairTitle}: configuración anterior en el JSON`);
      }
    }

    return {
      shortSummary: actions.slice(0, 2).join(' · ') + (actions.length > 2 ? ` (+${actions.length - 2})` : ''),
      appText: appDetails.join('  |  ') || 'Sin líneas libres',
      jsonText: jsonDetails.join('  |  ') || 'Sin líneas libres',
    };
  }

  // 5. Checks visibles de capas (layerFlags / layerFlagsNoCabinets / layerFlagsSimple)
  if (fieldKey.startsWith('layerFlags')) {
    const modeTitle =
      fieldKey === 'layerFlagsSimple'
        ? 'Esquema Simple'
        : fieldKey === 'layerFlagsNoCabinets'
          ? 'Sin Armarios'
          : 'Con Armarios';
    const aObj = (appVal && typeof appVal === 'object' ? appVal : {}) as Record<
      string,
      unknown
    >;
    const jObj = (jsonVal && typeof jsonVal === 'object' ? jsonVal : {}) as Record<
      string,
      unknown
    >;

    const toggled: string[] = [];
    for (const [fKey, fLbl] of Object.entries(LAYER_FLAG_HUMAN_LABELS)) {
      if (Boolean(aObj[fKey]) !== Boolean(jObj[fKey])) {
        toggled.push(`${fLbl} (${aObj[fKey] ? 'activado' : 'desactivado'})`);
      }
    }
    if (toggled.length === 0) return null;

    return {
      shortSummary: `${modeTitle}: capas cambiadas — ${toggled.join(', ')}`,
      appText: `Capas cambiadas en la App: ${toggled.join(', ')}`,
      jsonText: 'Estado anterior de las casillas de capas en el JSON',
    };
  }

  // 6. Iconos 3D personalizados de conjuntos agrupados (clusterRealisticIcons)
  if (fieldKey === 'clusterRealisticIcons') {
    const aObj = (appVal && typeof appVal === 'object' ? appVal : {}) as Record<
      string,
      string
    >;
    const jObj = (jsonVal && typeof jsonVal === 'object' ? jsonVal : {}) as Record<
      string,
      string
    >;
    const keys = Array.from(new Set([...Object.keys(aObj), ...Object.keys(jObj)]));
    const names = keys
      .filter((k) => aObj[k] !== jObj[k])
      .map((k) => ctx.devNameMap.get(k) ?? `Conjunto ${k.slice(0, 6)}`);
    return {
      shortSummary: `Esquema Simple: cambiado icono 3D del conjunto ${names.map((n) => `«${n}»`).join(', ')}`,
      appText:
        names
          .map((n, i) => `«${n}»: ${aObj[keys[i]] || 'icono por defecto'}`)
          .join(' · ') || 'Por defecto',
      jsonText:
        names
          .map((n, i) => `«${n}»: ${jObj[keys[i]] || 'icono por defecto'}`)
          .join(' · ') || 'Por defecto',
    };
  }

  // 6B. Estilos personalizados de recuadros de armarios (cabinetStyles)
  if (fieldKey === 'cabinetStyles') {
    const aObj = (appVal && typeof appVal === 'object' ? appVal : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const jObj = (jsonVal && typeof jsonVal === 'object' ? jsonVal : {}) as Record<
      string,
      Record<string, unknown>
    >;
    const keys = Array.from(new Set([...Object.keys(aObj), ...Object.keys(jObj)]));
    const changed = keys.filter(
      (k) => JSON.stringify(aObj[k] ?? null) !== JSON.stringify(jObj[k] ?? null)
    );
    const names = changed.map((k) => `«${ctx.grpNameMap.get(k) ?? k.slice(0, 6)}»`);
    return {
      shortSummary: `Con Armarios: cambiado color/estilo de recuadro en ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` (+${names.length - 3})` : ''}`,
      appText: `${changed.length} armario(s) con estilo actualizado (${names.join(', ')})`,
      jsonText: 'Estilo anterior de armarios en el archivo JSON',
    };
  }

  // 7. Modo activo de esquema (viewMode)
  if (fieldKey === 'viewMode') {
    const aM = MODE_HUMAN_LABELS[String(appVal ?? '')] ?? String(appVal ?? '—');
    const jM = MODE_HUMAN_LABELS[String(jsonVal ?? '')] ?? String(jsonVal ?? '—');
    return {
      shortSummary: `Pestaña de esquema activa cambiada (${jM} → ${aM})`,
      appText: `Modo abierto actualmente: ${aM}`,
      jsonText: `Modo abierto al guardar el JSON: ${jM}`,
    };
  }

  return null;
}

function buildFieldDiffsForPair(
  storeKey: SyncStoreKey,
  appRaw: Record<string, unknown> | undefined,
  jsonRaw: Record<string, unknown> | undefined,
  ctx: DiffHumanContext
): { diffs: FieldDiffEntry[]; humanHighlights: string[] } {
  const allKeys = Array.from(
    new Set([...Object.keys(appRaw ?? {}), ...Object.keys(jsonRaw ?? {})])
  ).filter((k) => !IGNORED_META_KEYS.has(k));

  const out: FieldDiffEntry[] = [];
  const humanHighlights: string[] = [];

  for (const key of allKeys) {
    const aVal = appRaw?.[key];
    const jVal = jsonRaw?.[key];
    const aCanon = JSON.stringify(aVal ?? null);
    const jCanon = JSON.stringify(jVal ?? null);
    const isDifferent = aCanon !== jCanon;

    if (storeKey === 'diagrams' && isDifferent && appRaw && jsonRaw) {
      const diagExplained = explainDiagramFieldDifference(
        key,
        aVal,
        jVal,
        appRaw,
        jsonRaw,
        ctx
      );
      if (diagExplained) {
        humanHighlights.push(diagExplained.shortSummary);
        out.push({
          fieldKey: key,
          fieldLabel: HUMAN_FIELD_LABELS[key] ?? key,
          appValue: diagExplained.appText,
          jsonValue: diagExplained.jsonText,
          isDifferent: true,
        });
        continue;
      }
    }

    const aFormatted = appRaw
      ? formatReadableFieldValue(key, aVal, ctx)
      : '— (No existe en App)';
    const jFormatted = jsonRaw
      ? formatReadableFieldValue(key, jVal, ctx)
      : '— (No existe en JSON)';

    if (!isDifferent && aFormatted === '—' && jFormatted === '—') {
      continue;
    }

    if (isDifferent && appRaw && jsonRaw) {
      const lbl = HUMAN_FIELD_LABELS[key] ?? key;
      if (
        aFormatted.length <= 36 &&
        jFormatted.length <= 36 &&
        !aFormatted.startsWith('[Imagen')
      ) {
        humanHighlights.push(`${lbl}: «${jFormatted}» → «${aFormatted}»`);
      } else {
        humanHighlights.push(lbl);
      }
    }

    out.push({
      fieldKey: key,
      fieldLabel: HUMAN_FIELD_LABELS[key] ?? key,
      appValue: aFormatted,
      jsonValue: jFormatted,
      isDifferent,
    });
  }

  out.sort((a, b) => Number(b.isDifferent) - Number(a.isDifferent));
  return { diffs: out, humanHighlights };
}

function diffEntityCollectionDetailed(
  storeKey: SyncStoreKey,
  label: string,
  appItems: Array<Record<string, unknown>>,
  jsonItems: Array<Record<string, unknown>>,
  ctx: DiffHumanContext
): { counter: EntityDiffCounter; rows: DiscrepancyItemDetail[] } {
  const canonicalizeWithoutTimestamps = (raw: Record<string, unknown>): string => {
    const filtered: Record<string, unknown> = {};
    for (const k of Object.keys(raw).sort()) {
      if (IGNORED_META_KEYS.has(k)) continue;
      filtered[k] = raw[k];
    }
    return JSON.stringify(filtered);
  };

  const appMap = new Map<string, { raw: Record<string, unknown>; str: string }>();
  for (const item of appItems) {
    const id = String(item.id ?? '');
    if (!id) continue;
    appMap.set(id, { raw: item, str: canonicalizeWithoutTimestamps(item) });
  }

  const jsonMap = new Map<string, { raw: Record<string, unknown>; str: string }>();
  for (const item of jsonItems) {
    const id = String(item.id ?? '');
    if (!id) continue;
    jsonMap.set(id, { raw: item, str: canonicalizeWithoutTimestamps(item) });
  }

  let onlyInApp = 0;
  let onlyInJson = 0;
  let modified = 0;
  const rows: DiscrepancyItemDetail[] = [];

  const resolveParkName = (raw: Record<string, unknown>): string => {
    if (storeKey === 'appSettings') return 'Configuración Global';
    if (storeKey === 'installations' && typeof raw.name === 'string') {
      return raw.name;
    }
    const instId = String(raw.installationId ?? '');
    return ctx.instNameMap.get(instId) ?? 'General';
  };

  for (const [id, appEntry] of appMap.entries()) {
    const jsonEntry = jsonMap.get(id);
    const elemName = getHumanItemLabel(
      storeKey,
      label,
      appEntry.raw,
      ctx.devNameMap
    );
    const parkName = resolveParkName(appEntry.raw);
    const appUpd =
      typeof appEntry.raw.updatedAt === 'string'
        ? appEntry.raw.updatedAt
        : undefined;

    if (!jsonEntry) {
      onlyInApp += 1;
      const { diffs: fieldDiffs } = buildFieldDiffsForPair(
        storeKey,
        appEntry.raw,
        undefined,
        ctx
      );
      rows.push({
        id: `${storeKey}-${id}-app`,
        storeKey,
        entityId: id,
        category: label,
        elementName: elemName,
        installationName: parkName,
        state: 'only_in_app',
        changedFieldsSummary: 'Elemento nuevo creado en la App (no está en el JSON)',
        appUpdatedAt: appUpd,
        professionalDetail: `Creado en la App Web («${parkName}»), aún sin guardar en el archivo JSON.`,
        fieldDiffs,
      });
    } else if (appEntry.str !== jsonEntry.str) {
      const { diffs: fieldDiffs, humanHighlights } = buildFieldDiffsForPair(
        storeKey,
        appEntry.raw,
        jsonEntry.raw,
        ctx
      );
      const changedOnly = fieldDiffs.filter((f) => f.isDifferent);
      if (changedOnly.length === 0) continue;

      modified += 1;
      const jsonUpd =
        typeof jsonEntry.raw.updatedAt === 'string'
          ? jsonEntry.raw.updatedAt
          : undefined;

      const summary =
        humanHighlights.length > 0
          ? `${humanHighlights.slice(0, 2).join('  ·  ')}${humanHighlights.length > 2 ? ` (+${humanHighlights.length - 2} cambio(s) más)` : ''}`
          : `${changedOnly.map((f) => f.fieldLabel).slice(0, 3).join(', ')}`;

      rows.push({
        id: `${storeKey}-${id}-mod`,
        storeKey,
        entityId: id,
        category: label,
        elementName: elemName,
        installationName: parkName,
        state: 'modified',
        changedFieldsSummary: summary,
        appUpdatedAt: appUpd,
        jsonUpdatedAt: jsonUpd,
        professionalDetail: summary,
        fieldDiffs,
      });
    }
  }

  for (const [id, jsonEntry] of jsonMap.entries()) {
    if (!appMap.has(id)) {
      onlyInJson += 1;
      const elemName = getHumanItemLabel(
        storeKey,
        label,
        jsonEntry.raw,
        ctx.devNameMap
      );
      const parkName = resolveParkName(jsonEntry.raw);
      const jsonUpd =
        typeof jsonEntry.raw.updatedAt === 'string'
          ? jsonEntry.raw.updatedAt
          : undefined;
      const { diffs: fieldDiffs } = buildFieldDiffsForPair(
        storeKey,
        undefined,
        jsonEntry.raw,
        ctx
      );
      rows.push({
        id: `${storeKey}-${id}-json`,
        storeKey,
        entityId: id,
        category: label,
        elementName: elemName,
        installationName: parkName,
        state: 'only_in_json',
        changedFieldsSummary: 'Presente en el JSON pero eliminado o ausente en la App',
        jsonUpdatedAt: jsonUpd,
        professionalDetail: `Existe en el archivo JSON («${parkName}»), pero no está actualmente en la App Web.`,
        fieldDiffs,
      });
    }
  }

  return {
    counter: {
      label,
      onlyInApp,
      onlyInJson,
      modified,
      totalDiffs: onlyInApp + onlyInJson + modified,
    },
    rows,
  };
}

export async function computeDiscrepanciesAgainstSnapshot(
  parsedData: QuickFullSnapshotFile['data']
): Promise<DetailedDiscrepancyReport> {
  const [
    appInsts,
    appGroups,
    appDevices,
    appTurbines,
    appIfaces,
    appNetworks,
    appIps,
    appConns,
    appDiagrams,
    appDiagnostics,
    appSettingsArr,
  ] = await Promise.all([
    db.installations.toArray(),
    db.groups.toArray(),
    db.devices.toArray(),
    db.windTurbines.toArray(),
    db.interfaces.toArray(),
    db.networks.toArray(),
    db.ipAddresses.toArray(),
    db.connections.toArray(),
    db.diagrams.toArray(),
    db.diagnosticSessions.toArray(),
    db.appSettings.toArray(),
  ]);

  const asArr = (v: unknown) =>
    (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;

  const instNameMap = new Map<string, string>();
  for (const i of appInsts) instNameMap.set(i.id, i.name);
  for (const rawI of asArr(parsedData.installations)) {
    if (rawI.id && rawI.name && !instNameMap.has(String(rawI.id))) {
      instNameMap.set(String(rawI.id), String(rawI.name));
    }
  }

  const devNameMap = new Map<string, string>();
  for (const d of appDevices) devNameMap.set(d.id, d.name);
  for (const rawD of asArr(parsedData.devices)) {
    if (rawD.id && rawD.name && !devNameMap.has(String(rawD.id))) {
      devNameMap.set(String(rawD.id), String(rawD.name));
    }
  }

  const grpNameMap = new Map<string, string>();
  for (const g of appGroups) grpNameMap.set(g.id, g.name);
  for (const rawG of asArr(parsedData.groups)) {
    if (rawG.id && rawG.name && !grpNameMap.has(String(rawG.id))) {
      grpNameMap.set(String(rawG.id), String(rawG.name));
    }
  }

  const connNameMap = new Map<string, string>();
  for (const c of appConns) {
    const s = devNameMap.get(c.sourceDeviceId) ?? 'Equipo A';
    const t = devNameMap.get(c.targetDeviceId) ?? 'Equipo B';
    connNameMap.set(c.id, `«${s} ↔ ${t}»`);
  }
  for (const rawC of asArr(parsedData.connections)) {
    const cid = String(rawC.id ?? '');
    if (cid && !connNameMap.has(cid)) {
      const s = devNameMap.get(String(rawC.sourceDeviceId ?? '')) ?? 'Equipo A';
      const t = devNameMap.get(String(rawC.targetDeviceId ?? '')) ?? 'Equipo B';
      connNameMap.set(cid, `«${s} ↔ ${t}»`);
    }
  }

  const specs: Array<
    [SyncStoreKey, string, Array<Record<string, unknown>>, Array<Record<string, unknown>>]
  > = [
    ['installations', 'Instalaciones', appInsts as unknown as Array<Record<string, unknown>>, asArr(parsedData.installations)],
    ['groups', 'Armarios / Ubicaciones', appGroups as unknown as Array<Record<string, unknown>>, asArr(parsedData.groups)],
    ['devices', 'Dispositivos', appDevices as unknown as Array<Record<string, unknown>>, asArr(parsedData.devices)],
    ['windTurbines', 'Aerogeneradores', appTurbines as unknown as Array<Record<string, unknown>>, asArr(parsedData.windTurbines)],
    ['interfaces', 'Puertos / Interfaces', appIfaces as unknown as Array<Record<string, unknown>>, asArr(parsedData.interfaces)],
    ['networks', 'Redes CIDR', appNetworks as unknown as Array<Record<string, unknown>>, asArr(parsedData.networks)],
    ['ipAddresses', 'Direcciones IP', appIps as unknown as Array<Record<string, unknown>>, asArr(parsedData.ipAddresses)],
    ['connections', 'Conexiones', appConns as unknown as Array<Record<string, unknown>>, asArr(parsedData.connections)],
    ['diagrams', 'Esquemas', appDiagrams as unknown as Array<Record<string, unknown>>, asArr(parsedData.diagrams)],
    ['diagnosticSessions', 'Sesiones de Diagnóstico', appDiagnostics as unknown as Array<Record<string, unknown>>, asArr(parsedData.diagnosticSessions)],
    ['appSettings', 'Ajustes Globales', appSettingsArr as unknown as Array<Record<string, unknown>>, asArr(parsedData.appSettings)],
  ];

  const categories: EntityDiffCounter[] = [];
  const items: DiscrepancyItemDetail[] = [];
  const ctx: DiffHumanContext = {
    instNameMap,
    devNameMap,
    grpNameMap,
    connNameMap,
  };

  for (const [sKey, lbl, aList, jList] of specs) {
    const res = diffEntityCollectionDetailed(sKey, lbl, aList, jList, ctx);
    categories.push(res.counter);
    items.push(...res.rows);
  }

  const nonZero = categories.filter((c) => c.totalDiffs > 0);
  const totalDiscrepancies = nonZero.reduce((acc, c) => acc + c.totalDiffs, 0);

  const summaryLines = nonZero.map((c) => {
    const parts: string[] = [];
    if (c.onlyInApp > 0) parts.push(`+${c.onlyInApp} sólo en App`);
    if (c.onlyInJson > 0) parts.push(`+${c.onlyInJson} sólo en JSON`);
    if (c.modified > 0) parts.push(`${c.modified} modificado(s)`);
    return `${c.label}: ${c.totalDiffs} dif. (${parts.join(', ')})`;
  });

  return {
    identicalData: totalDiscrepancies === 0,
    totalDiscrepancies,
    summaryLines,
    categories,
    items,
  };
}

/**
 * Aplica selectivamente la versión del archivo JSON sobre UN ÚNICO elemento discrepante
 * sin machacar el resto de cambios locales que tengas en la aplicación.
 */
export async function applyJsonVersionForSingleDiscrepancy(
  rawJsonText: string,
  item: DiscrepancyItemDetail
): Promise<void> {
  db.assertWritable();
  const parsed = JSON.parse(rawJsonText) as Partial<QuickFullSnapshotFile>;
  if (!parsed.data) {
    throw new Error('El archivo JSON no contiene datos válidos.');
  }

  const rawCollection = (
    Array.isArray(parsed.data[item.storeKey]) ? parsed.data[item.storeKey] : []
  ) as Array<Record<string, unknown>>;

  const jsonRecord = rawCollection.find(
    (r) => String(r.id ?? '') === item.entityId
  );

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tableRef = (db as unknown as Record<string, any>)[item.storeKey];
  if (!tableRef) {
    throw new Error(`Tabla desconocida: ${item.storeKey}`);
  }

  if (item.state === 'only_in_app') {
    // En el JSON no existía este elemento -> eliminarlo localmente para igualarlo al JSON
    if (item.storeKey === 'appSettings') return;
    await tableRef.delete(item.entityId);
  } else if (jsonRecord) {
    // `only_in_json` o `modified` -> escribir exactamente el registro del JSON en IndexedDB
    await tableRef.put(jsonRecord);
  }
}

export interface BackupFreshnessComparison {
  status: 'file_is_newer' | 'app_is_up_to_date' | 'app_has_unexported_changes';
  fileName: string;
  fileExportedAt: string;
  localLatestChangeAt?: string;
  localLastBackupAt?: string;
  discrepancyReport: DetailedDiscrepancyReport;
  fileCounts: {
    installations: number;
    devices: number;
    ips: number;
    turbines: number;
  };
  rawJsonText: string;
}

export async function compareSnapshotJsonWithLocalDb(
  fileName: string,
  rawJsonText: string
): Promise<BackupFreshnessComparison> {
  const parsed = JSON.parse(rawJsonText) as Partial<QuickFullSnapshotFile>;
  if (
    parsed.format !== 'pspnet-manager-backup' ||
    !parsed.exportedAt ||
    !parsed.data
  ) {
    throw new Error(
      `El archivo «${fileName}» no tiene el formato de copia de seguridad de PSPnet Manager.`
    );
  }

  const [settings, latestUserLog, discrepancyReport] = await Promise.all([
    db.appSettings.get('global'),
    db.changeLogs
      .filter((l) => l.operation !== 'system' && l.operation !== 'restore')
      .reverse()
      .sortBy('timestamp')
      .then((arr) => arr[0]),
    computeDiscrepanciesAgainstSnapshot(parsed.data),
  ]);

  const fileTime = new Date(parsed.exportedAt).getTime();
  const localChangeTime = latestUserLog
    ? new Date(latestUserLog.timestamp).getTime()
    : 0;

  let status: BackupFreshnessComparison['status'] = 'app_is_up_to_date';

  // Si los datos reales coinciden 100% (0 diferencias en plantas, dispositivos, IPs, esquemas, aeros...), SIEMPRE está sincronizado en verde!
  if (discrepancyReport.identicalData) {
    status = 'app_is_up_to_date';
  } else if (fileTime >= localChangeTime) {
    status = 'file_is_newer';
  } else {
    status = 'app_has_unexported_changes';
  }

  return {
    status,
    fileName,
    fileExportedAt: parsed.exportedAt,
    localLatestChangeAt: latestUserLog?.timestamp,
    localLastBackupAt: settings?.lastBackupAt,
    discrepancyReport,
    fileCounts: {
      installations: Array.isArray(parsed.data.installations)
        ? parsed.data.installations.length
        : 0,
      devices: Array.isArray(parsed.data.devices)
        ? parsed.data.devices.length
        : 0,
      ips: Array.isArray(parsed.data.ipAddresses)
        ? parsed.data.ipAddresses.length
        : 0,
      turbines: Array.isArray(parsed.data.windTurbines)
        ? parsed.data.windTurbines.length
        : 0,
    },
    rawJsonText,
  };
}

export interface FolderBackupFileCandidate {
  fileName: string;
  exportedAt: string;
  exportedAtMs: number;
  rawText: string;
}

/**
 * Lista TODOS los archivos JSON válidos de PSPnet Manager disponibles en la carpeta vinculada,
 * ordenados del más reciente (índice 0, preseleccionado por defecto) al más antiguo.
 */
export async function listAvailableBackupsInLinkedFolder(
  interactiveClick = false
): Promise<{
  permissionState: PermissionState;
  folderName?: string;
  files: FolderBackupFileCandidate[];
}> {
  const dirHandle = await getLinkedDirectoryHandle();
  if (!dirHandle) {
    return { permissionState: 'prompt', files: [] };
  }

  let perm: PermissionState = 'granted';
  if (dirHandle.queryPermission) {
    perm = await dirHandle.queryPermission({ mode: 'read' });
  }
  if (perm !== 'granted' && interactiveClick && dirHandle.requestPermission) {
    perm = await dirHandle.requestPermission({ mode: 'read' });
  }
  if (perm !== 'granted') {
    return { permissionState: perm, folderName: dirHandle.name, files: [] };
  }

  const rawJsonHandles: Array<{
    name: string;
    handle: FileSystemFileHandle;
    lastModified: number;
  }> = [];
  if (dirHandle.values) {
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.json')) {
        try {
          const fh = entry as FileSystemFileHandle;
          const metaFile = await fh.getFile();
          rawJsonHandles.push({
            name: entry.name,
            handle: fh,
            lastModified: metaFile.lastModified ?? 0,
          });
        } catch {
          // Ignorar archivos inaccesibles
        }
      }
    }
  }

  rawJsonHandles.sort((a, b) => b.lastModified - a.lastModified);

  const found: FolderBackupFileCandidate[] = [];
  for (const candidate of rawJsonHandles.slice(0, 6)) {
    try {
      const file = await candidate.handle.getFile();
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<QuickFullSnapshotFile>;
      if (parsed.format === 'pspnet-manager-backup' && parsed.exportedAt) {
        found.push({
          fileName: candidate.name,
          exportedAt: parsed.exportedAt,
          exportedAtMs: new Date(parsed.exportedAt).getTime(),
          rawText: text,
        });
        if (found.length >= 3) break;
      }
    } catch {
      // Ignorar archivos JSON ajenos
    }
  }

  found.sort((a, b) => b.exportedAtMs - a.exportedAtMs);
  return {
    permissionState: 'granted',
    folderName: dirHandle.name,
    files: found,
  };
}

export async function checkLinkedFolderForNewestBackup(): Promise<
  BackupFreshnessComparison | { status: 'no_json_found'; folderName: string }
> {
  const listing = await listAvailableBackupsInLinkedFolder(true);
  if (!listing.folderName) {
    throw new Error('Todavía no has vinculado ninguna carpeta local en este navegador.');
  }
  if (listing.permissionState !== 'granted') {
    throw new Error('Permiso de lectura denegado sobre la carpeta local.');
  }
  if (listing.files.length === 0) {
    return { status: 'no_json_found', folderName: listing.folderName };
  }
  const newest = listing.files[0];
  return compareSnapshotJsonWithLocalDb(newest.fileName, newest.rawText);
}

export async function exportSnapshotDirectlyToLinkedFolder(): Promise<string> {
  const dirHandle = await getLinkedDirectoryHandle();
  if (!dirHandle) {
    throw new Error('Primero vincula una carpeta local.');
  }
  if (dirHandle.queryPermission && dirHandle.requestPermission) {
    const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      const req = await dirHandle.requestPermission({ mode: 'readwrite' });
      if (req !== 'granted') {
        throw new Error('Permiso de escritura no concedido en la carpeta.');
      }
    }
  }

  const snapshot = await storageMaintenanceRepository.exportFullSnapshot();
  const stamp = getSpainFileTimestamp(true);
  const fileName = `PSPnet_Backup_${stamp}.json`;

  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(snapshot, null, 2));
  await writable.close();
  await markLocalDeviceSyncedInControl(fileName);
  return fileName;
}

export interface GlobalSyncHealthResult {
  synced: boolean;
  reason:
    | 'synced_with_folder'
    | 'synced_with_last_export'
    | 'newer_json_in_folder'
    | 'unexported_local_changes'
    | 'folder_permission_needed'
    | 'never_exported';
  message: string;
  discrepancyLines: string[];
  folderName?: string;
  availableFolderFiles: FolderBackupFileCandidate[];
  newestFileComparison?: BackupFreshnessComparison;
}

export async function evaluateGlobalSyncHealth(
  interactiveClick = false
): Promise<GlobalSyncHealthResult> {
  const [listing, settings, latestUserLog, instCount, devCount, ipCount] =
    await Promise.all([
      listAvailableBackupsInLinkedFolder(interactiveClick),
      db.appSettings.get('global'),
      db.changeLogs
        .filter((l) => l.operation !== 'system' && l.operation !== 'restore')
        .reverse()
        .sortBy('timestamp')
        .then((arr) => arr[0]),
      db.installations.count(),
      db.devices.count(),
      db.ipAddresses.count(),
    ]);

  const localChangeMs = latestUserLog
    ? new Date(latestUserLog.timestamp).getTime()
    : 0;
  const lastBackupMs = settings?.lastBackupAt
    ? new Date(settings.lastBackupAt).getTime()
    : 0;

  if (listing.folderName) {
    if (listing.permissionState !== 'granted') {
      return {
        synced: false,
        reason: 'folder_permission_needed',
        folderName: listing.folderName,
        availableFolderFiles: [],
        discrepancyLines: [
          `El navegador requiere confirmar permiso de lectura sobre la carpeta «${listing.folderName}».`,
        ],
        message: `Haz clic en «Sincronización» para verificar la carpeta «${listing.folderName}».`,
      };
    }

    if (listing.files.length === 0) {
      if (instCount === 0 && devCount === 0) {
        return {
          synced: true,
          reason: 'synced_with_folder',
          folderName: listing.folderName,
          availableFolderFiles: [],
          discrepancyLines: [],
          message: `Carpeta «${listing.folderName}» vinculada (aplicación limpia).`,
        };
      }
      return {
        synced: false,
        reason: 'never_exported',
        folderName: listing.folderName,
        availableFolderFiles: [],
        discrepancyLines: [
          `En la app hay ${instCount} planta(s), ${devCount} dispositivo(s) y ${ipCount} IP(s), pero ningún JSON en «${listing.folderName}».`,
        ],
        message: `No sincronizado: la carpeta «${listing.folderName}» no tiene ninguna copia JSON todavía.`,
      };
    }

    const newest = listing.files[0];
    const cmp = await compareSnapshotJsonWithLocalDb(
      newest.fileName,
      newest.rawText
    );

    if (cmp.discrepancyReport.identicalData) {
      await reconcileOwnControlWithFolderHealth({
        syncedWithLatestJson: true,
        latestJsonFileName: newest.fileName,
        discrepancySummaryLines: [],
      });
      return {
        synced: true,
        reason: 'synced_with_folder',
        folderName: listing.folderName,
        availableFolderFiles: listing.files,
        newestFileComparison: cmp,
        discrepancyLines: [],
        message: `Sincronizado 100 % con «${newest.fileName}» (0 discrepancias).`,
      };
    }

    await reconcileOwnControlWithFolderHealth({
      syncedWithLatestJson: false,
      latestJsonFileName: newest.fileName,
      discrepancySummaryLines: cmp.discrepancyReport.summaryLines,
    });
    return {
      synced: false,
      reason:
        cmp.status === 'file_is_newer'
          ? 'newer_json_in_folder'
          : 'unexported_local_changes',
      folderName: listing.folderName,
      availableFolderFiles: listing.files,
      newestFileComparison: cmp,
      discrepancyLines: cmp.discrepancyReport.summaryLines,
      message:
        cmp.status === 'file_is_newer'
          ? `El JSON «${newest.fileName}» es más reciente (${cmp.discrepancyReport.totalDiscrepancies} diferencia(s)).`
          : `Tienes cambios en la app sin guardar en «${newest.fileName}» (${cmp.discrepancyReport.totalDiscrepancies} diferencia(s)).`,
    };
  }

  // Sin carpeta vinculada: evaluar frente a lastBackupAt
  if (instCount === 0 && devCount === 0) {
    return {
      synced: true,
      reason: 'synced_with_last_export',
      availableFolderFiles: [],
      discrepancyLines: [],
      message: 'Sin cambios pendientes de exportar.',
    };
  }

  if (!lastBackupMs) {
    return {
      synced: false,
      reason: 'never_exported',
      availableFolderFiles: [],
      discrepancyLines: [
        `Datos en la app sin copia JSON: ${instCount} instalación(es), ${devCount} dispositivo(s), ${ipCount} IP(s).`,
      ],
      message: 'No sincronizado: aún no se ha guardado ninguna copia JSON.',
    };
  }

  if (localChangeMs > lastBackupMs + 500) {
    const unsavedLogs = await db.changeLogs
      .filter(
        (l) =>
          l.operation !== 'system' &&
          l.operation !== 'restore' &&
          new Date(l.timestamp).getTime() > lastBackupMs + 500
      )
      .toArray();

    return {
      synced: false,
      reason: 'unexported_local_changes',
      availableFolderFiles: [],
      discrepancyLines: [
        `${unsavedLogs.length} operación(es) realizadas desde la última copia JSON.`,
        ...unsavedLogs.slice(-3).map((l) => `• ${l.summary}`),
      ],
      message: `No sincronizado: ${unsavedLogs.length} cambio(s) locales posteriores al último JSON.`,
    };
  }

  return {
    synced: true,
    reason: 'synced_with_last_export',
    availableFolderFiles: [],
    discrepancyLines: [],
    message: 'Sincronizado con la última copia JSON exportada.',
  };
}
