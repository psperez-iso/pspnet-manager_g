import type { WindTurbine } from '../../domain/models/entities';
import {
  createWindTurbineInputSchema,
  type CreateWindTurbineInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import {
  normalizeForSearch,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';
import { appActionUndoService } from '../appActionUndoService';
import { deletionUndoManager } from './deletionUndoService';
import {
  computeFirstFreeTurbineCode,
  normalizeTurbineUniqueKey,
  syncWindTurbinesToInstallation,
} from './windFarmSyncHelper';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface WindTurbineListItem {
  turbine: WindTurbine;
  installationName: string;
}

export interface WindTurbineSearchFilters {
  installationId?: string;
  technologist?: string;
  plcType?: string;
  query?: string;
}

export type UpdateWindTurbinePatch = Partial<
  Pick<
    WindTurbine,
    | 'installationId'
    | 'turbineNumber'
    | 'technologist'
    | 'model'
    | 'plcType'
    | 'swVersion'
    | 'alarmsVersion'
    | 'avifaunaMode'
    | 'hasChiroptera'
    | 'avifaunaTechnologist'
    | 'chiropteraTechnologist'
    | 'faunaTechnologist'
    | 'notes'
  >
>;

export class WindTurbineRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async search(filters?: WindTurbineSearchFilters): Promise<WindTurbineListItem[]> {
    const [turbines, installations] = await Promise.all([
      this.database.windTurbines.toArray(),
      this.database.installations.toArray(),
    ]);

    const instMap = new Map(installations.map((i) => [i.id, i.name]));
    const q = normalizeForSearch(filters?.query);
    const instFilter = filters?.installationId ?? 'all';
    const techFilter = filters?.technologist ?? 'all';
    const plcFilter = filters?.plcType ?? 'all';

    const filtered = turbines.filter((t) => {
      if (instFilter !== 'all' && t.installationId !== instFilter) return false;
      if (
        techFilter !== 'all' &&
        normalizeForSearch(t.technologist) !== normalizeForSearch(techFilter)
      ) {
        return false;
      }
      if (
        plcFilter !== 'all' &&
        normalizeForSearch(t.plcType) !== normalizeForSearch(plcFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const instName = instMap.get(t.installationId) ?? '';
      return normalizeForSearch(
        `${instName} ${t.turbineNumber} ${t.technologist} ${t.model} ${t.plcType} ${t.swVersion} ${t.alarmsVersion} ${t.avifaunaTechnologist ?? ''} ${t.chiropteraTechnologist ?? ''} ${t.faunaTechnologist ?? ''} ${t.notes}`
      ).includes(q);
    });

    return filtered.map((turbine) => ({
      turbine,
      installationName: instMap.get(turbine.installationId) ?? 'Parque desconocido',
    }));
  }

  async listByInstallation(installationId: string): Promise<WindTurbine[]> {
    const items = await this.database.windTurbines
      .where('installationId')
      .equals(installationId)
      .toArray();
    return items.sort((a, b) =>
      a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
    );
  }

  async listDistinctValues(field: 'technologist' | 'plcType'): Promise<string[]> {
    const all = await this.database.windTurbines.toArray();
    const set = new Set<string>();
    for (const item of all) {
      const val = sanitizeText(item[field]);
      if (val) set.add(val);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }

  async create(rawInput: CreateWindTurbineInput): Promise<WindTurbine> {
    this.database.assertWritable();
    const validated = createWindTurbineInputSchema.parse(rawInput);
    await appActionUndoService.captureBeforeAction(`Alta de aerogenerador «${validated.turbineNumber}»`);

    let created!: WindTurbine;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const inst = await this.database.installations.get(validated.installationId);
        if (!inst) {
          throw new Error('El parque seleccionado no existe.');
        }

        const existingSiblings = await this.database.windTurbines
          .where('installationId')
          .equals(inst.id)
          .toArray();
        const wantedKey = normalizeTurbineUniqueKey(validated.turbineNumber);
        const dup = existingSiblings.find(
          (s) => normalizeTurbineUniqueKey(s.turbineNumber) === wantedKey
        );
        if (dup) {
          throw new Error(
            `El número de aerogenerador «${validated.turbineNumber}» ya existe en «${inst.name}» (${dup.turbineNumber}). El número de aero debe ser único.`
          );
        }

        await markPendingReviewIfValidated(
          this.database,
          inst.id,
          `Alta de aerogenerador «${validated.turbineNumber}» en «${inst.name}»`
        );

        const now = nowIso();
        created = {
          id: generateId(),
          installationId: inst.id,
          turbineNumber: validated.turbineNumber,
          technologist: validated.technologist ?? '',
          model: validated.model ?? '',
          plcType: validated.plcType ?? '',
          swVersion: validated.swVersion ?? '',
          alarmsVersion: validated.alarmsVersion ?? '',
          avifaunaMode: validated.avifaunaMode ?? 'none',
          hasChiroptera: Boolean(validated.hasChiroptera),
          avifaunaTechnologist: validated.avifaunaTechnologist,
          chiropteraTechnologist: validated.chiropteraTechnologist,
          faunaTechnologist: validated.faunaTechnologist,
          notes: validated.notes ?? '',
          createdAt: now,
          updatedAt: now,
        };

        await this.database.windTurbines.add(created);
        await syncWindTurbinesToInstallation(this.database, inst.id);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: inst.id,
          operation: 'create',
          entityType: 'windTurbine',
          entityId: created.id,
          summary: `Alta de aerogenerador «${created.turbineNumber}» en «${inst.name}».`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateWindTurbinePatch): Promise<WindTurbine> {
    this.database.assertWritable();
    await appActionUndoService.captureBeforeAction('Edición de aerogenerador');
    let updated!: WindTurbine;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.windTurbines.get(id);
        if (!existing) {
          throw new Error('No se encontró el aerogenerador solicitado.');
        }

        const nextNum =
          patch.turbineNumber !== undefined
            ? sanitizeText(patch.turbineNumber)
            : existing.turbineNumber;
        if (!nextNum) {
          throw new Error('El número de máquina no puede quedar vacío.');
        }

        const targetInstId = patch.installationId ?? existing.installationId;
        const siblings = await this.database.windTurbines
          .where('installationId')
          .equals(targetInstId)
          .toArray();
        const wantedKey = normalizeTurbineUniqueKey(nextNum);
        const dup = siblings.find(
          (s) =>
            s.id !== id &&
            normalizeTurbineUniqueKey(s.turbineNumber) === wantedKey
        );
        if (dup) {
          throw new Error(
            `Ya existe otro aerogenerador con el número «${dup.turbineNumber}» en este parque.`
          );
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de aerogenerador «${nextNum}»`
        );

        const now = nowIso();
        updated = {
          ...existing,
          installationId: patch.installationId ?? existing.installationId,
          turbineNumber: nextNum,
          technologist:
            patch.technologist !== undefined
              ? sanitizeText(patch.technologist)
              : existing.technologist,
          model:
            patch.model !== undefined ? sanitizeText(patch.model) : existing.model,
          plcType:
            patch.plcType !== undefined
              ? sanitizeText(patch.plcType)
              : existing.plcType,
          swVersion:
            patch.swVersion !== undefined
              ? sanitizeText(patch.swVersion)
              : existing.swVersion,
          alarmsVersion:
            patch.alarmsVersion !== undefined
              ? sanitizeText(patch.alarmsVersion)
              : existing.alarmsVersion,
          avifaunaMode: patch.avifaunaMode ?? existing.avifaunaMode ?? 'none',
          hasChiroptera:
            patch.hasChiroptera !== undefined
              ? patch.hasChiroptera
              : existing.hasChiroptera,
          avifaunaTechnologist:
            'avifaunaTechnologist' in patch
              ? sanitizeText(patch.avifaunaTechnologist) || undefined
              : existing.avifaunaTechnologist,
          chiropteraTechnologist:
            'chiropteraTechnologist' in patch
              ? sanitizeText(patch.chiropteraTechnologist) || undefined
              : existing.chiropteraTechnologist,
          faunaTechnologist:
            'faunaTechnologist' in patch
              ? sanitizeText(patch.faunaTechnologist) || undefined
              : existing.faunaTechnologist,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.windTurbines.put(updated);
        await syncWindTurbinesToInstallation(this.database, updated.installationId);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'windTurbine',
          entityId: updated.id,
          summary: `Actualizado aerogenerador «${updated.turbineNumber}».`,
        });
      }
    );

    return updated;
  }

  async duplicateMany(
    id: string,
    count: number,
    autoIncrementNumber = true
  ): Promise<WindTurbine[]> {
    this.database.assertWritable();
    const safeCount = Math.max(1, Math.min(200, Math.floor(count)));
    const existing = await this.database.windTurbines.get(id);
    if (!existing) {
      throw new Error('No se encontró el aerogenerador base para duplicar.');
    }
    await appActionUndoService.captureBeforeAction(`Duplicación de aerogeneradores (${safeCount})`);

    const match = /^(.*?)(\d+)$/.exec(existing.turbineNumber.trim());
    const prefix = match ? match[1] : `${existing.turbineNumber.trim()} `;
    const padLen = match ? match[2].length : 0;
    const startVal = match ? Number(match[2]) + 1 : 2;

    const created: WindTurbine[] = [];
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Duplicación de ${safeCount} aerogenerador(es)`
        );

        const existingInPark = await this.database.windTurbines
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        const usedCodes = existingInPark.map((t) => t.turbineNumber);

        const now = nowIso();
        for (let i = 0; i < safeCount; i += 1) {
          const numStr = String(startVal + i).padStart(padLen, '0');
          let nextCode =
            autoIncrementNumber && safeCount >= 1
              ? `${prefix}${numStr}`
              : computeFirstFreeTurbineCode(usedCodes);
          const usedKeys = new Set(
            usedCodes.map((c) => normalizeTurbineUniqueKey(c))
          );
          if (usedKeys.has(normalizeTurbineUniqueKey(nextCode))) {
            nextCode = computeFirstFreeTurbineCode(usedCodes);
          }
          usedCodes.push(nextCode);

          const clone: WindTurbine = {
            ...existing,
            id: generateId(),
            turbineNumber: nextCode,
            createdAt: now,
            updatedAt: now,
          };
          await this.database.windTurbines.add(clone);
          created.push(clone);
        }
        await syncWindTurbinesToInstallation(this.database, existing.installationId);

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'create',
          entityType: 'windTurbine',
          entityId: existing.id,
          summary: `Generados ${created.length} aerogeneradores a partir de «${existing.turbineNumber}».`,
        });
      }
    );

    return created;
  }

  async deleteMany(ids: string[]): Promise<number> {
    this.database.assertWritable();
    const uniq = Array.from(new Set(ids));
    if (uniq.length === 0) return 0;

    let deleted = 0;
    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const items = (
          await Promise.all(uniq.map((id) => this.database.windTurbines.get(id)))
        ).filter((t): t is WindTurbine => Boolean(t));
        if (items.length === 0) return;

        deletionUndoManager.push({
          label:
            items.length === 1
              ? `Aerogenerador «${items[0].turbineNumber}»`
              : `${items.length} aerogeneradores (${items[0].turbineNumber}…)`,
          payload: { windTurbines: items },
        });

        await this.database.windTurbines.bulkDelete(items.map((t) => t.id));
        deleted = items.length;
        const affectedInstIds = new Set(items.map((t) => t.installationId));
        for (const instId of affectedInstIds) {
          await syncWindTurbinesToInstallation(this.database, instId);
        }

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          installationId: items[0].installationId,
          operation: 'delete',
          entityType: 'windTurbine',
          entityId: items[0].id,
          summary: `Eliminado(s) ${deleted} aerogenerador(es).`,
        });
      }
    );

    return deleted;
  }
  async getNextFreeTurbineNumber(installationId: string): Promise<string> {
    if (!installationId || installationId === 'all') return 'AE01';
    const [inst, list] = await Promise.all([
      this.database.installations.get(installationId),
      this.database.windTurbines
        .where('installationId')
        .equals(installationId)
        .toArray(),
    ]);
    return computeFirstFreeTurbineCode(
      list.map((t) => t.turbineNumber),
      inst?.turbineCount ?? 25
    );
  }
}

export const windTurbineRepository = new WindTurbineRepository(db);
