import type { SubnetColorRule } from './entities';

/**
 * Reglas iniciales de color configurables exigidas en SPECIFICATIONS.md §6 y CLAUDE.md §7.
 */
export const DEFAULT_SUBNET_COLOR_RULES: SubnetColorRule[] = [
  {
    id: 'rule-192-168',
    cidr: '192.168.0.0/16',
    label: 'Redes locales 192.168.0.0/16',
    colorHex: '#eab308', // Amarillo
    enabled: true,
  },
  {
    id: 'rule-10-205',
    cidr: '10.205.0.0/16',
    label: 'Red técnica / ENEL 10.205.0.0/16',
    colorHex: '#22c55e', // Verde
    enabled: true,
  },
  {
    id: 'rule-10-61',
    cidr: '10.61.0.0/16',
    label: 'Red corporativa / Telecontrol 10.61.0.0/16',
    colorHex: '#3b82f6', // Azul
    enabled: true,
  },
];
