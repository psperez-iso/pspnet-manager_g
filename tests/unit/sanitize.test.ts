import { describe, expect, it } from 'vitest';
import { sanitizeMultilineText, sanitizeText } from '../../src/utils/sanitize';
import { createInstallationInputSchema } from '../../src/domain/models/schemas';

describe('Sanitización y validación inicial de dominio', () => {
  it('reemplaza espacios no separables (NBSP \u00A0) y recorta extremos', () => {
    const dirtyName = '  Inverter \u00A0Monitoring   ';
    expect(sanitizeText(dirtyName)).toBe('Inverter Monitoring');

    const onlyNbsp = '\u00A0\u00A0';
    expect(sanitizeText(onlyNbsp)).toBe('');
  });

  it('conserva saltos de línea legítimos en observaciones limpiando NBSP', () => {
    const rawNotes = 'Armario SET\r\nPuerto\u00A0ETH1 revisado  ';
    expect(sanitizeMultilineText(rawNotes)).toBe('Armario SET\nPuerto ETH1 revisado');
  });

  it('valida y normaliza el alta de una instalación mediante Zod', () => {
    const parsed = createInstallationInputSchema.parse({
      name: '  PV\u00A0Aljarafe  ',
      code: '  ALJ-01 ',
      type: 'pv',
      location: ' Sevilla ',
    });

    expect(parsed.name).toBe('PV Aljarafe');
    expect(parsed.code).toBe('ALJ-01');
    expect(parsed.location).toBe('Sevilla');
    expect(parsed.status).toBe('in_preparation');
  });
});
