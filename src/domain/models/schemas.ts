import { z } from 'zod';
import { INSTALLATION_TYPES, VALIDATION_STATUSES } from './catalogs';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';

export const createInstallationInputSchema = z.object({
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 2, 'El nombre de la instalación debe tener al menos 2 caracteres.')
    .refine((v) => v.length <= 120, 'El nombre no puede superar 120 caracteres.'),
  code: z
    .string()
    .optional()
    .transform((v) => {
      const clean = sanitizeText(v);
      return clean.length > 0 ? clean : undefined;
    }),
  type: z.enum(INSTALLATION_TYPES),
  location: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  status: z.enum(VALIDATION_STATUSES).optional().default('in_preparation'),
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
  customFields: z.record(z.string(), z.string()).optional().default({}),
});

export type CreateInstallationInput = z.input<typeof createInstallationInputSchema>;
export type ValidatedInstallationInput = z.output<typeof createInstallationInputSchema>;

export const updatePreferencesSchema = z.object({
  theme: z.enum(['dark', 'light']).optional(),
  hoverDelayMs: z
    .number()
    .int()
    .min(0, 'El retardo no puede ser negativo.')
    .max(3000, 'El retardo máximo es de 3000 ms.')
    .optional(),
});
