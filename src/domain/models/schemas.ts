import { z } from 'zod';
import {
  DEVICE_ROLES,
  GROUP_TYPES,
  INSTALLATION_TYPES,
  VALIDATION_STATUSES,
} from './catalogs';
import {
  sanitizeCustomFields,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';

const optionalCleanString = z
  .string()
  .optional()
  .transform((v) => {
    const clean = sanitizeText(v);
    return clean.length > 0 ? clean : undefined;
  });

const customFieldsSchema = z
  .record(z.string(), z.string())
  .optional()
  .default({})
  .transform((v) => sanitizeCustomFields(v));

export const createInstallationInputSchema = z.object({
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 2, 'El nombre de la instalación debe tener al menos 2 caracteres.')
    .refine((v) => v.length <= 120, 'El nombre no puede superar 120 caracteres.'),
  code: optionalCleanString,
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
  customFields: customFieldsSchema,
});

export type CreateInstallationInput = z.input<typeof createInstallationInputSchema>;
export type ValidatedInstallationInput = z.output<typeof createInstallationInputSchema>;

export const createGroupInputSchema = z.object({
  installationId: z.string().min(1, 'La instalación es obligatoria.'),
  parentId: optionalCleanString,
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'El nombre del grupo o ubicación es obligatorio.')
    .refine((v) => v.length <= 120, 'El nombre del grupo no puede superar 120 caracteres.'),
  type: z.enum(GROUP_TYPES).optional().default('cabinet'),
  collapsed: z.boolean().optional().default(false),
  hidden: z.boolean().optional().default(false),
  sortOrder: z.number().int().optional().default(0),
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
});

export type CreateGroupInput = z.input<typeof createGroupInputSchema>;

/**
 * Validación de alta/edición de dispositivo.
 * No impone unicidad al nombre (`name`), permitiendo múltiples equipos homónimos.
 */
export const createDeviceInputSchema = z.object({
  installationId: z.string().min(1, 'Debes seleccionar una instalación.'),
  groupId: optionalCleanString,
  parentDeviceId: optionalCleanString,
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'El nombre del dispositivo es obligatorio.')
    .refine((v) => v.length <= 140, 'El nombre del dispositivo no puede superar 140 caracteres.'),
  role: z.enum(DEVICE_ROLES),
  vendor: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  model: optionalCleanString,
  serialNumber: optionalCleanString,
  isHidden: z.boolean().optional().default(false),
  isVirtual: z.boolean().optional().default(false),
  incomingPorts: optionalCleanString,
  outgoingPorts: optionalCleanString,
  externalAccess: z.boolean().optional(),
  customFields: customFieldsSchema,
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
});

export type CreateDeviceInput = z.input<typeof createDeviceInputSchema>;

export const updatePreferencesSchema = z.object({
  theme: z.enum(['dark', 'light']).optional(),
  hoverDelayMs: z
    .number()
    .int()
    .min(0, 'El retardo no puede ser negativo.')
    .max(3000, 'El retardo máximo es de 3000 ms.')
    .optional(),
});
