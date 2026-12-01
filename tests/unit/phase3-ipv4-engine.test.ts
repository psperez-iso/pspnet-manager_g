import { describe, expect, it } from 'vitest';
import {
  evaluateIpCoherence,
  intToIpv4,
  isIpInNetwork,
  maskToPrefix,
  parseCidr,
  parseIpv4ToInt,
  parsePrefixOrMask,
  prefixToMask,
  resolveNetworkColor,
} from '../../src/domain/ipv4/ipv4Engine';
import { DEFAULT_SUBNET_COLOR_RULES } from '../../src/domain/models/defaults';

describe('Fase 3 — Motor matemático IPv4, CIDR, máscaras, gateways y colores', () => {
  it('convierte bidireccionalmente IPv4 <-> entero de 32 bits sin signo y rechaza formatos inválidos', () => {
    expect(parseIpv4ToInt('0.0.0.0')).toBe(0);
    expect(parseIpv4ToInt('255.255.255.255')).toBe(4294967295);
    expect(intToIpv4(parseIpv4ToInt('172.16.208.11')!)).toBe('172.16.208.11');
    expect(parseIpv4ToInt('  10.205.33.8\u00A0 ')).toBe(181215496);

    // Casos inválidos reales (ej. gateway sin puntos en Fiscal Meters: 192168160254 o texto Intentionally blank)
    expect(parseIpv4ToInt('192168160254')).toBeNull();
    expect(parseIpv4ToInt('Intentionally blank')).toBeNull();
    expect(parseIpv4ToInt('172.16.256.1')).toBeNull();
    expect(parseIpv4ToInt('10.205.33')).toBeNull();
  });

  it('convierte máscaras decimales y prefijos mixtos de Excel rechazando máscaras discontinuas', () => {
    expect(prefixToMask(24)).toBe('255.255.255.0');
    expect(prefixToMask(20)).toBe('255.255.240.0');
    expect(prefixToMask(22)).toBe('255.255.252.0');
    expect(prefixToMask(26)).toBe('255.255.255.192');
    expect(prefixToMask(27)).toBe('255.255.255.224');
    expect(prefixToMask(28)).toBe('255.255.255.240');

    expect(maskToPrefix('255.255.255.0')).toBe(24);
    expect(maskToPrefix('255.255.240.0')).toBe(20);
    expect(maskToPrefix('255.0.255.0')).toBeNull(); // Discontinua inválida

    // Formatos heterogéneos reales de Aljarafe y EcoNetFlow
    expect(parsePrefixOrMask('/26')).toBe(26);
    expect(parsePrefixOrMask('24')).toBe(24);
    expect(parsePrefixOrMask('255.255.255.0')).toBe(24);
    expect(parsePrefixOrMask(27)).toBe(27);
  });

  it('normaliza rangos CIDR canónicos incluso si traen bits de host activos o máscara decimal', () => {
    const net20 = parseCidr('172.16.32.24/20');
    expect(net20).not.toBeNull();
    expect(net20!.canonicalCidr).toBe('172.16.32.0/20');
    expect(net20!.hadHostBitsSet).toBe(true);
    expect(net20!.subnetMask).toBe('255.255.240.0');
    expect(net20!.broadcastAddress).toBe('172.16.47.255');
    expect(net20!.usableFirst).toBe('172.16.32.1');
    expect(net20!.usableLast).toBe('172.16.47.254');
    expect(net20!.usableHostsCount).toBe(4094);

    const sasoEnel = parseCidr('10.205.33.0/28');
    expect(sasoEnel!.usableFirst).toBe('10.205.33.1');
    expect(sasoEnel!.usableLast).toBe('10.205.33.14');
    expect(sasoEnel!.broadcastAddress).toBe('10.205.33.15');
    expect(isIpInNetwork('10.205.33.8', sasoEnel!)).toBe(true);
    expect(isIpInNetwork('10.205.33.16', sasoEnel!)).toBe(false);
  });

  it('detecta el caso real de incoherencia de subred/gateway de Aljarafe fila 52 (SNC 3 GW 1)', () => {
    // En fila 52: IP 172.16.32.24 y GW 172.16.32.254 declarados erróneamente en subred 172.17.32.0/20
    const issues = evaluateIpCoherence({
      address: '172.16.32.24',
      prefixLength: 20,
      gateway: '172.16.32.254',
      associatedNetworkCidr: '172.17.32.0/20',
    });

    const codes = issues.map((i) => i.code);
    expect(codes).toContain('IP_OUTSIDE_ASSOCIATED_SUBNET');
    expect(codes).toContain('GATEWAY_OUTSIDE_SUBNET');
  });

  it('resuelve colores por reglas iniciales CIDR y respeta longest-prefix match y colorOverride', () => {
    expect(resolveNetworkColor('192.168.160.0/24', DEFAULT_SUBNET_COLOR_RULES)).toBe('#eab308'); // Amarillo
    expect(resolveNetworkColor('10.205.33.8', DEFAULT_SUBNET_COLOR_RULES)).toBe('#22c55e'); // Verde
    expect(resolveNetworkColor('10.61.231.173', DEFAULT_SUBNET_COLOR_RULES)).toBe('#3b82f6'); // Azul
    expect(
      resolveNetworkColor('10.223.78.0/24', DEFAULT_SUBNET_COLOR_RULES, '#f97316')
    ).toBe('#f97316'); // Naranja ISOTROL (override explícito)
  });
});
