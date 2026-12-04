import type { Installation, WindTurbine } from '../../domain/models/entities';
import type { PSPnetDatabase } from '../db';
import { generateId, nowIso } from '../../utils/id';

export function formatCanonicalTurbineCode(
  index1Based: number,
  totalCount = 99
): string {
  const pad = totalCount >= 100 || index1Based >= 100 ? 3 : 2;
  return `AE${String(index1Based).padStart(pad, '0')}`;
}

/**
 * Extrae el índice numérico si el código es tipo `AE01`, `AE1`, `WTG-05` o `5`,
 * o devuelve la cadena limpia en mayúsculas para comparar unicidad sin ambigüedad.
 */
export function extractTurbineOrdinal(raw: string): number | null {
  const clean = raw.trim().toUpperCase();
  const m = /^(?:AE|WTG|AERO)?[-_\s]*0*(\d+)$/.exec(clean);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

export function normalizeTurbineUniqueKey(raw: string): string {
  const ord = extractTurbineOrdinal(raw);
  if (ord !== null) return `ORD#${ord}`;
  return `RAW#${raw.trim().toUpperCase()}`;
}

/**
 * Calcula el primer número de aerogenerador libre (sin duplicar):
 * Por ejemplo, si existen AE01..AE04 y AE06..AE10 (faltando el 5), devuelve `AE05`;
 * cuando estén del 1 al 10 completos, devolverá `AE11`.
 */
export function computeFirstFreeTurbineCode(
  existingCodes: string[],
  totalCountHint = 25
): string {
  const usedOrdinals = new Set<number>();
  let detectedPrefix = 'AE';
  let maxPad = totalCountHint >= 100 ? 3 : 2;

  for (const code of existingCodes) {
    const clean = code.trim();
    const m = /^([A-Za-z]+[-_]?)(\d+)$/.exec(clean);
    if (m) {
      detectedPrefix = m[1].toUpperCase();
      maxPad = Math.max(maxPad, m[2].length);
    }
    const ord = extractTurbineOrdinal(clean);
    if (ord !== null) usedOrdinals.add(ord);
  }

  let candidate = 1;
  while (usedOrdinals.has(candidate) && candidate < 5000) {
    candidate += 1;
  }
  const pad = candidate >= 100 ? Math.max(3, maxPad) : maxPad;
  return `${detectedPrefix}${String(candidate).padStart(pad, '0')}`;
}

/**
 * Parsea tanto listas separadas por comas (`AE01, AE06, AE11`) como rangos (`AE01-AE05`).
 */
export function parseTurbineSelectionList(raw?: string): string[] {
  if (!raw) return [];
  const tokens = raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const tok of tokens) {
    const rangeMatch = /^([A-Za-z]*)0*(\d+)\s*-\s*([A-Za-z]*)0*(\d+)$/.exec(
      tok
    );
    if (rangeMatch) {
      const pref = (rangeMatch[1] || rangeMatch[3] || 'AE').toUpperCase();
      const start = Number(rangeMatch[2]);
      const end = Number(rangeMatch[4]);
      if (start <= end && end - start <= 500) {
        for (let i = start; i <= end; i += 1) {
          expanded.push(`${pref}${String(i).padStart(i >= 100 ? 3 : 2, '0')}`);
        }
        continue;
      }
    }
    expanded.push(tok);
  }
  return expanded;
}

export function buildTurbineMatchKeySet(rawList?: string): Set<string> {
  const items = parseTurbineSelectionList(rawList);
  return new Set(items.map((it) => normalizeTurbineUniqueKey(it)));
}

/**
 * Sincroniza desde la ficha del Parque Eólico (`Installation`) hacia la tabla `windTurbines`:
 * - Crea los aerogeneradores que falten hasta alcanzar `turbineCount`.
 * - Aplica la asignación de tecnólogo por aerogenerador (`turbineTechAssignments` cuando hay varios tecnólogos),
 *   el modo de Avifauna (`auto` / `manual` / `none`), su tecnólogo independiente (`avifaunaTechnologist`),
 *   Quirópteros (`hasChiroptera`) y su tecnólogo independiente (`chiropteraTechnologist`).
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
  const seenKeys = new Set(
    existing.map((t) => normalizeTurbineUniqueKey(t.turbineNumber))
  );

  const singleDefaultTech =
    (installation.turbineTechnologists?.length ?? 0) === 1
      ? installation.turbineTechnologists![0]
      : installation.turbineTechnologists?.[0] ?? '';

  if (desiredCount > existing.length) {
    const toInsert: WindTurbine[] = [];
    let seq = 1;
    while (existing.length + toInsert.length < desiredCount && seq <= 2500) {
      const code = formatCanonicalTurbineCode(seq, desiredCount);
      const uKey = normalizeTurbineUniqueKey(code);
      if (!seenKeys.has(uKey)) {
        seenKeys.add(uKey);
        toInsert.push({
          id: generateId(),
          installationId: installation.id,
          turbineNumber: code,
          technologist: singleDefaultTech,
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

  // Mapa de tecnólogo por aero si el parque tiene varios tecnólogos asignados
  const techKeyMap = new Map<string, string>();
  if (installation.turbineTechAssignments) {
    for (const [techName, rawCodes] of Object.entries(
      installation.turbineTechAssignments
    )) {
      if (
        installation.turbineTechnologists &&
        !installation.turbineTechnologists.includes(techName)
      ) {
        continue;
      }
      for (const k of buildTurbineMatchKeySet(rawCodes)) {
        techKeyMap.set(k, techName);
      }
    }
  }

  const avi = installation.avifaunaConfig;
  const chiro = installation.chiropteraConfig;

  const autoKeys = buildTurbineMatchKeySet(avi?.autoTurbinesList);
  const manualKeys = buildTurbineMatchKeySet(avi?.manualTurbinesList);
  const chiroKeys = buildTurbineMatchKeySet(chiro?.autoTurbinesList);

  const updates: WindTurbine[] = [];
  for (const tb of existing) {
    const tKey = normalizeTurbineUniqueKey(tb.turbineNumber);

    let nextAvi: 'none' | 'auto' | 'manual' = 'none';
    if (avi?.enabled) {
      if (avi.allTurbinesAuto) nextAvi = 'auto';
      else if (avi.allTurbinesManual) nextAvi = 'manual';
      else if (autoKeys.has(tKey)) nextAvi = 'auto';
      else if (manualKeys.has(tKey)) nextAvi = 'manual';
    }

    let nextChiro = false;
    if (chiro?.enabled) {
      nextChiro = Boolean(chiro.allTurbinesAuto || chiroKeys.has(tKey));
    }

    const assignedTech = techKeyMap.get(tKey);
    const nextTech =
      assignedTech ??
      ((installation.turbineTechnologists?.length ?? 0) === 1
        ? installation.turbineTechnologists![0]
        : tb.technologist || singleDefaultTech);

    const nextAviTech =
      nextAvi === 'auto'
        ? avi?.autoTechnologist || tb.avifaunaTechnologist || tb.faunaTechnologist
        : undefined;

    const nextChiroTech = nextChiro
      ? chiro?.technologist || tb.chiropteraTechnologist || tb.faunaTechnologist
      : undefined;

    if (
      tb.avifaunaMode !== nextAvi ||
      Boolean(tb.hasChiroptera) !== nextChiro ||
      tb.technologist !== nextTech ||
      tb.avifaunaTechnologist !== nextAviTech ||
      tb.chiropteraTechnologist !== nextChiroTech
    ) {
      updates.push({
        ...tb,
        technologist: nextTech,
        avifaunaMode: nextAvi,
        hasChiroptera: nextChiro,
        avifaunaTechnologist: nextAviTech,
        chiropteraTechnologist: nextChiroTech,
        updatedAt: now,
      });
    }
  }

  if (updates.length > 0) {
    await database.windTurbines.bulkPut(updates);
  }
}

/**
 * Sincroniza en sentido inverso desde `windTurbines` hacia `Installation`:
 * Actualiza `turbineCount`, `turbineTechnologists`, `turbineTechAssignments`, `avifaunaConfig` y `chiropteraConfig`.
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
  const autoTurbines = turbines.filter((t) => t.avifaunaMode === 'auto');
  const manualTurbines = turbines.filter((t) => t.avifaunaMode === 'manual');
  const chiroTurbines = turbines.filter((t) => Boolean(t.hasChiroptera));

  const techBuckets = new Map<string, string[]>();
  for (const t of turbines) {
    const cleanT = t.technologist?.trim();
    if (cleanT) {
      const list = techBuckets.get(cleanT) ?? [];
      list.push(t.turbineNumber);
      techBuckets.set(cleanT, list);
    }
  }

  const nextTechList =
    techBuckets.size > 0
      ? Array.from(techBuckets.keys())
      : inst.turbineTechnologists ?? [];

  const nextTechAssignments: Record<string, string> = {};
  if (techBuckets.size > 1) {
    for (const [tech, codes] of techBuckets.entries()) {
      nextTechAssignments[tech] = codes.join(', ');
    }
  }

  const detectedAviTech =
    autoTurbines.find((t) => t.avifaunaTechnologist)?.avifaunaTechnologist ??
    inst.avifaunaConfig?.autoTechnologist;

  const detectedChiroTech =
    chiroTurbines.find((t) => t.chiropteraTechnologist)
      ?.chiropteraTechnologist ?? inst.chiropteraConfig?.technologist;

  const nextAvifauna =
    autoTurbines.length > 0 || manualTurbines.length > 0
      ? {
          enabled: true,
          allTurbinesAuto: total > 0 && autoTurbines.length === total,
          allTurbinesManual: total > 0 && manualTurbines.length === total,
          autoTurbinesList:
            total > 0 && autoTurbines.length === total
              ? ''
              : autoTurbines.map((t) => t.turbineNumber).join(', '),
          manualTurbinesList:
            total > 0 && manualTurbines.length === total
              ? ''
              : manualTurbines.map((t) => t.turbineNumber).join(', '),
          autoTechnologist: detectedAviTech,
        }
      : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };

  const nextChiroptera =
    chiroTurbines.length > 0
      ? {
          enabled: true,
          allTurbinesAuto: total > 0 && chiroTurbines.length === total,
          autoTurbinesList:
            total > 0 && chiroTurbines.length === total
              ? ''
              : chiroTurbines.map((t) => t.turbineNumber).join(', '),
          technologist: detectedChiroTech,
        }
      : { enabled: false, autoTurbinesList: '' };

  await database.installations.put({
    ...inst,
    turbineCount: total,
    turbineTechnologists: nextTechList,
    turbineTechAssignments:
      Object.keys(nextTechAssignments).length > 0
        ? nextTechAssignments
        : undefined,
    avifaunaConfig: nextAvifauna,
    chiropteraConfig: nextChiroptera,
    updatedAt: nowIso(),
  });
}
