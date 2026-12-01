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

/**
 * Normaliza cadenas para búsquedas rápidas en español (insensible a mayúsculas, tildes y NBSP).
 */
export function normalizeForSearch(input: string | null | undefined): string {
  const clean = sanitizeText(input).toLowerCase();
  return clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Limpia un diccionario de campos ampliables descartando claves vacías y sanitizando textos.
 */
export function sanitizeCustomFields(
  raw: Record<string, string> | undefined | null
): Record<string, string> {
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = sanitizeText(k);
    if (cleanKey.length > 0) {
      result[cleanKey] = sanitizeText(v);
    }
  }
  return result;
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
