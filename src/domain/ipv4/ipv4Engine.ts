import type { SubnetColorRule } from '../models/entities';
import { sanitizeText } from '../../utils/sanitize';

const IPV4_OCTET_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export interface ParsedNetworkSpec {
  canonicalCidr: string;
  networkAddress: string;
  broadcastAddress: string;
  subnetMask: string;
  prefixLength: number;
  networkInt: number;
  broadcastInt: number;
  usableFirst: string;
  usableLast: string;
  usableHostsCount: number;
  hadHostBitsSet: boolean;
}

export interface AddressingValidationIssue {
  code:
    | 'IP_OUTSIDE_ASSOCIATED_SUBNET'
    | 'GATEWAY_OUTSIDE_SUBNET'
    | 'GATEWAY_EQUALS_IP'
    | 'IP_IS_NETWORK_ADDRESS'
    | 'IP_IS_BROADCAST_ADDRESS'
    | 'DUPLICATE_IP_IN_INSTALLATION'
    | 'VLAN_MISMATCH_WITH_NETWORK';
  severity: 'warning' | 'error';
  message: string;
}

/**
 * Convierte una dirección IPv4 válida `A.B.C.D` en entero sin signo de 32 bits (`0` a `4294967295`).
 * Devuelve `null` si el formato es inválido, tiene octetos con ceros ambiguos malformados o supera 255.
 */
/**
 * Recupera máscaras o direcciones IPv4 cuyos puntos decimales fueron eliminados por Excel
 * en configuración regional española al interpretar bloques de 3 cifras como separadores de miles
 * (ej. `255.255.255.240` guardado como número `255255255240`, o `192.168.160.254` como `192168160254`).
 */
export function recoverExcelDotStrippedIpv4(rawInput: string | number | null | undefined): string {
  const clean = sanitizeText(
    typeof rawInput === 'number' && Number.isFinite(rawInput)
      ? Math.trunc(rawInput).toString()
      : String(rawInput ?? '')
  );
  if (!clean || clean.includes('.') || clean.includes('/')) return clean;
  if (!/^\d{10,12}$/.test(clean)) return clean;

  const o4 = Number(clean.slice(-3));
  const o3 = Number(clean.slice(-6, -3));
  const o2 = Number(clean.slice(-9, -6));
  const o1 = Number(clean.slice(0, -9));
  if (
    o1 >= 0 &&
    o1 <= 255 &&
    o2 >= 0 &&
    o2 <= 255 &&
    o3 >= 0 &&
    o3 <= 255 &&
    o4 >= 0 &&
    o4 <= 255
  ) {
    return `${o1}.${o2}.${o3}.${o4}`;
  }
  return clean;
}

export function parseIpv4ToInt(rawIp: string | null | undefined): number | null {
  const clean = sanitizeText(rawIp);
  const match = IPV4_OCTET_REGEX.exec(clean);
  if (!match) return null;

  const octets = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4]),
  ];

  for (const part of octets) {
    if (!Number.isInteger(part) || part < 0 || part > 255) {
      return null;
    }
  }

  return (
    (((octets[0] << 24) >>> 0) |
      (octets[1] << 16) |
      (octets[2] << 8) |
      octets[3]) >>>
    0
  );
}

export function isValidIpv4(rawIp: string | null | undefined): boolean {
  return parseIpv4ToInt(rawIp) !== null;
}

/**
 * Convierte un entero sin signo de 32 bits en representación canónica `A.B.C.D`.
 */
export function intToIpv4(ipInt: number): string {
  const unsigned = ipInt >>> 0;
  const o1 = (unsigned >>> 24) & 255;
  const o2 = (unsigned >>> 16) & 255;
  const o3 = (unsigned >>> 8) & 255;
  const o4 = unsigned & 255;
  return `${o1}.${o2}.${o3}.${o4}`;
}

/**
 * Convierte una longitud de prefijo (`0..32`) en entero de máscara sin signo de 32 bits.
 */
export function prefixToMaskInt(prefixLength: number): number {
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > 32) {
    throw new Error(`Prefijo CIDR inválido: /${prefixLength}. Debe estar entre /0 y /32.`);
  }
  if (prefixLength === 0) return 0;
  return (0xffffffff << (32 - prefixLength)) >>> 0;
}

/**
 * Convierte una longitud de prefijo (`0..32`) en máscara decimal punteada (`255.255.255.0`).
 */
export function prefixToMask(prefixLength: number): string {
  return intToIpv4(prefixToMaskInt(prefixLength));
}

/**
 * Convierte una máscara decimal punteada contigua (`255.255.240.0`) en su prefijo (`20`).
 * Rechaza máscaras discontinuas inválidas (p. ej. `255.0.255.0`).
 */
export function maskToPrefix(rawMask: string | null | undefined): number | null {
  const maskInt = parseIpv4ToInt(rawMask);
  if (maskInt === null) return null;

  if (maskInt === 0) return 0;

  let seenZeroBit = false;
  let onesCount = 0;
  for (let bit = 31; bit >= 0; bit -= 1) {
    const isOne = ((maskInt >>> bit) & 1) === 1;
    if (isOne) {
      if (seenZeroBit) {
        return null;
      }
      onesCount += 1;
    } else {
      seenZeroBit = true;
    }
  }
  return onesCount;
}

/**
 * Acepta flexiblemente prefijos como `24`, `/24` o máscaras decimales como `255.255.255.0`
 * (formatos mixtos reales presentes en Plantilla_Direccionamiento_AljarafePS_v6.xlsx y EcoNetFlow).
 */
export function parsePrefixOrMask(
  rawInput: string | number | null | undefined
): number | null {
  if (typeof rawInput === 'number') {
    if (Number.isInteger(rawInput) && rawInput >= 0 && rawInput <= 32) {
      return rawInput;
    }
    const recoveredFromNum = recoverExcelDotStrippedIpv4(rawInput);
    if (recoveredFromNum.includes('.')) {
      return maskToPrefix(recoveredFromNum);
    }
    return null;
  }

  const clean = sanitizeText(rawInput);
  if (!clean) return null;

  if (/^\/?\d{1,2}$/.test(clean)) {
    const num = Number(clean.replace('/', ''));
    return num >= 0 && num <= 32 ? num : null;
  }

  return maskToPrefix(recoverExcelDotStrippedIpv4(clean));
}

/**
 * Calcula todos los parámetros canónicos de una red a partir de una IP/red base y un prefijo.
 */
export function computeNetworkFromIpAndPrefix(
  ipOrNetInt: number,
  prefixLength: number
): ParsedNetworkSpec {
  const maskInt = prefixToMaskInt(prefixLength);
  const networkInt = (ipOrNetInt & maskInt) >>> 0;
  const hostMask = (~maskInt) >>> 0;
  const broadcastInt = (networkInt | hostMask) >>> 0;
  const hadHostBitsSet = networkInt !== (ipOrNetInt >>> 0);

  let usableFirstInt = networkInt;
  let usableLastInt = broadcastInt;
  let usableHostsCount = 0;

  if (prefixLength === 32) {
    usableHostsCount = 1;
  } else if (prefixLength === 31) {
    usableHostsCount = 2;
  } else {
    usableFirstInt = (networkInt + 1) >>> 0;
    usableLastInt = (broadcastInt - 1) >>> 0;
    usableHostsCount = Math.max(0, 2 ** (32 - prefixLength) - 2);
  }

  const networkAddress = intToIpv4(networkInt);

  return {
    canonicalCidr: `${networkAddress}/${prefixLength}`,
    networkAddress,
    broadcastAddress: intToIpv4(broadcastInt),
    subnetMask: intToIpv4(maskInt),
    prefixLength,
    networkInt,
    broadcastInt,
    usableFirst: intToIpv4(usableFirstInt),
    usableLast: intToIpv4(usableLastInt),
    usableHostsCount,
    hadHostBitsSet,
  };
}

/**
 * Parsea una cadena CIDR como `172.16.32.0/20` o `172.16.32.24/255.255.240.0` y devuelve
 * su representación canónica normalizada (`172.16.32.0/20`).
 */
export function parseCidr(rawCidr: string | null | undefined): ParsedNetworkSpec | null {
  const clean = sanitizeText(rawCidr);
  const slashIdx = clean.indexOf('/');
  if (slashIdx <= 0) return null;

  const ipPart = clean.slice(0, slashIdx).trim();
  const maskOrPrefixPart = clean.slice(slashIdx + 1).trim();

  const ipInt = parseIpv4ToInt(ipPart);
  const prefix = parsePrefixOrMask(maskOrPrefixPart);
  if (ipInt === null || prefix === null) {
    return null;
  }

  return computeNetworkFromIpAndPrefix(ipInt, prefix);
}

/**
 * Determina matemáticamente si una dirección IP pertenece a un rango CIDR dado.
 * Nota: la pertenencia a subred NO implica conexión física directa.
 */
export function isIpInNetwork(
  ipAddressOrInt: string | number,
  cidrOrSpec: string | Pick<ParsedNetworkSpec, 'networkInt' | 'broadcastInt'>
): boolean {
  const ipInt =
    typeof ipAddressOrInt === 'number'
      ? ipAddressOrInt >>> 0
      : parseIpv4ToInt(ipAddressOrInt);
  if (ipInt === null) return false;

  const spec =
    typeof cidrOrSpec === 'string' ? parseCidr(cidrOrSpec) : cidrOrSpec;
  if (!spec) return false;

  return ipInt >= spec.networkInt && ipInt <= spec.broadcastInt;
}

/**
 * Resuelve el color efectivo de una red o dirección IP evaluando:
 * 1. `colorOverride` explícito de la red si existe.
 * 2. La regla global habilitada con prefijo más específico (longest-prefix match).
 * 3. Color neutro por defecto si ninguna regla coincide.
 */
export function resolveNetworkColor(
  cidrOrIp: string,
  rules: SubnetColorRule[],
  colorOverride?: string,
  fallbackColor = '#64748b'
): string {
  const cleanOverride = sanitizeText(colorOverride);
  if (cleanOverride) {
    return cleanOverride;
  }

  const parsedTarget = cidrOrIp.includes('/')
    ? parseCidr(cidrOrIp)
    : (() => {
        const ipInt = parseIpv4ToInt(cidrOrIp);
        return ipInt !== null ? computeNetworkFromIpAndPrefix(ipInt, 32) : null;
      })();

  if (!parsedTarget) return fallbackColor;

  let bestMatch: { prefixLength: number; colorHex: string } | null = null;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const ruleSpec = parseCidr(rule.cidr);
    if (!ruleSpec) continue;

    const contained =
      parsedTarget.networkInt >= ruleSpec.networkInt &&
      parsedTarget.broadcastInt <= ruleSpec.broadcastInt;

    if (contained) {
      if (!bestMatch || ruleSpec.prefixLength > bestMatch.prefixLength) {
        bestMatch = {
          prefixLength: ruleSpec.prefixLength,
          colorHex: rule.colorHex,
        };
      }
    }
  }

  return bestMatch ? bestMatch.colorHex : fallbackColor;
}

/**
 * Analiza coherencia de una configuración IPv4 (red, broadcast, pertenencia a subred declarada,
 * gateway dentro de subred y coherencia de VLAN) sin bloquear el guardado cuando se trata de
 * advertencias o incidencias documentadas a depurar (caso real Aljarafe fila 52 y NAT duplicadas).
 */
export function evaluateIpCoherence(params: {
  address: string;
  prefixLength: number;
  gateway?: string;
  associatedNetworkCidr?: string;
  associatedNetworkVlan?: number;
  ipVlanId?: number;
}): AddressingValidationIssue[] {
  const issues: AddressingValidationIssue[] = [];
  const ipInt = parseIpv4ToInt(params.address);
  if (ipInt === null) return issues;

  const ownSpec = computeNetworkFromIpAndPrefix(ipInt, params.prefixLength);
  const assocSpec = params.associatedNetworkCidr
    ? parseCidr(params.associatedNetworkCidr)
    : null;
  const effectiveSpec = assocSpec ?? ownSpec;

  if (effectiveSpec.prefixLength <= 30) {
    if (ipInt === effectiveSpec.networkInt) {
      issues.push({
        code: 'IP_IS_NETWORK_ADDRESS',
        severity: 'warning',
        message: `La IP ${params.address} coincide con la dirección de red (${effectiveSpec.canonicalCidr}).`,
      });
    } else if (ipInt === effectiveSpec.broadcastInt) {
      issues.push({
        code: 'IP_IS_BROADCAST_ADDRESS',
        severity: 'warning',
        message: `La IP ${params.address} coincide con la dirección de broadcast (${effectiveSpec.broadcastAddress}).`,
      });
    }
  }

  if (assocSpec && !isIpInNetwork(ipInt, assocSpec)) {
    issues.push({
      code: 'IP_OUTSIDE_ASSOCIATED_SUBNET',
      severity: 'error',
      message: `La IP ${params.address} no pertenece a la subred asociada ${assocSpec.canonicalCidr}.`,
    });
  }

  const cleanGw = sanitizeText(params.gateway);
  if (cleanGw) {
    const gwInt = parseIpv4ToInt(cleanGw);
    if (gwInt !== null) {
      if (gwInt === ipInt) {
        issues.push({
          code: 'GATEWAY_EQUALS_IP',
          severity: 'warning',
          message: `El gateway (${cleanGw}) es idéntico a la propia dirección IP del equipo.`,
        });
      }
      if (!isIpInNetwork(gwInt, effectiveSpec)) {
        issues.push({
          code: 'GATEWAY_OUTSIDE_SUBNET',
          severity: 'error',
          message: `El gateway ${cleanGw} está fuera de la subred ${effectiveSpec.canonicalCidr}.`,
        });
      }
    }
  }

  if (
    params.associatedNetworkVlan !== undefined &&
    params.ipVlanId !== undefined &&
    params.associatedNetworkVlan !== params.ipVlanId
  ) {
    issues.push({
      code: 'VLAN_MISMATCH_WITH_NETWORK',
      severity: 'warning',
      message: `La VLAN de la IP (${params.ipVlanId}) difiere de la VLAN definida en su red (${params.associatedNetworkVlan}).`,
    });
  }

  return issues;
}

/**
 * Prioridad cromática por defecto cuando un dispositivo (ej. Switch Multi-VLAN) tiene 2 o más IPs/subredes:
 * 0 -> 10.205.x.x
 * 1 -> 10.61.x.x
 * 2 -> Resto de rangos (manteniendo orden relativo original)
 */
export function getCorporateTechnicalIpv4Priority(
  addressOrCidr: string | undefined | null
): number {
  if (!addressOrCidr) return 2;
  const clean = addressOrCidr.trim().replace(/^\[[^\]]+\]\s*/, '');
  if (clean.startsWith('10.205.')) return 0;
  if (clean.startsWith('10.61.')) return 1;
  return 2;
}

export function sortByCorporateTechnicalIpv4Priority<T>(
  items: readonly T[],
  getAddressOrCidr: (item: T) => string | undefined | null
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      rank: getCorporateTechnicalIpv4Priority(getAddressOrCidr(item)),
    }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.index - b.index))
    .map((entry) => entry.item);
}
