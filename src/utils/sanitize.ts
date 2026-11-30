/**
 * Limpia espacios no separables (NBSP \u00A0 detectados en plantillas reales como Aljarafe),
 * caracteres de ancho cero y espacios redundantes en los extremos.
 */
export function sanitizeText(input: string | null | undefined): string {
  if (input == null) {
    return '';
  }
  return input
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Limpia texto multilínea conservando saltos de línea legítimos para observaciones/notas.
 */
export function sanitizeMultilineText(input: string | null | undefined): string {
  if (input == null) {
    return '';
  }
  return input
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

export function formatDateTimeEs(isoString: string | undefined): string {
  if (!isoString) return 'Sin registro';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(d);
}
