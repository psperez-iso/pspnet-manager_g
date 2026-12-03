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

export function normalizeForSearch(input: string | null | undefined): string {
  const clean = sanitizeText(input).toLowerCase();
  return clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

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

/**
 * Formatea fecha y hora usando explícitamente el huso horario de España peninsular (`Europe/Madrid`),
 * respetando de forma automática los cambios de horario de invierno (CET, UTC+1) y verano (CEST, UTC+2).
 */
export function formatDateTimeEs(isoString: string | undefined): string {
  if (!isoString) return 'Sin registro';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(d);
}

/**
 * Genera el sello `YYYY-MM-DD_HH-mm` o `YYYY-MM-DD` en hora local oficial de España (`Europe/Madrid`)
 * para nombrar archivos JSON, Excel y PDF sin el desfase de 1 o 2 horas de UTC.
 */
export function getSpainFileTimestamp(includeTime = true, date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const datePart = `${get('year')}-${get('month')}-${get('day')}`;
  if (!includeTime) return datePart;
  return `${datePart}_${get('hour')}-${get('minute')}`;
}
