import {
  CONNECTION_MEDIUM_LABELS,
  CONNECTION_STATE_LABELS,
  DEVICE_ROLE_LABELS,
  GROUP_TYPE_LABELS,
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORY_LABELS,
  VALIDATION_STATUS_LABELS,
  type DeviceRole,
} from '../models/catalogs';
import type {
  Connection,
  Device,
  Group,
  Installation,
  IpAddress,
  Network,
  NetworkInterface,
  WindTurbine,
} from '../models/entities';
import {
  computeNetworkFromIpAndPrefix,
  evaluateIpCoherence,
  parseCidr,
  parseIpv4ToInt,
  prefixToMask,
} from '../ipv4/ipv4Engine';
import { db, type PSPnetDatabase } from '../../storage/db';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';

/**
 * Clasificación epistémica estricta exigida para el Asistente Técnico Local (Fase 7):
 * - 'registered_data': Dato registrado literalmente en IndexedDB.
 * - 'calculated_result': Resultado determinista calculado (subred CIDR, máscara, saltos en grafo explícito, conteos, auditoría IP).
 * - 'hypothesis': Hipótesis técnica fundamentada sobre los datos locales ante un síntoma o anomalía.
 * - 'recommended_check': Comprobación física o de consola recomendada al ingeniero (sin afirmar jamás haber ejecutado ping/Telnet).
 * - 'not_available': Dato o capacidad no disponible en local (sin inventar enlaces por coincidencia de subred).
 */
export type EpistemicStatementKind =
  | 'registered_data'
  | 'calculated_result'
  | 'hypothesis'
  | 'recommended_check'
  | 'not_available';

export const EPISTEMIC_KIND_LABELS: Record<EpistemicStatementKind, string> = {
  registered_data: 'Dato registrado',
  calculated_result: 'Resultado calculado',
  hypothesis: 'Hipótesis',
  recommended_check: 'Comprobación recomendada',
  not_available: 'No disponible',
};

export interface EpistemicAnswerBlock {
  kind: EpistemicStatementKind;
  title: string;
  items: string[];
}

export interface AssistantActionShortcut {
  label: string;
  route: string;
}

export interface LocalAssistantQueryResponse {
  query: string;
  detectedIntentTitle: string;
  scopeDescription: string;
  blocks: EpistemicAnswerBlock[];
  shortcuts: AssistantActionShortcut[];
  /** Si la consulta sugiere un escenario de fallo, permite abrir en 1 clic una sesión de diagnóstico guiado */
  suggestedDiagnosticDraft?: {
    installationId: string;
    deviceId?: string;
    symptom: string;
    presetKey: GuidedDiagnosticPresetKey;
  };
}

export type GuidedDiagnosticPresetKey =
  | 'no_corporate_nat_reachability'
  | 'local_gateway_or_vlan_loss'
  | 'tso_scada_telecontrol_down'
  | 'ip_collision_or_intermittent'
  | 'wind_turbine_or_fauna_comms'
  | 'custom_symptom';

export interface GuidedDiagnosticPresetSpec {
  key: GuidedDiagnosticPresetKey;
  label: string;
  defaultSymptom: string;
  description: string;
}

export const GUIDED_DIAGNOSTIC_PRESETS: readonly GuidedDiagnosticPresetSpec[] = [
  {
    key: 'no_corporate_nat_reachability',
    label: 'Sin acceso remoto por IP Corporativa / NAT',
    defaultSymptom: 'Equipo inaccesible desde red corporativa / Centro de Control mediante su IP NAT',
    description:
      'Revisa traducción NAT 1:1, Firewall asociado, VRF, rutas de retorno, Gateway local y enlace físico confirmado.',
  },
  {
    key: 'local_gateway_or_vlan_loss',
    label: 'Fallo de comunicación en LAN / Gateway / VLAN de planta',
    defaultSymptom: 'Pérdida de comunicación local con el equipo dentro de su subred / VLAN de planta',
    description:
      'Verifica máscara CIDR, Gateway en subred, etiquetado VLAN (Access/Trunk) y boca física en el Switch.',
  },
  {
    key: 'tso_scada_telecontrol_down',
    label: 'Caída de Telecontrol / SCADA / PPC / RTU (IEC-104 / Modbus)',
    defaultSymptom: 'Sin refresco de señales o caída de enlace de telecontrol en SCADA / PPC / UCS / RTU',
    description:
      'Comprueba puertos entrantes/salientes documentados (2404, 502…), redundancia, conversores NPort y estado del enlace.',
  },
  {
    key: 'ip_collision_or_intermittent',
    label: 'Cortes intermitentes o posible conflicto de IP duplicada',
    defaultSymptom: 'Comunicación inestable o cortes intermitentes por posible colisión IPv4 / ARP',
    description:
      'Cruza duplicados IP en IndexedDB, incoherencias de máscara/broadcast y bocas pendientes de validar.',
  },
  {
    key: 'wind_turbine_or_fauna_comms',
    label: 'Incidencia en red de Aerogeneradores / Avifauna / Quirópteros',
    defaultSymptom: 'Fallo de lectura en anillo de aerogeneradores o sistema ambiental (Avifauna / Quirópteros)',
    description:
      'Analiza inventario de máquinas del parque, tecnólogo, PLC, versiones SW/alarmas y servidor de tecnólogo.',
  },
  {
    key: 'custom_symptom',
    label: 'Síntoma libre personalizado',
    defaultSymptom: '',
    description:
      'Genera un árbol de comprobaciones adaptado al dispositivo e instalación seleccionados a partir de tu descripción.',
  },
];

interface AssistantDbContext {
  installations: Installation[];
  groups: Group[];
  devices: Device[];
  interfaces: NetworkInterface[];
  networks: Network[];
  ipAddresses: IpAddress[];
  connections: Connection[];
  windTurbines: WindTurbine[];
}

function getRoleLabel(role: DeviceRole | string): string {
  return (DEVICE_ROLE_LABELS as Record<string, string>)[role] ?? String(role);
}

async function loadAssistantContext(
  scopedInstallationId?: string | 'all',
  database: PSPnetDatabase = db
): Promise<AssistantDbContext> {
  const [
    allInsts,
    allGroups,
    allDevices,
    allIfaces,
    allNetworks,
    allIps,
    allConns,
    allTurbines,
  ] = await Promise.all([
    database.installations.toArray(),
    database.groups.toArray(),
    database.devices.toArray(),
    database.interfaces.toArray(),
    database.networks.toArray(),
    database.ipAddresses.toArray(),
    database.connections.toArray(),
    database.windTurbines.toArray(),
  ]);

  if (!scopedInstallationId || scopedInstallationId === 'all') {
    return {
      installations: allInsts,
      groups: allGroups,
      devices: allDevices,
      interfaces: allIfaces,
      networks: allNetworks,
      ipAddresses: allIps,
      connections: allConns,
      windTurbines: allTurbines,
    };
  }

  return {
    installations: allInsts.filter((i) => i.id === scopedInstallationId),
    groups: allGroups.filter((g) => g.installationId === scopedInstallationId),
    devices: allDevices.filter((d) => d.installationId === scopedInstallationId),
    interfaces: allIfaces.filter((i) => i.installationId === scopedInstallationId),
    networks: allNetworks.filter((n) => n.installationId === scopedInstallationId),
    ipAddresses: allIps.filter((ip) => ip.installationId === scopedInstallationId),
    connections: allConns.filter((c) => c.installationId === scopedInstallationId),
    windTurbines: allTurbines.filter((t) => t.installationId === scopedInstallationId),
  };
}

/**
 * Calcula mediante BFS el camino topológico EXPLÍCITO entre dos dispositivos
 * usando ÚNICAMENTE enlaces registrados en `connections` (PROHIBIDO inventar enlaces por coincidencia de subred).
 */
function runBfsOverConnections(
  sourceDeviceId: string,
  targetDeviceId: string,
  subset: Connection[]
): Connection[] | null {
  const adj = new Map<string, Array<{ peerId: string; conn: Connection }>>();
  for (const c of subset) {
    const l1 = adj.get(c.sourceDeviceId) ?? [];
    l1.push({ peerId: c.targetDeviceId, conn: c });
    adj.set(c.sourceDeviceId, l1);

    const l2 = adj.get(c.targetDeviceId) ?? [];
    l2.push({ peerId: c.sourceDeviceId, conn: c });
    adj.set(c.targetDeviceId, l2);
  }

  const visited = new Set<string>([sourceDeviceId]);
  const queue: Array<{ nodeId: string; path: Connection[] }> = [
    { nodeId: sourceDeviceId, path: [] },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const step of adj.get(current.nodeId) ?? []) {
      if (visited.has(step.peerId)) continue;
      const nextPath = [...current.path, step.conn];
      if (step.peerId === targetDeviceId) {
        return nextPath;
      }
      visited.add(step.peerId);
      queue.push({ nodeId: step.peerId, path: nextPath });
    }
  }

  return null;
}

export function findExplicitTopologicalPath(
  sourceDeviceId: string,
  targetDeviceId: string,
  connections: Connection[]
): Connection[] | null {
  if (sourceDeviceId === targetDeviceId) return [];

  // Priorizar siempre enlaces físicos reales (Ethernet / Fibra / Serie / Radio) frente a enlaces lógicos de referencia NAT
  const physicalConnections = connections.filter(
    (c) => !c.isNatLink && c.mediumType !== 'logical'
  );
  const physicalPath = runBfsOverConnections(
    sourceDeviceId,
    targetDeviceId,
    physicalConnections
  );
  if (physicalPath) return physicalPath;

  return runBfsOverConnections(sourceDeviceId, targetDeviceId, connections);
}

/**
 * Construye los pasos ordenados de una sesión de Diagnóstico Guiado para una instalación (y dispositivo opcional),
 * basándose exclusivamente en los registros reales de IndexedDB y sin simular pruebas activas de red.
 */
export async function buildGuidedDiagnosticChecklistForTarget(params: {
  installationId: string;
  deviceId?: string;
  presetKey: GuidedDiagnosticPresetKey;
  symptomText?: string;
  database?: PSPnetDatabase;
}): Promise<{
  resolvedSymptom: string;
  checks: Array<{ title: string; rationale: string }>;
}> {
  const {
    installationId,
    deviceId,
    presetKey,
    symptomText,
    database = db,
  } = params;

  const ctx = await loadAssistantContext(installationId, database);
  const inst = ctx.installations[0];
  const parkLabel = inst ? `«${inst.name}»` : 'la instalación seleccionada';
  const targetDev = deviceId
    ? ctx.devices.find((d) => d.id === deviceId)
    : undefined;
  const grpMap = new Map(ctx.groups.map((g) => [g.id, g.name]));
  const devMap = new Map(ctx.devices.map((d) => [d.id, d]));
  const netMap = new Map(ctx.networks.map((n) => [n.id, n]));

  const presetSpec =
    GUIDED_DIAGNOSTIC_PRESETS.find((p) => p.key === presetKey) ??
    GUIDED_DIAGNOSTIC_PRESETS[0];

  const resolvedSymptom =
    sanitizeText(symptomText) ||
    (targetDev
      ? `${presetSpec.defaultSymptom || 'Diagnóstico técnico'} — ${targetDev.name}`
      : presetSpec.defaultSymptom || `Diagnóstico de comunicaciones en ${parkLabel}`);

  const checks: Array<{ title: string; rationale: string }> = [];

  const devIps = targetDev
    ? ctx.ipAddresses.filter((ip) => ip.deviceId === targetDev.id)
    : [];
  const devConns = targetDev
    ? ctx.connections.filter(
        (c) =>
          c.sourceDeviceId === targetDev.id || c.targetDeviceId === targetDev.id
      )
    : [];

  // Paso 1: Alimentación y ubicación física registrada
  if (targetDev) {
    const cabName = targetDev.groupId
      ? grpMap.get(targetDev.groupId) ?? 'Ubicación no encontrada'
      : 'Sin armario asignado en inventario';
    checks.push({
      title: `Verificar encendido, LEDs de enlace y ubicación física de «${targetDev.name}» (${cabName})`,
      rationale: `Dato registrado: Rol ${getRoleLabel(targetDev.role)}${targetDev.vendor ? `, proveedor ${targetDev.vendor}` : ''}${targetDev.model ? ` ${targetDev.model}` : ''}. PSPnet Manager no ejecuta sondas de red; comprueba en campo o vía consola de gestión el estado eléctrico y link físico.`,
    });
  } else {
    const routersOrFw = ctx.devices.filter(
      (d) => d.role === 'router' || d.role === 'firewall'
    );
    checks.push({
      title: `Verificar frontera WAN / Router / Firewall principal de ${parkLabel}`,
      rationale:
        routersOrFw.length > 0
          ? `Dato registrado: equipos de cabecera detectados en inventario: ${routersOrFw.map((d) => d.name).join(', ')}. Comprueba externamente desde consola de operación si la cabecera responde.`
          : `No disponible: no figura ningún equipo con rol Router o Firewall en ${parkLabel}; verifica si falta inventariar la cabecera WAN.`,
    });
  }

  // Paso 2: Enlaces físicos explícitos y bocas registradas (sin inventar enlaces por subred!)
  if (targetDev) {
    if (devConns.length > 0) {
      for (const c of devConns.slice(0, 4)) {
        const isSrc = c.sourceDeviceId === targetDev.id;
        const ownPort = isSrc ? c.sourcePortLabel : c.targetPortLabel;
        const peerPort = isSrc ? c.targetPortLabel : c.sourcePortLabel;
        const peerDev = devMap.get(isSrc ? c.targetDeviceId : c.sourceDeviceId);
        checks.push({
          title: `Comprobar enlace explícito ${targetDev.name} (${ownPort || 'boca s/n'}) ↔ ${peerDev?.name ?? 'Equipo vecino'} (${peerPort || 'boca s/n'})`,
          rationale: `Dato registrado: medio ${CONNECTION_MEDIUM_LABELS[c.mediumType]}, estado documental «${CONNECTION_STATE_LABELS[c.validationState]}»${c.isNatLink ? ' [Enlace marcado con NAT]' : ''}. Revisa latiguillo, transceptor SFP/RJ45 y contadores CRC/errores en boca del switch.`,
        });
      }
    } else {
      checks.push({
        title: `Documentar y revisar cableado físico de «${targetDev.name}» (0 enlaces explícitos registrados)`,
        rationale: `No disponible en topología: «${targetDev.name}» no tiene conexiones explícitas guardadas en Esquemas (la app no asume enlaces por compartir subred). Verifica a qué boca de Switch o conversor va conectado físicamente.`,
      });
    }
  }

  // Paso 3: Coherencia IPv4, Máscara, Gateway, VLAN y colisiones IP calculadas
  if (targetDev) {
    if (devIps.length === 0) {
      checks.push({
        title: `Comprobar configuración IP local del equipo «${targetDev.name}»`,
        rationale: `No disponible: no hay direcciones IPv4 registradas en IndexedDB para «${targetDev.name}». Si es un activo IP gestionable, verifica su IP real en equipo y regístrala en Inventario.`,
      });
    } else {
      for (const ip of devIps) {
        const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
        const issues = evaluateIpCoherence({
          address: ip.address,
          prefixLength: ip.prefixLength,
          gateway: ip.gateway,
          associatedNetworkCidr: assocNet?.cidr,
          associatedNetworkVlan: assocNet?.vlanId,
          ipVlanId: ip.vlanId,
        });

        const sameIpPeers = ctx.ipAddresses.filter(
          (other) =>
            other.id !== ip.id &&
            other.address === ip.address &&
            other.category === ip.category
        );

        const issueNote =
          issues.length > 0
            ? ` ¡Anomalía calculada!: ${issues.map((i) => i.message).join(' ')}`
            : ' Coherencia matemática CIDR/Gateway correcta.';
        const dupNote =
          sameIpPeers.length > 0
            ? ` ¡Posible colisión IP con ${sameIpPeers.map((p) => devMap.get(p.deviceId)?.name ?? 'otro equipo').join(', ')}!`
            : '';

        checks.push({
          title: `Validar parámetros IPv4 [${IP_CATEGORY_LABELS[ip.category]}] ${ip.address}/${ip.prefixLength} (${prefixToMask(ip.prefixLength)})`,
          rationale: `Dato registrado: Gateway ${ip.gateway || 'no definido'}, VLAN ${ip.vlanId ?? assocNet?.vlanId ?? 'no definida'}${ip.vrfScope ? `, VRF ${ip.vrfScope}` : ''}.${issueNote}${dupNote} Ejecuta externamente desde un salto autorizado ping/arping a ${ip.address}${ip.gateway ? ` y a su gateway ${ip.gateway}` : ''}.`,
        });
      }
    }
  } else {
    // Auditoría rápida de conflictos IP de toda la instalación
    const seen = new Map<string, string[]>();
    for (const ip of ctx.ipAddresses) {
      const k = `${ip.category}::${ip.address}`;
      const arr = seen.get(k) ?? [];
      arr.push(devMap.get(ip.deviceId)?.name ?? 'Equipo');
      seen.set(k, arr);
    }
    const dups = Array.from(seen.entries()).filter(([, owners]) => owners.length > 1);
    checks.push({
      title: `Revisar conflictos de direccionamiento IPv4 y Gateways en ${parkLabel}`,
      rationale:
        dups.length > 0
          ? `Resultado calculado: detectadas ${dups.length} IP(s) repetidas en la misma categoría (${dups.map(([k, ow]) => `${k.split('::')[1]} en ${ow.join('/')}`).join('; ')}). Comprueba tablas ARP en el switch/router.`
          : `Resultado calculado: 0 colisiones de IPs idénticas entre las ${ctx.ipAddresses.length} direcciones registradas en ${parkLabel}.`,
    });
  }

  // Paso 4 específico según el escenario seleccionado (NAT/Firewall, Telecontrol/Puertos o Eólica/Fauna)
  if (
    presetKey === 'no_corporate_nat_reachability' ||
    (targetDev &&
      (Boolean(targetDev.natFirewallDeviceId) ||
        devIps.some((i) => i.category === 'nat_corporate')))
  ) {
    const fwDev = targetDev?.natFirewallDeviceId
      ? devMap.get(targetDev.natFirewallDeviceId)
      : ctx.devices.find((d) => d.role === 'firewall');
    const natIps = devIps.filter(
      (i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
    );
    const locIps = devIps.filter((i) => i.category === 'local');

    checks.push({
      title: `Revisar regla de traducción NAT 1:1 y políticas de seguridad en Firewall (${fwDev?.name ?? 'Firewall de planta'})`,
      rationale:
        natIps.length > 0
          ? `Dato registrado: IP externa/NAT ${natIps.map((i) => `${i.address}/${i.prefixLength}${i.vrfScope ? ` [${i.vrfScope}]` : ''}`).join(', ')} ↔ IP local ${locIps.map((i) => i.address).join(', ') || 'sin IP local vinculada'}. Comprueba en la consola del Firewall sesiones activas, tabla NAT y ruta hacia la VRF.`
          : `Hipótesis: si intentas acceder desde red corporativa y el equipo no tiene IP NAT registrada o Firewall asignado, el tráfico puede estar siendo descartado o no traducido.`,
    });
  }

  if (
    presetKey === 'tso_scada_telecontrol_down' ||
    (targetDev &&
      (Boolean(targetDev.incomingPorts) ||
        Boolean(targetDev.outgoingPorts) ||
        ['scada', 'ppc', 'ucs', 'rtu', 'plc', 'nport_gateway'].includes(
          targetDev.role
        )))
  ) {
    checks.push({
      title: 'Comprobar servicios y puertos TCP/UDP de telecontrol / adquisición (IEC-104, Modbus, OPC)',
      rationale: targetDev
        ? `Dato registrado en «${targetDev.name}»: puertos entrantes [${targetDev.incomingPorts || 'no especificados'}], salientes [${targetDev.outgoingPorts || 'no especificados'}], acceso externo: ${targetDev.externalAccess ? 'Sí' : 'No'}. Comprueba desde herramienta autorizada si el proceso escucha en el puerto esperado.`
        : 'Comprobación recomendada: verificar estado de servicios IEC 60870-5-104 (TCP 2404) / Modbus TCP (502) entre SCADA/RTU/PPC y el Firewall.',
    });
  }

  if (
    presetKey === 'wind_turbine_or_fauna_comms' ||
    (inst?.type === 'wind' && !targetDev)
  ) {
    checks.push({
      title: `Comprobar anillo/red de aerogeneradores y servidores de tecnólogo en ${parkLabel}`,
      rationale:
        ctx.windTurbines.length > 0
          ? `Dato registrado: ${ctx.windTurbines.length} aerogeneradores inventariados (tecnólogos: ${Array.from(new Set(ctx.windTurbines.map((t) => t.technologist).filter(Boolean))).join(', ') || 'sin especificar'}). Verifica continuidad óptica del anillo y comunicación con la unidad del tecnólogo.`
          : `No disponible: ${parkLabel} no tiene aerogeneradores registrados todavía en el almacén local.`,
    });
  }

  return { resolvedSymptom, checks };
}

/**
 * Motor determinista de Consultas Técnicas en Español sobre IndexedDB (0% IA externa, 0 llamadas de red).
 * Toda respuesta separa explícitamente:
 * - Dato registrado
 * - Resultado calculado
 * - Hipótesis
 * - Comprobación recomendada
 * - No disponible
 */
export async function executeLocalTechnicalQuery(params: {
  query: string;
  scopedInstallationId?: string | 'all';
  database?: PSPnetDatabase;
}): Promise<LocalAssistantQueryResponse> {
  const {
    query,
    scopedInstallationId = 'all',
    database = db,
  } = params;

  const cleanQuery = sanitizeText(query);
  const normQ = normalizeForSearch(cleanQuery);
  const ctx = await loadAssistantContext(scopedInstallationId, database);

  const instMap = new Map(ctx.installations.map((i) => [i.id, i]));
  const grpMap = new Map(ctx.groups.map((g) => [g.id, g]));
  const devMap = new Map(ctx.devices.map((d) => [d.id, d]));
  const netMap = new Map(ctx.networks.map((n) => [n.id, n]));

  const scopeDescription =
    scopedInstallationId !== 'all' && ctx.installations[0]
      ? `Instalación: «${ctx.installations[0].name}»`
      : `Toda la base local (${ctx.installations.length} instalaciones)`;

  if (!cleanQuery) {
    return {
      query: '',
      detectedIntentTitle: 'Consulta vacía',
      scopeDescription,
      blocks: [
        {
          kind: 'recommended_check',
          title: 'Ejemplos de consultas locales que puedes realizar en español',
          items: [
            'Escribe una dirección IPv4 o CIDR (ej. «10.205.88.10» o «192.168.10.0/24») para localizar el equipo, máscara, gateway, NAT y enlaces explícitos.',
            'Pregunta por conflictos o auditoría: «¿Qué IPs duplicadas o errores de gateway hay?», «Equipos sin IP o sin armario», «Enlaces sugeridos pendientes».',
            'Pregunta por camino topológico: «Camino entre Firewall y PPC» o «¿Cómo se conecta Router con Switch?».',
            'Pregunta por NAT/Firewalls o Aerogeneradores/Fauna: «Tabla NAT y firewalls», «Resumen de aerogeneradores con avifauna o quirópteros».',
          ],
        },
      ],
      shortcuts: [],
    };
  }

  // GUARDIA ESTRICTA 1: Detectar si el usuario pide ejecutar ping, traceroute, telnet, ssh o escaneo en vivo
  const asksActiveNetworkProbe =
    /\b(haz|hacer|ejecuta|ejecutar|lanza|lanzar|prueba|probar|testea)\b.*\b(ping|telnet|ssh|traceroute|tracert|nmap|arp|snmp)\b/i.test(
      normQ
    ) || /^(ping|telnet|traceroute|tracert|ssh|nmap)\b/i.test(normQ);

  // Detectar IPs o CIDRs mencionados explícitamente en la pregunta
  const cidrMatch = /(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})/.exec(cleanQuery);
  const ipv4Matches =
    cleanQuery.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g)?.filter((ip) =>
      parseIpv4ToInt(ip) !== null
    ) ?? [];

  // CASO A: Petición de prueba activa de red (Ping / Telnet / Traceroute / SSH)
  if (asksActiveNetworkProbe) {
    const targetIp = ipv4Matches[0];
    const matchingIpRecords = targetIp
      ? ctx.ipAddresses.filter((i) => i.address === targetIp)
      : [];

    const blocks: EpistemicAnswerBlock[] = [
      {
        kind: 'not_available',
        title: 'Ejecución activa de sondas de red (ping / Telnet / SSH / traceroute)',
        items: [
          'PSPnet Manager es una aplicación web estática 100 % local en navegador sin agentes de red ni servidores intermedios: NO ejecuta ni puede afirmar haber ejecutado ping, Telnet, traceroute, SNMP ni conexiones SSH sobre equipos reales.',
        ],
      },
    ];

    if (targetIp) {
      if (matchingIpRecords.length > 0) {
        blocks.push({
          kind: 'registered_data',
          title: `Datos registrados en IndexedDB para la IP ${targetIp}`,
          items: matchingIpRecords.map((rec) => {
            const dev = devMap.get(rec.deviceId);
            const inst = instMap.get(rec.installationId);
            return `Asignada a «${dev?.name ?? 'Equipo'}» (${dev ? getRoleLabel(dev.role) : '—'}) en «${inst?.name ?? '—'}» · Categoría: ${IP_CATEGORY_LABELS[rec.category]} · Máscara: /${rec.prefixLength} (${prefixToMask(rec.prefixLength)}) · Gateway: ${rec.gateway || 'no registrado'}.`;
          }),
        });
      } else {
        blocks.push({
          kind: 'not_available',
          title: `Registro de la IP ${targetIp}`,
          items: [
            `La dirección ${targetIp} no figura registrada en ningún dispositivo dentro del alcance actual (${scopeDescription}).`,
          ],
        });
      }
    }

    blocks.push({
      kind: 'recommended_check',
      title: 'Comprobación recomendada desde consola o puesto de operación autorizado',
      items: targetIp
        ? [
            `Ejecuta manualmente desde un terminal con visibilidad hacia la red OT/VRF correspondiente: ping ${targetIp}`,
            matchingIpRecords[0]?.gateway
              ? `Verifica también alcanzabilidad del gateway registrado: ping ${matchingIpRecords[0].gateway}`
              : 'Si la prueba es a través de NAT corporativa, verifica la regla de traducción en el Firewall asociado.',
          ]
        : [
            'Ejecuta la prueba de conectividad desde un puesto de ingeniería o salto autorizado en la VRF correspondiente y anota el resultado en una sesión de Diagnóstico Guiado.',
          ],
    });

    const firstRec = matchingIpRecords[0];
    return {
      query: cleanQuery,
      detectedIntentTitle: 'Solicitud de sonda activa de red (No ejecutable desde navegador)',
      scopeDescription,
      blocks,
      shortcuts: firstRec
        ? [
            {
              label: 'Abrir Inventario de la planta',
              route: `/inventario?installationId=${firstRec.installationId}`,
            },
          ]
        : [],
      suggestedDiagnosticDraft: firstRec
        ? {
            installationId: firstRec.installationId,
            deviceId: firstRec.deviceId,
            symptom: `Comprobación de conectividad hacia ${targetIp}`,
            presetKey:
              firstRec.category === 'nat_corporate'
                ? 'no_corporate_nat_reachability'
                : 'local_gateway_or_vlan_loss',
          }
        : undefined,
    };
  }

  // CASO B: Consulta sobre un rango CIDR concreto (ej. "192.168.10.0/24")
  if (cidrMatch) {
    const parsed = parseCidr(`${cidrMatch[1]}/${cidrMatch[2]}`);
    if (parsed) {
      const matchingNetworks = ctx.networks.filter(
        (n) => n.cidr === parsed.canonicalCidr
      );
      const containedIps = ctx.ipAddresses.filter(
        (ip) => ip.ipInt >= parsed.networkInt && ip.ipInt <= parsed.broadcastInt
      );

      const blocks: EpistemicAnswerBlock[] = [
        {
          kind: 'calculated_result',
          title: `Cálculo IPv4 determinista para ${parsed.canonicalCidr}`,
          items: [
            `Dirección de red: ${parsed.networkAddress} · Máscara decimal: ${parsed.subnetMask} (/${parsed.prefixLength}) · Broadcast: ${parsed.broadcastAddress}.`,
            `Rango útil de hosts: ${parsed.usableFirst} – ${parsed.usableLast} (${parsed.usableHostsCount} hosts útiles).`,
            `Ocupación registrada en alcance actual: ${containedIps.length} dirección(es) IPv4 dentro de este bloque.`,
          ],
        },
      ];

      if (matchingNetworks.length > 0 || containedIps.length > 0) {
        const regItems: string[] = [];
        for (const n of matchingNetworks) {
          regItems.push(
            `Subred declarada «${n.name}» en «${instMap.get(n.installationId)?.name ?? '—'}»${n.vlanId ? ` · VLAN ${n.vlanId}` : ''}${n.defaultGateway ? ` · GW defecto ${n.defaultGateway}` : ''}.`
          );
        }
        for (const ip of containedIps.slice(0, 15)) {
          const dev = devMap.get(ip.deviceId);
          regItems.push(
            `IP ${ip.address}/${ip.prefixLength} → «${dev?.name ?? 'Equipo'}» (${instMap.get(ip.installationId)?.name ?? '—'}) [${IP_CATEGORY_LABELS[ip.category]}].`
          );
        }
        blocks.push({
          kind: 'registered_data',
          title: 'Subredes y direcciones IPv4 registradas en este rango',
          items: regItems,
        });
      } else {
        blocks.push({
          kind: 'not_available',
          title: 'Registros en IndexedDB para este bloque CIDR',
          items: [
            `No hay ninguna subred ni dirección IP registrada dentro de ${parsed.canonicalCidr} en ${scopeDescription}.`,
          ],
        });
      }

      return {
        query: cleanQuery,
        detectedIntentTitle: `Análisis de Subred CIDR ${parsed.canonicalCidr}`,
        scopeDescription,
        blocks,
        shortcuts:
          matchingNetworks[0]
            ? [
                {
                  label: 'Ver en Inventario',
                  route: `/inventario?installationId=${matchingNetworks[0].installationId}`,
                },
              ]
            : [],
      };
    }
  }

  // CASO C: Consulta por dirección IPv4 exacta (ej. "¿Quién tiene la 10.205.88.10?")
  if (ipv4Matches.length >= 1 && !normQ.includes('camino') && !normQ.includes('ruta')) {
    const targetIp = ipv4Matches[0];
    const ipInt = parseIpv4ToInt(targetIp)!;
    const exactIps = ctx.ipAddresses.filter((i) => i.address === targetIp);
    const containingNets = ctx.networks.filter(
      (n) => ipInt >= n.networkInt && ipInt <= n.broadcastInt
    );

    const blocks: EpistemicAnswerBlock[] = [];

    if (exactIps.length > 0) {
      const regLines: string[] = [];
      const calcLines: string[] = [];

      for (const rec of exactIps) {
        const dev = devMap.get(rec.deviceId);
        const inst = instMap.get(rec.installationId);
        const grp = dev?.groupId ? grpMap.get(dev.groupId) : undefined;
        const linkedLoc = rec.linkedLocalIpId
          ? ctx.ipAddresses.find((x) => x.id === rec.linkedLocalIpId)
          : undefined;
        const siblingNats = ctx.ipAddresses.filter(
          (x) => x.linkedLocalIpId === rec.id
        );
        const fw = dev?.natFirewallDeviceId
          ? devMap.get(dev.natFirewallDeviceId)
          : undefined;

        regLines.push(
          `Equipo: «${dev?.name ?? 'Desconocido'}» (${dev ? getRoleLabel(dev.role) : '—'}) en instalación «${inst?.name ?? '—'}» · Armario: ${grp?.name ?? 'Sin armario asignado'}.`
        );
        regLines.push(
          `IP: ${rec.address}/${rec.prefixLength} · Categoría: ${IP_CATEGORY_LABELS[rec.category]}${rec.vrfScope ? ` · VRF: ${rec.vrfScope}` : ''}${rec.vlanId ? ` · VLAN ${rec.vlanId}` : ''} · Gateway: ${rec.gateway || 'no registrado'}.`
        );
        if (linkedLoc) {
          regLines.push(
            `Traducción NAT vinculada hacia IP local: ${linkedLoc.address}/${linkedLoc.prefixLength}${fw ? ` a través de Firewall «${fw.name}»` : ''}.`
          );
        }
        if (siblingNats.length > 0) {
          regLines.push(
            `Traducida externamente mediante IP NAT: ${siblingNats.map((n) => `${n.address}/${n.prefixLength}`).join(', ')}${fw ? ` (Firewall «${fw.name}»)` : ''}.`
          );
        }

        const devConns = ctx.connections.filter(
          (c) =>
            c.sourceDeviceId === rec.deviceId ||
            c.targetDeviceId === rec.deviceId
        );
        if (devConns.length > 0) {
          for (const c of devConns) {
            const peerId =
              c.sourceDeviceId === rec.deviceId
                ? c.targetDeviceId
                : c.sourceDeviceId;
            regLines.push(
              `Enlace explícito registrado: «${dev?.name ?? 'Equipo'}» ↔ «${devMap.get(peerId)?.name ?? 'Vecino'}» (${CONNECTION_MEDIUM_LABELS[c.mediumType]} · ${CONNECTION_STATE_LABELS[c.validationState]}).`
            );
          }
        }

        const netSpec = computeNetworkFromIpAndPrefix(ipInt, rec.prefixLength);
        calcLines.push(
          `Subred calculada de ${rec.address}/${rec.prefixLength}: red ${netSpec.networkAddress}, máscara ${netSpec.subnetMask}, broadcast ${netSpec.broadcastAddress}.`
        );
        const assocNet = rec.networkId ? netMap.get(rec.networkId) : undefined;
        const issues = evaluateIpCoherence({
          address: rec.address,
          prefixLength: rec.prefixLength,
          gateway: rec.gateway,
          associatedNetworkCidr: assocNet?.cidr,
          associatedNetworkVlan: assocNet?.vlanId,
          ipVlanId: rec.vlanId,
        });
        if (issues.length > 0) {
          calcLines.push(
            ...issues.map((iss) => `Incidencia detectada: ${iss.message}`)
          );
        } else {
          calcLines.push('Coherencia IPv4 / Gateway verificada sin errores.');
        }
      }

      if (exactIps.length > 1) {
        calcLines.push(
          `Atención: esta dirección IP (${targetIp}) aparece registrada ${exactIps.length} veces en el alcance consultado.`
        );
      }

      blocks.push(
        {
          kind: 'registered_data',
          title: `Datos registrados para la dirección ${targetIp}`,
          items: regLines,
        },
        {
          kind: 'calculated_result',
          title: 'Cálculo de subred y auditoría de coherencia',
          items: calcLines,
        }
      );

      const first = exactIps[0];
      return {
        query: cleanQuery,
        detectedIntentTitle: `Búsqueda exacta de dirección IPv4 (${targetIp})`,
        scopeDescription,
        blocks,
        shortcuts: [
          {
            label: 'Abrir en Inventario',
            route: `/inventario?installationId=${first.installationId}`,
          },
          {
            label: 'Abrir Esquema de Red',
            route: `/esquemas?installationId=${first.installationId}`,
          },
        ],
        suggestedDiagnosticDraft: {
          installationId: first.installationId,
          deviceId: first.deviceId,
          symptom: `Diagnóstico sobre equipo con IP ${targetIp}`,
          presetKey:
            first.category === 'nat_corporate'
              ? 'no_corporate_nat_reachability'
              : 'local_gateway_or_vlan_loss',
        },
      };
    }

    // IP no asignada, pero quizás pertenece a una subred declarada
    blocks.push({
      kind: 'not_available',
      title: `Dirección ${targetIp} no asignada`,
      items: [
        `No existe ningún dispositivo con la IP exacta ${targetIp} en ${scopeDescription}.`,
      ],
    });
    if (containingNets.length > 0) {
      blocks.push({
        kind: 'calculated_result',
        title: 'Pertenencia matemática a subredes CIDR registradas',
        items: containingNets.map(
          (n) =>
            `La IP ${targetIp} cae dentro del rango de la subred «${n.name}» (${n.cidr}${n.vlanId ? `, VLAN ${n.vlanId}` : ''}) en «${instMap.get(n.installationId)?.name ?? '—'}», por lo que figura libre en IndexedDB.`
        ),
      });
    }
    return {
      query: cleanQuery,
      detectedIntentTitle: `Consulta de dirección IPv4 (${targetIp})`,
      scopeDescription,
      blocks,
      shortcuts: [],
    };
  }

  // CASO D: Camino / Ruta topológica explícita entre dos equipos (SIN inventar enlaces por subred!)
  if (
    normQ.includes('camino') ||
    normQ.includes('ruta entre') ||
    normQ.includes('conecta') ||
    normQ.includes('trazado') ||
    normQ.includes('saltos')
  ) {
    // Buscar dispositivos cuyo nombre aparezca mencionado en la consulta
    const realDevs = ctx.devices.filter((d) => d.role !== 'device_cluster');
    const matchedDevs = realDevs
      .filter((d) => {
        const nd = normalizeForSearch(d.name);
        return nd.length >= 2 && normQ.includes(nd);
      })
      .sort((a, b) => b.name.length - a.name.length);

    if (matchedDevs.length >= 2) {
      const devA = matchedDevs[0];
      const devB =
        matchedDevs.find(
          (d) => d.id !== devA.id && d.installationId === devA.installationId
        ) ?? matchedDevs[1];

      if (devA.installationId !== devB.installationId) {
        return {
          query: cleanQuery,
          detectedIntentTitle: 'Análisis de camino topológico entre equipos',
          scopeDescription,
          blocks: [
            {
              kind: 'registered_data',
              title: 'Equipos localizados en distintas instalaciones',
              items: [
                `«${devA.name}» pertenece a «${instMap.get(devA.installationId)?.name ?? '—'}» y «${devB.name}» pertenece a «${instMap.get(devB.installationId)?.name ?? '—'}».`,
              ],
            },
            {
              kind: 'not_available',
              title: 'Trazado inter-planta WAN no inventado',
              items: [
                'Los esquemas topológicos son independientes por instalación y PSPnet Manager tiene prohibido inventar enlaces WAN/MPLS no declarados.',
              ],
            },
          ],
          shortcuts: [],
        };
      }

      const parkConns = ctx.connections.filter(
        (c) => c.installationId === devA.installationId
      );
      const explicitPath = findExplicitTopologicalPath(
        devA.id,
        devB.id,
        parkConns
      );

      if (explicitPath && explicitPath.length > 0) {
        let cursor = devA.id;
        const hopLines = explicitPath.map((conn, idx) => {
          const isSrc = conn.sourceDeviceId === cursor;
          const nextId = isSrc ? conn.targetDeviceId : conn.sourceDeviceId;
          const pA = isSrc ? conn.sourcePortLabel : conn.targetPortLabel;
          const pB = isSrc ? conn.targetPortLabel : conn.sourcePortLabel;
          const line = `Salto ${idx + 1}: «${devMap.get(cursor)?.name ?? cursor}» (${pA || 's/b'}) ↔ «${devMap.get(nextId)?.name ?? nextId}» (${pB || 's/b'}) · ${CONNECTION_MEDIUM_LABELS[conn.mediumType]} [${CONNECTION_STATE_LABELS[conn.validationState]}]`;
          cursor = nextId;
          return line;
        });

        const hasUnconfirmed = explicitPath.some(
          (c) => c.validationState !== 'confirmed'
        );

        const blocks: EpistemicAnswerBlock[] = [
          {
            kind: 'calculated_result',
            title: `Camino explícito calculado (${explicitPath.length} salto${explicitPath.length === 1 ? '' : 's'}) en «${instMap.get(devA.installationId)?.name ?? '—'}»`,
            items: hopLines,
          },
        ];

        if (hasUnconfirmed) {
          blocks.push({
            kind: 'recommended_check',
            title: 'Enlaces en estado Sugerido o Pendiente en la ruta',
            items: [
              'Al menos uno de los tramos del camino aún no está en estado «Confirmado». Verifica físicamente el parcheo en Esquemas antes de dar la ruta por definitiva.',
            ],
          });
        }

        return {
          query: cleanQuery,
          detectedIntentTitle: `Trazado topológico explícito: ${devA.name} ↔ ${devB.name}`,
          scopeDescription,
          blocks,
          shortcuts: [
            {
              label: 'Ver en Esquemas',
              route: `/esquemas?installationId=${devA.installationId}`,
            },
          ],
        };
      }

      // NO existe camino explícito en `connections`! Comprobamos si comparten subred SOLO para advertir que NO se inventan enlaces por subred!
      const ipsA = ctx.ipAddresses.filter((i) => i.deviceId === devA.id);
      const ipsB = ctx.ipAddresses.filter((i) => i.deviceId === devB.id);
      let sharedCidr: string | null = null;
      for (const ia of ipsA) {
        const netA = computeNetworkFromIpAndPrefix(ia.ipInt, ia.prefixLength);
        for (const ib of ipsB) {
          if (ib.ipInt >= netA.networkInt && ib.ipInt <= netA.broadcastInt) {
            sharedCidr = netA.canonicalCidr;
          }
        }
      }

      const blocks: EpistemicAnswerBlock[] = [
        {
          kind: 'not_available',
          title: `Sin camino topológico explícito entre «${devA.name}» y «${devB.name}»`,
          items: [
            `No existe una cadena de enlaces registrados en la tabla de Conexiones que una «${devA.name}» con «${devB.name}».`,
            sharedCidr
              ? `Aunque ambos equipos tienen direcciones dentro del rango ${sharedCidr}, PSPnet Manager NO inventa ni asume enlaces físicos por coincidencia de subred.`
              : 'Tampoco comparten subred IPv4 directa registrada.',
          ],
        },
        {
          kind: 'recommended_check',
          title: 'Acción recomendada',
          items: [
            'Revisa en la vista Esquemas qué Switch o Patch Panel intermedio interconecta ambos equipos y registra el enlace explícito boca a boca.',
          ],
        },
      ];

      return {
        query: cleanQuery,
        detectedIntentTitle: `Camino topológico: ${devA.name} ↔ ${devB.name}`,
        scopeDescription,
        blocks,
        shortcuts: [
          {
            label: 'Abrir Esquemas',
            route: `/esquemas?installationId=${devA.installationId}`,
          },
        ],
      };
    }
  }

  // CASO E: Auditoría de Conflictos IP, Duplicados, Gateways, Equipos sin IP/armario o Enlaces sugeridos
  if (
    normQ.includes('duplicad') ||
    normQ.includes('conflicto') ||
    normQ.includes('auditoria') ||
    normQ.includes('incoherencia') ||
    normQ.includes('sin ip') ||
    normQ.includes('sin armario') ||
    normQ.includes('sugerido') ||
    normQ.includes('pendiente') ||
    normQ.includes('salud') ||
    normQ.includes('error')
  ) {
    const dupLines: string[] = [];
    const coherenceLines: string[] = [];
    const missingLines: string[] = [];

    const byParkCatIp = new Map<string, string[]>();
    for (const ip of ctx.ipAddresses) {
      const k = `${ip.installationId}::${ip.category}::${ip.address}`;
      const arr = byParkCatIp.get(k) ?? [];
      arr.push(devMap.get(ip.deviceId)?.name ?? 'Equipo');
      byParkCatIp.set(k, arr);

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
        coherenceLines.push(
          `[${instMap.get(ip.installationId)?.name ?? '—'}] ${devMap.get(ip.deviceId)?.name ?? 'Equipo'} (${ip.address}/${ip.prefixLength}): ${iss.message}`
        );
      }
    }

    for (const [k, owners] of byParkCatIp.entries()) {
      if (owners.length > 1) {
        const [instId, , addr] = k.split('::');
        dupLines.push(
          `[${instMap.get(instId)?.name ?? '—'}] IP repetida ${addr} en: ${owners.join(', ')}.`
        );
      }
    }

    const ipCntByDev = new Map<string, number>();
    for (const ip of ctx.ipAddresses) {
      ipCntByDev.set(ip.deviceId, (ipCntByDev.get(ip.deviceId) ?? 0) + 1);
    }
    const realDevs = ctx.devices.filter(
      (d) => !d.isHidden && d.role !== 'device_cluster' && d.role !== 'ip_reserve'
    );
    const withoutIp = realDevs.filter(
      (d) =>
        (ipCntByDev.get(d.id) ?? 0) === 0 &&
        d.role !== 'patch_panel' &&
        d.role !== 'ups'
    );
    const withoutCab = realDevs.filter(
      (d) => !d.isVirtual && !d.parentDeviceId && !d.groupId
    );
    const unconfirmedConns = ctx.connections.filter(
      (c) => c.validationState !== 'confirmed'
    );

    if (withoutIp.length > 0) {
      missingLines.push(
        `${withoutIp.length} dispositivo(s) sin ninguna dirección IPv4 registrada: ${withoutIp
          .slice(0, 6)
          .map((d) => `${d.name} (${instMap.get(d.installationId)?.name ?? '—'})`)
          .join(', ')}${withoutIp.length > 6 ? '…' : ''}.`
      );
    }
    if (withoutCab.length > 0) {
      missingLines.push(
        `${withoutCab.length} equipo(s) físico(s) sin armario asignado: ${withoutCab
          .slice(0, 6)
          .map((d) => d.name)
          .join(', ')}${withoutCab.length > 6 ? '…' : ''}.`
      );
    }
    if (unconfirmedConns.length > 0) {
      missingLines.push(
        `${unconfirmedConns.length} enlace(s) topológicos aún en estado «Sugerido» o «Pendiente de validar».`
      );
    }

    const allCalc = [...dupLines, ...coherenceLines];
    const blocks: EpistemicAnswerBlock[] = [
      {
        kind: 'calculated_result',
        title: 'Auditoría determinista de direccionamiento IPv4 y topología',
        items:
          allCalc.length > 0
            ? allCalc.slice(0, 15)
            : [
                `0 direcciones IPv4 duplicadas y 0 incoherencias de máscara/gateway entre las ${ctx.ipAddresses.length} IPs evaluadas.`,
              ],
      },
      {
        kind: 'registered_data',
        title: 'Elementos incompletos o pendientes de confirmación',
        items:
          missingLines.length > 0
            ? missingLines
            : ['Todos los equipos activos cuentan con armario, IP y enlaces confirmados.'],
      },
    ];

    if (dupLines.length > 0 || coherenceLines.length > 0) {
      blocks.push({
        kind: 'hypothesis',
        title: 'Impacto potencial en operación',
        items: [
          'Las colisiones IPv4 dentro del mismo dominio L2 provocan oscilación en tablas ARP y cortes intermitentes en adquisición SCADA; un gateway fuera de subred impide el enrutamiento fuera de la VLAN local.',
        ],
      });
      blocks.push({
        kind: 'recommended_check',
        title: 'Comprobación recomendada',
        items: [
          'Revisa los equipos listados en Inventario / Validación y confirma en consola del switch la tabla MAC/ARP antes de emitir versión oficial.',
        ],
      });
    }

    return {
      query: cleanQuery,
      detectedIntentTitle: 'Auditoría de Consistencia, Conflictos IP y Pendientes',
      scopeDescription,
      blocks,
      shortcuts: [
        {
          label: 'Ir a Validación Oficial',
          route:
            scopedInstallationId !== 'all'
              ? `/validacion?installationId=${scopedInstallationId}`
              : '/validacion',
        },
        {
          label: 'Descargar Informe en Exportaciones',
          route:
            scopedInstallationId !== 'all'
              ? `/exportaciones?installationId=${scopedInstallationId}`
              : '/exportaciones',
        },
      ],
    };
  }

  // CASO F: Consultas de NAT, Firewalls, VRF o Telecontrol
  if (
    normQ.includes('nat') ||
    normQ.includes('firewall') ||
    normQ.includes('vrf') ||
    normQ.includes('telecontrol')
  ) {
    const natIps = ctx.ipAddresses.filter(
      (i) => i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
    );
    const firewalls = ctx.devices.filter((d) => d.role === 'firewall');

    const items: string[] = [];
    if (firewalls.length > 0) {
      items.push(
        `Firewalls inventariados (${firewalls.length}): ${firewalls
          .map(
            (f) =>
              `«${f.name}» (${instMap.get(f.installationId)?.name ?? '—'}${f.vendor ? `, ${f.vendor}` : ''})`
          )
          .join(' · ')}.`
      );
    }
    for (const nip of natIps.slice(0, 14)) {
      const dev = devMap.get(nip.deviceId);
      const loc = nip.linkedLocalIpId
        ? ctx.ipAddresses.find((x) => x.id === nip.linkedLocalIpId)
        : ctx.ipAddresses.find(
            (x) => x.deviceId === nip.deviceId && x.category === 'local'
          );
      const fw = dev?.natFirewallDeviceId
        ? devMap.get(dev.natFirewallDeviceId)
        : undefined;
      items.push(
        `[${instMap.get(nip.installationId)?.name ?? '—'}] «${dev?.name ?? 'Equipo'}»: IP Externa/NAT ${nip.address}/${nip.prefixLength}${nip.vrfScope ? ` (${nip.vrfScope})` : ''} ↔ IP Local ${loc ? `${loc.address}/${loc.prefixLength}` : 'no vinculada'}${fw ? ` · FW: ${fw.name}` : ''}.`
      );
    }

    return {
      query: cleanQuery,
      detectedIntentTitle: 'Consulta de Traducción NAT, Firewalls y Telecontrol',
      scopeDescription,
      blocks: [
        {
          kind: 'calculated_result',
          title: 'Recuento de frontera y traducciones',
          items: [
            `${firewalls.length} Firewall(s) y ${natIps.length} dirección(es) Corporativas / NAT / Telecontrol registradas en ${scopeDescription}.`,
          ],
        },
        items.length > 0
          ? {
              kind: 'registered_data',
              title: 'Detalle de traducciones NAT y Firewalls registrados',
              items,
            }
          : {
              kind: 'not_available',
              title: 'Sin registros NAT / Firewall',
              items: [
                'No hay direcciones IP de categoría Corporativa/NAT/TSO ni equipos Firewall en el alcance actual.',
              ],
            },
      ],
      shortcuts: [
        {
          label: 'Exportar Matriz NAT / Firewalls',
          route:
            scopedInstallationId !== 'all'
              ? `/exportaciones?installationId=${scopedInstallationId}`
              : '/exportaciones',
        },
      ],
    };
  }

  // CASO G: Consultas sobre Aerogeneradores, Tecnólogos (Omterra, Vestas, Gamesa...), PLC, Avifauna o Quirópteros
  if (
    normQ.includes('aero') ||
    normQ.includes('turbina') ||
    normQ.includes('avifauna') ||
    normQ.includes('quiroptero') ||
    normQ.includes('murcielago') ||
    normQ.includes('tecnologo') ||
    normQ.includes('omterra') ||
    normQ.includes('vestas') ||
    normQ.includes('gamesa') ||
    normQ.includes('nordex')
  ) {
    const totalTb = ctx.windTurbines.length;
    const withAviAuto = ctx.windTurbines.filter((t) => t.avifaunaMode === 'auto');
    const withAviMan = ctx.windTurbines.filter((t) => t.avifaunaMode === 'manual');
    const withChiro = ctx.windTurbines.filter((t) => t.hasChiroptera);

    const byTech = new Map<string, number>();
    for (const t of ctx.windTurbines) {
      const k = t.technologist.trim() || 'Sin tecnólogo';
      byTech.set(k, (byTech.get(k) ?? 0) + 1);
    }

    return {
      query: cleanQuery,
      detectedIntentTitle: 'Consulta de Parque Eólico, Tecnólogos y Sistemas Ambientales',
      scopeDescription,
      blocks: [
        {
          kind: 'calculated_result',
          title: ' Totales calculados sobre el inventario de aerogeneradores',
          items: [
            `Total aerogeneradores en alcance: ${totalTb} máquinas.`,
            `Reparto por tecnólogo: ${
              byTech.size > 0
                ? Array.from(byTech.entries())
                    .map(([k, v]) => `${k}: ${v}`)
                    .join(' · ')
                : 'Ninguno'
            }.`,
            `Vigilancia ambiental activa: Avifauna Automática en ${withAviAuto.length} aero(s), Avifauna Manual en ${withAviMan.length} aero(s) y Quirópteros en ${withChiro.length} aero(s).`,
          ],
        },
        totalTb > 0
          ? {
              kind: 'registered_data',
              title: 'Muestra de máquinas registradas',
              items: ctx.windTurbines.slice(0, 12).map((t) => {
                const pName = instMap.get(t.installationId)?.name ?? '—';
                return `[${pName}] ${t.turbineNumber} · Tecnólogo: ${t.technologist || '—'}${t.model ? ` (${t.model})` : ''}${t.plcType ? ` · PLC ${t.plcType}` : ''}${t.swVersion ? ` · SW ${t.swVersion}` : ''} · Avifauna: ${t.avifaunaMode}${t.hasChiroptera ? ' · Quirópteros: Sí' : ''}.`;
              }),
            }
          : {
              kind: 'not_available',
              title: 'Sin aerogeneradores en este alcance',
              items: [
                'No hay máquinas registradas en el almacén de Aerogeneradores para el filtro seleccionado.',
              ],
            },
      ],
      shortcuts: [
        {
          label: 'Abrir Aerogeneradores',
          route:
            scopedInstallationId !== 'all'
              ? `/aerogeneradores?installationId=${scopedInstallationId}`
              : '/aerogeneradores',
        },
      ],
    };
  }

  // CASO H: Búsqueda abierta por nombre de dispositivo, proveedor, modelo, armario o instalación (o resumen general)
  const tokens = normQ
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['que', 'cual', 'como', 'donde', 'tiene', 'hay', 'del', 'las', 'los', 'para', 'con', 'una', 'por'].includes(t));

  const matchedDevices = ctx.devices
    .filter((d) => d.role !== 'device_cluster')
    .filter((d) => {
      const hay = normalizeForSearch(
        `${d.name} ${getRoleLabel(d.role)} ${d.vendor} ${d.model} ${d.serialNumber} ${d.notes}`
      );
      return tokens.length > 0 && tokens.every((tk) => hay.includes(tk));
    });

  const matchedInsts = ctx.installations.filter((i) => {
    const hay = normalizeForSearch(
      `${i.name} ${i.code ?? ''} ${i.location} ${INSTALLATION_TYPE_LABELS[i.type]}`
    );
    return tokens.length > 0 && tokens.every((tk) => hay.includes(tk));
  });

  if (matchedDevices.length > 0 || matchedInsts.length > 0) {
    const regItems: string[] = [];

    for (const inst of matchedInsts.slice(0, 6)) {
      regItems.push(
        `Instalación «${inst.name}»${inst.code ? ` (${inst.code})` : ''} · ${INSTALLATION_TYPE_LABELS[inst.type]} · Ubicación: ${inst.location || '—'} · Potencia: ${inst.nominalPowerMw ?? '—'} MW · Estado: ${VALIDATION_STATUS_LABELS[inst.status]}.`
      );
    }

    for (const d of matchedDevices.slice(0, 12)) {
      const dIps = ctx.ipAddresses
        .filter((ip) => ip.deviceId === d.id)
        .map((ip) => `${ip.address}/${ip.prefixLength} [${IP_CATEGORY_LABELS[ip.category]}]`)
        .join(', ');
      const grp = d.groupId ? grpMap.get(d.groupId) : undefined;
      regItems.push(
        `Dispositivo «${d.name}» (${getRoleLabel(d.role)}) en «${instMap.get(d.installationId)?.name ?? '—'}» · Armario: ${grp ? `${grp.name} (${GROUP_TYPE_LABELS[grp.type]})` : 'Sin armario'} · Proveedor/Modelo: ${[d.vendor, d.model].filter(Boolean).join(' ') || '—'} · IPs: ${dIps || 'Sin IP'}.`
      );
    }

    const firstDev = matchedDevices[0];
    const firstInst = matchedInsts[0];
    const focusInstId = firstDev?.installationId ?? firstInst?.id;

    return {
      query: cleanQuery,
      detectedIntentTitle: 'Búsqueda técnica en Inventario e Instalaciones',
      scopeDescription,
      blocks: [
        {
          kind: 'calculated_result',
          title: 'Coincidencias encontradas en IndexedDB',
          items: [
            `${matchedInsts.length} instalación(es) y ${matchedDevices.length} dispositivo(s) coinciden con «${cleanQuery}».`,
          ],
        },
        {
          kind: 'registered_data',
          title: 'Fichas registradas',
          items: regItems,
        },
      ],
      shortcuts: focusInstId
        ? [
            {
              label: 'Abrir Inventario',
              route: `/inventario?installationId=${focusInstId}`,
            },
            {
              label: 'Abrir Esquema',
              route: `/esquemas?installationId=${focusInstId}`,
            },
          ]
        : [],
      suggestedDiagnosticDraft: firstDev
        ? {
            installationId: firstDev.installationId,
            deviceId: firstDev.id,
            symptom: `Revisión técnica sobre «${firstDev.name}»`,
            presetKey: 'local_gateway_or_vlan_loss',
          }
        : undefined,
    };
  }

  // Respuesta de resumen global + declaración honesta de No disponible si buscaba algo inexistente
  const realDevicesCount = ctx.devices.filter(
    (d) => d.role !== 'device_cluster'
  ).length;

  return {
    query: cleanQuery,
    detectedIntentTitle: 'Resumen del estado local y alcance de la consulta',
    scopeDescription,
    blocks: [
      {
        kind: 'not_available',
        title: 'Sin coincidencias literales para el término consultado',
        items: [
          `No se encontraron equipos, direcciones IPv4 ni parques que coincidan literalmente con «${cleanQuery}» en ${scopeDescription}.`,
        ],
      },
      {
        kind: 'calculated_result',
        title: 'Inventario total disponible actualmente en este alcance',
        items: [
          `${ctx.installations.length} instalación(es) · ${ctx.groups.length} armario(s)/ubicaciones · ${realDevicesCount} dispositivo(s) · ${ctx.ipAddresses.length} direcciones IPv4 · ${ctx.networks.length} subredes CIDR · ${ctx.connections.length} enlaces explícitos · ${ctx.windTurbines.length} aerogeneradores.`,
        ],
      },
      {
        kind: 'recommended_check',
        title: 'Sugerencias para afinar la consulta',
        items: [
          'Prueba indicando una IP exacta (ej. 10.61.231.168), un rango CIDR (ej. 192.168.1.0/24), el nombre de un equipo/proveedor o pide «auditoría de conflictos IP», «matriz NAT» o «camino entre EquipoA y EquipoB».',
        ],
      },
    ],
    shortcuts: [],
  };
}
