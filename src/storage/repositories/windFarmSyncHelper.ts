import type { Installation, WindTurbine } from '../../domain/models/entities';
import type { PSPnetDatabase } from '../db';
import { generateId, nowIso } from '../../utils/id';

export function formatCanonicalTurbineCode(index1Based: number, totalCount = 99): string {
  const pad = totalCount >= 100 ? 3 : 2;
  return `AE${String(index1Based).padStart(pad, '0')}`;
}

export function parseTurbineSelectionList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Sincroniza desde la ficha del Parque Eólico (`Installation`) hacia la tabla `windTurbines`:
 * - Si `turbineCount` es p.ej. 25 y existen menos máquinas en `windTurbines`, crea automáticamente las faltantes (`AE01`..`AE25`).
 * - Actualiza `avifaunaMode` y `hasChiroptera` en cada aerogenerador del parque según `avifaunaConfig` y `chiropteraConfig`.
 */
export async function syncInstallationToWindTurbines(
  database: PSPnetDatabase,
  installation: Installation
): Promise<void> {
  if (installation.type !== 'wind') return;

  const existing = await database.windTurbines
    .where('installationId')
    .equals(installation.id)
    .toArray();

  existing.sort((a, b) =>
    a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
  );

  const desiredCount = installation.turbineCount ?? existing.length;
  const now = nowIso();
  const existingCodesUpper = new Set(
    existing.map((t) => t.turbineNumber.trim().toUpperCase())
  );

  const defaultTech = installation.turbineTechnologists?.[0] ?? '';

  // Generar automáticamente los aerogeneradores que falten hasta alcanzar `turbineCount`
  if (desiredCount > existing.length) {
    const toInsert: WindTurbine[] = [];
    let seq = 1;
    while (existing.length + toInsert.length < desiredCount && seq <= 2500) {
      const code = formatCanonicalTurbineCode(seq, desiredCount);
      if (!existingCodesUpper.has(code.toUpperCase())) {
        existingCodesUpper.add(code.toUpperCase());
        toInsert.push({
          id: generateId(),
          installationId: installation.id,
          turbineNumber: code,
          technologist: defaultTech,
          model: '',
          plcType: '',
          swVersion: '',
          alarmsVersion: '',
          avifaunaMode: 'none',
          hasChiroptera: false,
          notes: '',
          createdAt: now,
          updatedAt: now,
        });
      }
      seq += 1;
    }
    if (toInsert.length > 0) {
      await database.windTurbines.bulkAdd(toInsert);
      existing.push(...toInsert);
    }
  }

  // Aplicar configuración de Avifauna y Quirópteros sobre los registros de `windTurbines`
  const avi = installation.avifaunaConfig;
  const chiro = installation.chiropteraConfig;

  const autoSet = new Set(
    parseTurbineSelectionList(avi?.autoTurbinesList).map((c) => c.toUpperCase())
  );
  const manualSet = new Set(
    parseTurbineSelectionList(avi?.manualTurbinesList).map((c) =>
      c.toUpperCase()
    )
  );
  const chiroSet = new Set(
    parseTurbineSelectionList(chiro?.autoTurbinesList).map((c) =>
      c.toUpperCase()
    )
  );

  const updates: WindTurbine[] = [];
  for (const tb of existing) {
    const codeUp = tb.turbineNumber.trim().toUpperCase();

    let nextAvi: 'none' | 'auto' | 'manual' = 'none';
    if (avi?.enabled) {
      if (avi.allTurbinesAuto) nextAvi = 'auto';
      else if (avi.allTurbinesManual) nextAvi = 'manual';
      else if (autoSet.has(codeUp)) nextAvi = 'auto';
      else if (manualSet.has(codeUp)) nextAvi = 'manual';
    }

    let nextChiro = false;
    if (chiro?.enabled) {
      nextChiro = Boolean(chiro.allTurbinesAuto || chiroSet.has(codeUp));
    }

    const nextTech = tb.technologist || defaultTech;

    if (
      tb.avifaunaMode !== nextAvi ||
      Boolean(tb.hasChiroptera) !== nextChiro ||
      tb.technologist !== nextTech
    ) {
      updates.push({
        ...tb,
        technologist: nextTech,
        avifaunaMode: nextAvi,
        hasChiroptera: nextChiro,
        updatedAt: now,
      });
    }
  }

  if (updates.length > 0) {
    await database.windTurbines.bulkPut(updates);
  }
}

/**
 * Sincroniza en sentido inverso desde la tabla `windTurbines` hacia la ficha del Parque (`Installation`):
 * Actualiza `turbineCount`, tecnólogos presentes, `avifaunaConfig` y `chiropteraConfig`.
 */
export async function syncWindTurbinesToInstallation(
  database: PSPnetDatabase,
  installationId: string
): Promise<void> {
  const inst = await database.installations.get(installationId);
  if (!inst) return;

  const turbines = await database.windTurbines
    .where('installationId')
    .equals(installationId)
    .toArray();

  turbines.sort((a, b) =>
    a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
  );

  const total = turbines.length;
  const autoCodes = turbines
    .filter((t) => t.avifaunaMode === 'auto')
    .map((t) => t.turbineNumber);
  const manualCodes = turbines
    .filter((t) => t.avifaunaMode === 'manual')
    .map((t) => t.turbineNumber);
  const chiroCodes = turbines
    .filter((t) => Boolean(t.hasChiroptera))
    .map((t) => t.turbineNumber);

  const techSet = new Set<string>(inst.turbineTechnologists ?? []);
  for (const t of turbines) {
    if (t.technologist && t.technologist.trim()) {
      techSet.add(t.technologist.trim());
    }
  }

  const nextAvifauna =
    autoCodes.length > 0 || manualCodes.length > 0
      ? {
          enabled: true,
          allTurbinesAuto: total > 0 && autoCodes.length === total,
          allTurbinesManual: total > 0 && manualCodes.length === total,
          autoTurbinesList:
            total > 0 && autoCodes.length === total ? '' : autoCodes.join(', '),
          manualTurbinesList:
            total > 0 && manualCodes.length === total
              ? ''
              : manualCodes.join(', '),
        }
      : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };

  const nextChiroptera =
    chiroCodes.length > 0
      ? {
          enabled: true,
          allTurbinesAuto: total > 0 && chiroCodes.length === total,
          autoTurbinesList:
            total > 0 && chiroCodes.length === total
              ? ''
              : chiroCodes.join(', '),
        }
      : { enabled: false, autoTurbinesList: '' };

  await database.installations.put({
    ...inst,
    turbineCount: total,
    turbineTechnologists: Array.from(techSet),
    avifaunaConfig: nextAvifauna,
    chiropteraConfig: nextChiroptera,
    updatedAt: nowIso(),
  });
}
