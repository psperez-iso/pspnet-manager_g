import { z } from 'zod';
import {
  CONNECTION_MEDIA,
  CONNECTION_STATES,
  DASHBOARD_WIDGET_IDS,
  GROUP_TYPES,
  INSTALLATION_COLUMN_KEYS,
  INSTALLATION_TYPES,
  INTERFACE_KINDS,
  INVENTORY_COLUMN_KEYS,
  IP_CATEGORIES,
  VALIDATION_STATUSES,
  VLAN_MODES,
} from './catalogs';
import {
  isValidIpv4,
  parseCidr,
  parsePrefixOrMask,
} from '../ipv4/ipv4Engine';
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
  nominalPowerMw: z.number().min(0).max(50000).optional(),
  releasedPowerMw: z.number().min(0).max(50000).optional(),
  turbineCount: z.number().int().min(0).max(2000).optional(),
  turbineTechnologists: z.array(z.string()).optional(),
  turbineTechAssignments: z.record(z.string(), z.string()).optional(),
  isHeaderSubstation: z.boolean().optional(),
  evacuationSubstationId: optionalCleanString,
  evacuationSubstationName: optionalCleanString,
  pvConfig: z
    .object({
      ctCount: z.number().int().min(0).max(5000).optional(),
      invertersCount: z.number().int().min(0).max(20000).optional(),
      stringBoxesCount: z.number().int().min(0).max(100000).optional(),
      trackersCount: z.number().int().min(0).max(200000).optional(),
      solarPanelsCount: z.number().int().min(0).max(5000000).optional(),
    })
    .optional(),
  avifaunaConfig: z
    .object({
      enabled: z.boolean(),
      allTurbinesAuto: z.boolean().optional(),
      allTurbinesManual: z.boolean().optional(),
      autoTurbinesList: z.string().default(''),
      manualTurbinesList: z.string().default(''),
      autoTechnologist: optionalCleanString,
    })
    .optional(),
  chiropteraConfig: z
    .object({
      enabled: z.boolean(),
      allTurbinesAuto: z.boolean().optional(),
      autoTurbinesList: z.string().default(''),
      technologist: optionalCleanString,
    })
    .optional(),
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

export const createDeviceInputSchema = z.object({
  installationId: z.string().min(1, 'Debes seleccionar una instalación.'),
  groupId: optionalCleanString,
  parentDeviceId: optionalCleanString,
  clusterParentId: optionalCleanString,
  natFirewallDeviceId: optionalCleanString,
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'El nombre del dispositivo es obligatorio.')
    .refine((v) => v.length <= 140, 'El nombre del dispositivo no puede superar 140 caracteres.'),
  role: z.string().min(1, 'El tipo o rol del dispositivo es obligatorio.'),
  vendor: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  model: optionalCleanString,
  serialNumber: optionalCleanString,
  iconOverride: z.string().optional().transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  realisticIconOverride: z.string().optional().transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  textColorOverride: optionalCleanString,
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

export const vlanNumberOptionalSchema = z
  .union([z.number(), z.string(), z.undefined()])
  .transform((val) => {
    if (val === undefined) return undefined;
    if (typeof val === 'number') {
      return Number.isNaN(val) ? undefined : val;
    }
    const clean = sanitizeText(val);
    if (!clean) return undefined;
    const n = Number(clean);
    return Number.isInteger(n) ? n : Number.NaN;
  })
  .refine(
    (v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 4094),
    'El ID de VLAN debe ser un número entero entre 1 y 4094.'
  );

export const createInterfaceInputSchema = z.object({
  deviceId: z.string().min(1, 'El dispositivo es obligatorio.'),
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'El nombre de la interfaz es obligatorio (ej. ETH1, VLAN208, iRMC).')
    .refine((v) => v.length <= 60, 'El nombre de la interfaz no puede superar 60 caracteres.'),
  kind: z.enum(INTERFACE_KINDS).optional().default('physical'),
  portNumber: z
    .union([z.number(), z.string(), z.undefined()])
    .transform((val) => {
      if (val === undefined) return undefined;
      if (typeof val === 'number') return Number.isNaN(val) ? undefined : val;
      const clean = sanitizeText(val);
      if (!clean) return undefined;
      return Number(clean);
    })
    .refine(
      (v) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= 512),
      'El número de puerto debe ser un entero entre 0 y 512.'
    ),
  portLabel: optionalCleanString,
  vlanMode: z.enum(VLAN_MODES).optional(),
  nativeVlanId: vlanNumberOptionalSchema,
  allowedVlans: z
    .array(z.number().int().min(1).max(4094))
    .optional(),
  protocolLabel: optionalCleanString,
  validationState: z.enum(CONNECTION_STATES).optional().default('confirmed'),
  hidden: z.boolean().optional().default(false),
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
});

export type CreateInterfaceInput = z.input<typeof createInterfaceInputSchema>;

export const createNetworkInputSchema = z.object({
  installationId: z.string().min(1, 'La instalación es obligatoria.'),
  name: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'El nombre de la red es obligatorio (ej. LAN_SC_ALJ).')
    .refine((v) => v.length <= 100, 'El nombre de la red no puede superar 100 caracteres.'),
  subsystem: optionalCleanString,
  cidr: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => parseCidr(v) !== null, 'Introduce un rango CIDR IPv4 válido (ej. 172.16.208.0/24).'),
  defaultGateway: optionalCleanString.refine(
    (v) => v === undefined || isValidIpv4(v),
    'El gateway por defecto debe ser una dirección IPv4 válida.'
  ),
  rangeStart: optionalCleanString.refine(
    (v) => v === undefined || isValidIpv4(v),
    'El inicio de rango debe ser una dirección IPv4 válida.'
  ),
  rangeEnd: optionalCleanString.refine(
    (v) => v === undefined || isValidIpv4(v),
    'El fin de rango debe ser una dirección IPv4 válida.'
  ),
  vlanId: vlanNumberOptionalSchema,
  vlanTag: optionalCleanString,
  zoneOrVrf: optionalCleanString,
  colorOverride: optionalCleanString.refine(
    (v) => v === undefined || /^#[0-9a-fA-F]{6}$/.test(v),
    'El color debe estar en formato hexadecimal #RRGGBB.'
  ),
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
});

export type CreateNetworkInput = z.input<typeof createNetworkInputSchema>;

export const createIpAddressInputSchema = z.object({
  deviceId: z.string().min(1, 'El dispositivo es obligatorio.'),
  interfaceId: optionalCleanString,
  linkedLocalIpId: optionalCleanString,
  category: z.enum(IP_CATEGORIES).optional().default('nat_corporate'),
  vrfScope: optionalCleanString,
  address: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => isValidIpv4(v), 'Introduce una dirección IPv4 válida (ej. 10.61.231.168 o 172.16.208.11).'),
  prefixOrMask: z
    .union([z.number(), z.string()])
    .transform((val) => parsePrefixOrMask(val))
    .refine(
      (v): v is number => v !== null,
      'Introduce un prefijo (/0 a /32) o una máscara decimal válida (ej. /24 o 255.255.255.0).'
    ),
  gateway: optionalCleanString.refine(
    (v) => v === undefined || isValidIpv4(v),
    'El gateway debe ser una dirección IPv4 válida.'
  ),
  networkId: optionalCleanString,
  vlanId: vlanNumberOptionalSchema,
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
});

export type CreateIpAddressInput = z.input<typeof createIpAddressInputSchema>;

export const subnetColorRuleSchema = z.object({
  id: z.string().min(1),
  cidr: z
    .string()
    .transform((v) => {
      const spec = parseCidr(v);
      return spec ? spec.canonicalCidr : sanitizeText(v);
    })
    .refine((v) => parseCidr(v) !== null, 'El rango CIDR de la regla de color no es válido.'),
  label: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'La etiqueta de la regla de color es obligatoria.'),
  colorHex: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => /^#[0-9a-fA-F]{6}$/.test(v), 'El color debe tener formato #RRGGBB.'),
  enabled: z.boolean(),
});

export const updatePreferencesSchema = z.object({
  theme: z.enum(['dark', 'light']).optional(),
  hoverDelayMs: z
    .number()
    .int()
    .min(0, 'El retardo no puede ser negativo.')
    .max(3000, 'El retardo máximo es de 3000 ms.')
    .optional(),
  autoSyncCheckEnabled: z.boolean().optional(),
  autoSyncIntervalMinutes: z
    .number()
    .int()
    .min(1, 'El intervalo mínimo es 1 minuto.')
    .max(240, 'El intervalo máximo es 240 minutos.')
    .optional(),
  multiDeviceInactiveDaysThreshold: z
    .number()
    .int()
    .min(1, 'El mínimo es 1 día.')
    .max(365, 'El máximo es 365 días.')
    .optional(),
  showTechnicalIds: z.boolean().optional(),
  showInventoryIcons: z.boolean().optional(),
  inventoryColumns: z.array(z.enum(INVENTORY_COLUMN_KEYS)).min(1).optional(),
  roleDefaultIcons: z.record(z.string(), z.string()).optional(),
  realisticRoleIcons: z.record(z.string(), z.string()).optional(),
  realisticCatalogCustomLabels: z.record(z.string(), z.string()).optional(),
  realisticCatalogCustomImages: z.record(z.string(), z.string()).optional(),
  customRealisticIcons: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        imageDataUrl: z.string(),
      })
    )
    .optional(),
  turbineVisibleFilters: z.array(z.string()).optional(),
  overviewIpColumnsOrder: z.array(z.string()).optional(),
  roleCustomLabels: z.record(z.string(), z.string()).optional(),
  roleTextColors: z.record(z.string(), z.string()).optional(),
  customDeviceTypes: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        iconSpec: z.string().min(1),
        textColor: z.string().optional(),
      })
    )
    .optional(),
  clusterBoxColorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  freeLinkDefaultColorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  interPlantLinkDefaultColorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  interPlantLinkDefaultDashStyle: z
    .enum(['solid', 'dashed', 'dotted'])
    .optional(),
  interPlantLinkDefaultLabel: z.string().max(60).optional(),
  installationTypeColors: z.record(z.string(), z.string()).optional(),
  customWindTechnologists: z.array(z.string()).optional(),
  removedDefaultWindTechnologists: z.array(z.string()).optional(),
  customFaunaTechnologists: z.array(z.string()).optional(),
  removedDefaultFaunaTechnologists: z.array(z.string()).optional(),
  customChiropteraTechnologists: z.array(z.string()).optional(),
  removedDefaultChiropteraTechnologists: z.array(z.string()).optional(),
  techLogoDisplayStyle: z
    .enum(['3d_logo', '3d_plaque', 'official_flat', 'custom'])
    .optional(),
  techLogoPerKeyStyle: z
    .record(
      z.string(),
      z.enum(['3d_logo', '3d_plaque', 'official_flat', 'custom_image'])
    )
    .optional(),
  removedDefaultTechLogoKeys: z.array(z.string()).optional(),
  deletedCustomTechLogoIcons: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        imageDataUrl: z.string(),
      })
    )
    .optional(),
  removedDefaultDeviceRoles: z.array(z.string()).optional(),
  deletedCustomDeviceTypes: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        iconSpec: z.string().min(1),
        textColor: z.string().optional(),
      })
    )
    .optional(),
  removedDefaultRealisticIconKeys: z.array(z.string()).optional(),
  deletedCustomRealisticIcons: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        imageDataUrl: z.string(),
      })
    )
    .optional(),
  techLogoCustomLabels: z.record(z.string(), z.string()).optional(),
  techLogoCustomImages: z.record(z.string(), z.string()).optional(),
  customTechLogoIcons: z
    .array(
      z.object({
        key: z.string(),
        label: z.string(),
        imageDataUrl: z.string(),
      })
    )
    .optional(),
  cabinetDefaultColorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  cabinetDefaultBorderStyle: z.enum(['dashed', 'solid', 'dotted']).optional(),
  installationColumns: z.array(z.enum(INSTALLATION_COLUMN_KEYS)).min(1).optional(),
  dashboardWidgets: z.array(z.enum(DASHBOARD_WIDGET_IDS)).optional(),
  pdfDefaultTheme: z.enum(['dark', 'light']).optional(),
});

export const createWindTurbineInputSchema = z.object({
  installationId: z.string().min(1, 'Selecciona el parque eólico.'),
  turbineNumber: z
    .string()
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length >= 1, 'El número o código de máquina es obligatorio.'),
  technologist: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  model: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  plcType: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  swVersion: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  alarmsVersion: z
    .string()
    .optional()
    .transform((v) => sanitizeText(v)),
  avifaunaMode: z.enum(['none', 'auto', 'manual']).optional().default('none'),
  hasChiroptera: z.boolean().optional().default(false),
  avifaunaTechnologist: optionalCleanString,
  chiropteraTechnologist: optionalCleanString,
  faunaTechnologist: optionalCleanString,
  notes: z
    .string()
    .optional()
    .transform((v) => sanitizeMultilineText(v)),
});

export type CreateWindTurbineInput = z.input<typeof createWindTurbineInputSchema>;

export const createConnectionInputSchema = z
  .object({
    installationId: z.string().min(1, 'La instalación es obligatoria.'),
    sourceDeviceId: z.string().min(1, 'El dispositivo origen es obligatorio.'),
    sourceInterfaceId: optionalCleanString,
    sourcePortLabel: optionalCleanString,
    sourceIpId: optionalCleanString,
    targetInstallationId: optionalCleanString,
    targetDeviceId: z.string().min(1, 'El dispositivo destino es obligatorio.'),
    targetInterfaceId: optionalCleanString,
    targetPortLabel: optionalCleanString,
    targetIpId: optionalCleanString,
    associatedVlanId: vlanNumberOptionalSchema,
    mediumType: z.enum(CONNECTION_MEDIA).optional().default('ethernet'),
    protocolLabel: optionalCleanString,
    validationState: z.enum(CONNECTION_STATES).optional().default('confirmed'),
    isNatLink: z.boolean().optional(),
    isInterPlantLink: z.boolean().optional(),
    label: optionalCleanString,
    notes: z
      .string()
      .optional()
      .transform((v) => sanitizeMultilineText(v)),
  })
  .refine(
    (data) =>
      data.sourceDeviceId !== data.targetDeviceId ||
      (data.sourceInterfaceId !== undefined &&
        data.targetInterfaceId !== undefined &&
        data.sourceInterfaceId !== data.targetInterfaceId),
    {
      message:
        'No se puede enlazar un dispositivo consigo mismo salvo entre dos interfaces distintas.',
      path: ['targetDeviceId'],
    }
  );

export type CreateConnectionInput = z.input<typeof createConnectionInputSchema>;
