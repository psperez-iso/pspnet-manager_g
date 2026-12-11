import type { Installation, WindTurbine } from '../../domain/models/entities';
import { db, type PSPnetDatabase } from '../db';
import { generateId, nowIso } from '../../utils/id';
import { appActionUndoService } from '../appActionUndoService';

export interface WindFarmSyncDiscrepancy {
  installationId: string;
  installationName: string;
  reasons: string[];
  installationSummary: string;
  turbinesTableSummary: string;
}

export function formatCanonicalTurbineCode(
  index1Based: number,
  totalCount = 99
): string {
  const pad = totalCount >= 100 || index1Based >= 100 ? 3 : 2;
  return `AE${String(index1Based).padStart(pad, '0')}`;
}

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
 * - Si `turbineCount` sube, crea automáticamente los aerogeneradores faltantes.
 * - Si `turbineCount` baja (p. ej. de 16 a 12 o a 0), elimina los aerogeneradores sobrantes del final.
 * - Si quedan 0 aeros, limpia tecnólogos y fauna en la ficha del parque.
 * - Aplica tecnólogos, reparto por tecnólogo, Avifauna (Auto/Manual + tecnólogo) y Quirópteros (+ tecnólogo).
 */
export async function syncInstallationToWindTurbines(
  database: PSPnetDatabase,
  installation: Installation
): Promise<void> {
  if (installation.type !== 'wind') return;

  let existing = await database.windTurbines
    .where('installationId')
    .equals(installation.id)
    .toArray();

  existing.sort((a, b) =>
    a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
  );

  const desiredCount = installation.turbineCount ?? existing.length;
  const now = nowIso();

  // 1) Si en la ficha de instalación se redujo el número de aerogeneradores, eliminar los sobrantes finales
  if (
    installation.turbineCount !== undefined &&
    desiredCount < existing.length
  ) {
    const kept = existing.slice(0, Math.max(0, desiredCount));
    const removed = existing.slice(Math.max(0, desiredCount));
    if (removed.length > 0) {
      await database.windTurbines.bulkDelete(removed.map((r) => r.id));
    }
    existing = kept;
  }

  // Si el parque quedó con 0 aeros, asegurarse de quitar cualquier tecnólogo marcado en la ficha
  if (
    desiredCount === 0 &&
    ((installation.turbineTechnologists?.length ?? 0) > 0 ||
      installation.turbineTechAssignments !== undefined)
  ) {
    await database.installations.put({
      ...installation,
      turbineCount: 0,
      turbineTechnologists: [],
      turbineTechAssignments: undefined,
      avifaunaConfig: {
        enabled: false,
        autoTurbinesList: '',
        manualTurbinesList: '',
      },
      chiropteraConfig: {
        enabled: false,
        autoTurbinesList: '',
      },
      updatedAt: now,
    });
    return;
  }

  const seenKeys = new Set(
    existing.map((t) => normalizeTurbineUniqueKey(t.turbineNumber))
  );

  const allowedTechs = installation.turbineTechnologists ?? [];
  const singleDefaultTech = allowedTechs[0] ?? '';

  // 2) Si `desiredCount` es mayor, generar los aerogeneradores faltantes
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

  // 3) Sincronizar tecnólogo por aero, Avifauna y Quirópteros
  const techKeyMap = new Map<string, string>();
  if (installation.turbineTechAssignments) {
    for (const [techName, rawCodes] of Object.entries(
      installation.turbineTechAssignments
    )) {
      if (allowedTechs.length > 0 && !allowedTechs.includes(techName)) {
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
    let nextTech = '';
    if (allowedTechs.length === 0) {
      nextTech = '';
    } else if (assignedTech) {
      nextTech = assignedTech;
    } else if (allowedTechs.length === 1) {
      nextTech = allowedTechs[0];
    } else if (tb.technologist && allowedTechs.includes(tb.technologist)) {
      nextTech = tb.technologist;
    } else {
      nextTech = allowedTechs[0];
    }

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
 * - Si se han borrado todos los aerogeneradores (`total === 0`), limpia automáticamente `turbineTechnologists: []`
 *   y `turbineTechAssignments: undefined` porque el parque ya no tiene aeros.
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

  // Si total === 0 (se borraron todos los aeros), quitar obligatoriamente cualquier tecnólogo marcado en la instalación
  const nextTechList =
    total === 0
      ? []
      : techBuckets.size > 0
        ? Array.from(techBuckets.keys())
        : inst.turbineTechnologists ?? [];

  const nextTechAssignments: Record<string, string> = {};
  if (total > 0 && techBuckets.size > 1) {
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
    total > 0 && (autoTurbines.length > 0 || manualTurbines.length > 0)
      ? {
          enabled: true,
          allTurbinesAuto: autoTurbines.length === total,
          allTurbinesManual: manualTurbines.length === total,
          autoTurbinesList:
            autoTurbines.length === total
              ? ''
              : autoTurbines.map((t) => t.turbineNumber).join(', '),
          manualTurbinesList:
            manualTurbines.length === total
              ? ''
              : manualTurbines.map((t) => t.turbineNumber).join(', '),
          autoTechnologist: detectedAviTech,
        }
      : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };

  const nextChiroptera =
    total > 0 && chiroTurbines.length > 0
      ? {
          enabled: true,
          allTurbinesAuto: chiroTurbines.length === total,
          autoTurbinesList:
            chiroTurbines.length === total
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

/**
 * Concilia automáticamente al abrir la app los datos existentes que no tengan conflicto ambiguo,
 * y devuelve la lista de discrepancias reales (si las hubiera) para que el usuario elija en ventana emergente qué lado prevalece.
 */
/**
 * Verifica al abrir la app si existen discrepancias entre Instalaciones y Aerogeneradores
 * SIN realizar escrituras silenciosas en IndexedDB (evitando cualquier conflicto o falso aviso en la verificación de Sincronización JSON inicial).
 */
export async function auditAndReconcileWindFarmsOnStartup(
  database: PSPnetDatabase = db
): Promise<WindFarmSyncDiscrepancy[]> {
  if (database.isReadOnly()) return [];
  return detectWindFarmSyncDiscrepancies(database);
}

/**
 * Comprueba si existe alguna discrepancia entre las fichas de Instalaciones Eólicas y la tabla `windTurbines`.
 */
export async function detectWindFarmSyncDiscrepancies(
  database: PSPnetDatabase = db
): Promise<WindFarmSyncDiscrepancy[]> {
  const [allInsts, allTurbines] = await Promise.all([
    database.installations.toArray(),
    database.windTurbines.toArray(),
  ]);

  const windParks = allInsts.filter((i) => i.type === 'wind');
  const tbsByPark = new Map<string, WindTurbine[]>();
  for (const tb of allTurbines) {
    const list = tbsByPark.get(tb.installationId) ?? [];
    list.push(tb);
    tbsByPark.set(tb.installationId, list);
  }

  const discrepancies: WindFarmSyncDiscrepancy[] = [];

  for (const park of windParks) {
    const tbs = (tbsByPark.get(park.id) ?? []).sort((a, b) =>
      a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
    );
    const reasons: string[] = [];

    const instCount = park.turbineCount ?? 0;
    if (instCount !== tbs.length) {
      reasons.push(
        `Nº de aerogeneradores difiere: Ficha indica ${instCount} aero(s) y tabla Aerogeneradores contiene ${tbs.length}.`
      );
    }

    if (tbs.length === 0 && (park.turbineTechnologists?.length ?? 0) > 0) {
      reasons.push(
        `El parque tiene 0 aerogeneradores pero conserva tecnólogos marcados (${park.turbineTechnologists!.join(', ')}).`
      );
    }

    if (tbs.length > 0) {
      const tbTechs = Array.from(
        new Set(tbs.map((t) => t.technologist.trim()).filter(Boolean))
      ).sort();
      const instTechs = Array.from(
        new Set((park.turbineTechnologists ?? []).map((t) => t.trim()).filter(Boolean))
      ).sort();

      if (
        tbTechs.length > 0 &&
        tbTechs.join('|') !== instTechs.join('|')
      ) {
        reasons.push(
          `Tecnólogos desincronizados: Ficha [${instTechs.join(', ') || 'Ninguno'}] vs Aerogeneradores [${tbTechs.join(', ')}].`
        );
      }

      const tbAutoCount = tbs.filter((t) => t.avifaunaMode === 'auto').length;
      const tbManCount = tbs.filter((t) => t.avifaunaMode === 'manual').length;
      const tbChiroCount = tbs.filter((t) => Boolean(t.hasChiroptera)).length;

      const instAviEnabled = Boolean(park.avifaunaConfig?.enabled);
      if ((tbAutoCount + tbManCount > 0) !== instAviEnabled) {
        reasons.push(
          `Estado de Avifauna difiere: Ficha (${instAviEnabled ? 'Activa' : 'Inactiva'}) vs Aerogeneradores (${tbAutoCount} auto, ${tbManCount} manual).`
        );
      }

      const instChiroEnabled = Boolean(park.chiropteraConfig?.enabled);
      if ((tbChiroCount > 0) !== instChiroEnabled) {
        reasons.push(
          `Estado de Quirópteros difiere: Ficha (${instChiroEnabled ? 'Activo' : 'Inactivo'}) vs Aerogeneradores (${tbChiroCount} aeros).`
        );
      }
    }

    if (reasons.length > 0) {
      const tbTechSummary = Array.from(
        new Set(tbs.map((t) => t.technologist.trim()).filter(Boolean))
      ).join(', ');
      discrepancies.push({
        installationId: park.id,
        installationName: park.name,
        reasons,
        installationSummary: `${instCount} aeros · Tecnólogos: ${(park.turbineTechnologists ?? []).join(', ') || '—'} · Avifauna: ${park.avifaunaConfig?.enabled ? 'Sí' : 'No'} · Quirópteros: ${park.chiropteraConfig?.enabled ? 'Sí' : 'No'}`,
        turbinesTableSummary: `${tbs.length} aeros reales · Tecnólogos: ${tbTechSummary || '—'} · Avifauna: ${tbs.filter((t) => t.avifaunaMode && t.avifaunaMode !== 'none').length} aeros · Quirópteros: ${tbs.filter((t) => t.hasChiroptera).length} aeros`,
      });
    }
  }

  return discrepancies;
}

/**
 * Resuelve una discrepancia aplicando como fuente de verdad la Ficha de Instalación o la Tabla de Aerogeneradores.
 */
export async function resolveWindFarmDiscrepancy(
  installationId: string,
  sourceOfTruth: 'installation' | 'turbines',
  database: PSPnetDatabase = db
): Promise<void> {
  database.assertWritable();
  await database.transaction(
    'rw',
    [database.installations, database.windTurbines],
    async () => {
      if (sourceOfTruth === 'installation') {
        const inst = await database.installations.get(installationId);
        if (inst) {
          await syncInstallationToWindTurbines(database, inst);
        }
      } else {
        await syncWindTurbinesToInstallation(database, installationId);
      }
    }
  );
}

export async function renameTechnologistGloballyInDb(params: {
  category: 'wind' | 'avifauna' | 'chiroptera';
  oldName: string;
  newName: string;
  database?: PSPnetDatabase;
}): Promise<{ updatedInstallations: number; updatedTurbines: number }> {
  const { category, oldName, newName, database = db } = params;
  const cleanOld = oldName.trim();
  const cleanNew = newName.trim();
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) {
    return { updatedInstallations: 0, updatedTurbines: 0 };
  }

  database.assertWritable();
  if (database === db) {
    await appActionUndoService.captureBeforeAction(
      `Renombrado global de tecnólogo «${cleanOld}» a «${cleanNew}»`
    );
  }

  let updatedInstallations = 0;
  let updatedTurbines = 0;
  const oldLower = cleanOld.toLowerCase();
  const now = nowIso();

  await database.transaction(
    'rw',
    [database.installations, database.windTurbines, database.changeLogs],
    async () => {
      const [allInsts, allTurbines] = await Promise.all([
        database.installations.toArray(),
        database.windTurbines.toArray(),
      ]);

      const tbUpdates: WindTurbine[] = [];
      for (const tb of allTurbines) {
        let changed = false;
        const copy: WindTurbine = { ...tb };

        if (
          category === 'wind' &&
          copy.technologist &&
          copy.technologist.trim().toLowerCase() === oldLower
        ) {
          copy.technologist = cleanNew;
          changed = true;
        }
        if (
          category === 'avifauna' &&
          copy.avifaunaTechnologist &&
          copy.avifaunaTechnologist.trim().toLowerCase() === oldLower
        ) {
          copy.avifaunaTechnologist = cleanNew;
          changed = true;
        }
        if (
          category === 'chiroptera' &&
          copy.chiropteraTechnologist &&
          copy.chiropteraTechnologist.trim().toLowerCase() === oldLower
        ) {
          copy.chiropteraTechnologist = cleanNew;
          changed = true;
        }
        if (
          (category === 'avifauna' || category === 'chiroptera') &&
          copy.faunaTechnologist &&
          copy.faunaTechnologist.trim().toLowerCase() === oldLower
        ) {
          copy.faunaTechnologist = cleanNew;
          changed = true;
        }

        if (changed) {
          copy.updatedAt = now;
          tbUpdates.push(copy);
        }
      }

      if (tbUpdates.length > 0) {
        await database.windTurbines.bulkPut(tbUpdates);
        updatedTurbines = tbUpdates.length;
      }

      const instUpdates: Installation[] = [];
      for (const inst of allInsts) {
        let changed = false;
        const copy: Installation = { ...inst };

        if (category === 'wind') {
          if (
            copy.turbineTechnologists?.some(
              (t) => t.trim().toLowerCase() === oldLower
            )
          ) {
            const replaced = copy.turbineTechnologists.map((t) =>
              t.trim().toLowerCase() === oldLower ? cleanNew : t
            );
            copy.turbineTechnologists = Array.from(new Set(replaced));
            changed = true;
          }

          if (copy.turbineTechAssignments) {
            const nextAssign: Record<string, string> = {};
            let assignTouched = false;
            for (const [k, listVal] of Object.entries(
              copy.turbineTechAssignments
            )) {
              if (k.trim().toLowerCase() === oldLower) {
                assignTouched = true;
                nextAssign[cleanNew] = nextAssign[cleanNew]
                  ? `${nextAssign[cleanNew]}, ${listVal}`
                  : listVal;
              } else {
                nextAssign[k] = nextAssign[k]
                  ? `${nextAssign[k]}, ${listVal}`
                  : listVal;
              }
            }
            if (assignTouched) {
              copy.turbineTechAssignments = nextAssign;
              changed = true;
            }
          }
        }

        if (
          category === 'avifauna' &&
          copy.avifaunaConfig?.autoTechnologist &&
          copy.avifaunaConfig.autoTechnologist.trim().toLowerCase() === oldLower
        ) {
          copy.avifaunaConfig = {
            ...copy.avifaunaConfig,
            autoTechnologist: cleanNew,
          };
          changed = true;
        }

        if (
          category === 'chiroptera' &&
          copy.chiropteraConfig?.technologist &&
          copy.chiropteraConfig.technologist.trim().toLowerCase() === oldLower
        ) {
          copy.chiropteraConfig = {
            ...copy.chiropteraConfig,
            technologist: cleanNew,
          };
          changed = true;
        }

        if (changed) {
          copy.updatedAt = now;
          instUpdates.push(copy);
        }
      }

      if (instUpdates.length > 0) {
        await database.installations.bulkPut(instUpdates);
        updatedInstallations = instUpdates.length;
      }

      await database.changeLogs.add({
        id: generateId(),
        timestamp: now,
        operation: 'update',
        entityType: 'system',
        entityId: 'technologist-rename',
        summary: `Tecnólogo renombrado de «${cleanOld}» a «${cleanNew}» (${updatedInstallations} parque(s) y ${updatedTurbines} aerogenerador(es) actualizados).`,
      });
    }
  );

  return { updatedInstallations, updatedTurbines };
}

