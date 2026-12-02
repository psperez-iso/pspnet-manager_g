import type { Group } from '../../domain/models/entities';
import {
  createGroupInputSchema,
  type CreateGroupInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import { markPendingReviewIfValidated } from './versioningHelper';

export type UpdateGroupPatch = Partial<
  Pick<Group, 'name' | 'type' | 'parentId' | 'collapsed' | 'hidden' | 'sortOrder' | 'notes'>
>;

export class GroupRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listAll(): Promise<Group[]> {
    const items = await this.database.groups.toArray();
    return items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));
  }

  async listByInstallation(installationId: string): Promise<Group[]> {
    const items = await this.database.groups
      .where('installationId')
      .equals(installationId)
      .toArray();
    return items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));
  }

  async getById(id: string): Promise<Group | undefined> {
    return this.database.groups.get(id);
  }

  private async assertValidParentGroup(
    installationId: string,
    groupId: string | null,
    candidateParentId: string | undefined
  ): Promise<void> {
    if (!candidateParentId) return;
    if (groupId && candidateParentId === groupId) {
      throw new Error('Un grupo no puede ser contenedor padre de sí mismo.');
    }

    const parent = await this.database.groups.get(candidateParentId);
    if (!parent) {
      throw new Error('El grupo padre seleccionado no existe.');
    }
    if (parent.installationId !== installationId) {
      throw new Error('El grupo padre debe pertenecer a la misma instalación.');
    }

    // Comprobar ausencia de ciclos recorriendo ancestros
    if (groupId) {
      const visited = new Set<string>([groupId]);
      let cursor: Group | undefined = parent;
      while (cursor) {
        if (visited.has(cursor.id)) {
          throw new Error('Jerarquía inválida: se detectó una referencia circular entre grupos.');
        }
        visited.add(cursor.id);
        cursor = cursor.parentId
          ? await this.database.groups.get(cursor.parentId)
          : undefined;
      }
    }
  }

  async create(rawInput: CreateGroupInput): Promise<Group> {
    this.database.assertWritable();
    const validated = createGroupInputSchema.parse(rawInput);

    let created!: Group;
    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.changeLogs,
      ],
      async () => {
        const installation = await this.database.installations.get(validated.installationId);
        if (!installation) {
          throw new Error('La instalación indicada para el grupo no existe.');
        }

        await this.assertValidParentGroup(
          validated.installationId,
          null,
          validated.parentId
        );

        await markPendingReviewIfValidated(
          this.database,
          validated.installationId,
          `Creación de grupo «${validated.name}»`
        );

        const now = nowIso();
        created = {
          id: generateId(),
          installationId: validated.installationId,
          parentId: validated.parentId,
          name: validated.name,
          type: validated.type,
          collapsed: validated.collapsed,
          hidden: validated.hidden,
          sortOrder: validated.sortOrder,
          notes: validated.notes,
          createdAt: now,
          updatedAt: now,
        };

        await this.database.groups.add(created);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: created.installationId,
          operation: 'create',
          entityType: 'group',
          entityId: created.id,
          summary: `Alta de ubicación/grupo «${created.name}» en «${installation.name}».`,
        });
      }
    );

    return created;
  }

  async update(id: string, patch: UpdateGroupPatch): Promise<Group> {
    this.database.assertWritable();
    let updated!: Group;

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.changeLogs,
      ],
      async () => {
        const existing = await this.database.groups.get(id);
        if (!existing) {
          throw new Error('No se encontró el grupo o ubicación.');
        }

        const nextName =
          patch.name !== undefined ? sanitizeText(patch.name) : existing.name;
        if (nextName.length < 1) {
          throw new Error('El nombre del grupo o ubicación no puede quedar vacío.');
        }

        const nextParentId =
          'parentId' in patch
            ? sanitizeText(patch.parentId) || undefined
            : existing.parentId;

        await this.assertValidParentGroup(
          existing.installationId,
          id,
          nextParentId
        );

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Edición de grupo «${existing.name}»`
        );

        const now = nowIso();
        updated = {
          ...existing,
          name: nextName,
          type: patch.type ?? existing.type,
          parentId: nextParentId,
          collapsed: patch.collapsed ?? existing.collapsed,
          hidden: patch.hidden ?? existing.hidden,
          sortOrder: patch.sortOrder ?? existing.sortOrder,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.groups.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: updated.installationId,
          operation: 'update',
          entityType: 'group',
          entityId: updated.id,
          summary: `Edición de ubicación/grupo «${updated.name}».`,
        });
      }
    );

    return updated;
  }

  /**
   * Elimina un grupo sin borrar dispositivos: los dispositivos asignados quedan sin grupo
   * (`groupId = undefined`) y los subgrupos heredan el `parentId` superior.
   */
  async deleteSafe(id: string): Promise<void> {
    this.database.assertWritable();

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.interfaces,
        this.database.networks,
        this.database.ipAddresses,
        this.database.connections,
        this.database.diagrams,
        this.database.validationVersions,
        this.database.changeLogs,
      ],
      async () => {
        const existing = await this.database.groups.get(id);
        if (!existing) return;
        const affectedDevices = await this.database.devices.where('groupId').equals(id).toArray();
        deletionUndoManager.push({ label: `Ubicación/Armario «${existing.name}»`, payload: { groups: [existing], devices: affectedDevices } });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Eliminación de grupo «${existing.name}»`
        );

        const now = nowIso();

        // Desvincular dispositivos asignados a este grupo sin eliminarlos
        const groupDevices = await this.database.devices
          .where('groupId')
          .equals(id)
          .toArray();
        for (const dev of groupDevices) {
          await this.database.devices.put({
            ...dev,
            groupId: undefined,
            updatedAt: now,
          });
        }

        // Reasignar grupos hijos al nivel superior
        const childGroups = await this.database.groups
          .where('parentId')
          .equals(id)
          .toArray();
        for (const child of childGroups) {
          await this.database.groups.put({
            ...child,
            parentId: existing.parentId,
            updatedAt: now,
          });
        }

        // Limpiar referencia visual en esquemas si existiera
        const diagrams = await this.database.diagrams
          .where('installationId')
          .equals(existing.installationId)
          .toArray();
        for (const diag of diagrams) {
          if (diag.nodeLayouts[id]) {
            const nextLayouts = { ...diag.nodeLayouts };
            delete nextLayouts[id];
            await this.database.diagrams.put({
              ...diag,
              nodeLayouts: nextLayouts,
              updatedAt: now,
            });
          }
        }

        await this.database.groups.delete(id);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: existing.installationId,
          operation: 'delete',
          entityType: 'group',
          entityId: id,
          summary: `Eliminación de ubicación/grupo «${existing.name}» (${groupDevices.length} dispositivos conservados sin grupo).`,
        });
      }
    );
  }
}

export const groupRepository = new GroupRepository(db);
