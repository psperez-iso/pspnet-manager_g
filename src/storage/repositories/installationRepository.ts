import type { Diagram, Installation } from '../../domain/models/entities';
import {
  createInstallationInputSchema,
  type CreateInstallationInput,
} from '../../domain/models/schemas';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';

export class InstallationRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listAll(): Promise<Installation[]> {
    const items = await this.database.installations.toArray();
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getById(id: string): Promise<Installation | undefined> {
    return this.database.installations.get(id);
  }

  /**
   * Crea una nueva instalación y su esquema principal asociado dentro de una única
   * transacción atómica en IndexedDB. No impone unicidad por nombre.
   */
  async create(rawInput: CreateInstallationInput): Promise<{
    installation: Installation;
    primaryDiagram: Diagram;
  }> {
    this.database.assertWritable();
    const validated = createInstallationInputSchema.parse(rawInput);
    const now = nowIso();
    const installationId = generateId();
    const diagramId = generateId();

    const installation: Installation = {
      id: installationId,
      name: validated.name,
      code: validated.code,
      type: validated.type,
      location: validated.location,
      status: validated.status,
      customFields: validated.customFields,
      notes: validated.notes,
      createdAt: now,
      updatedAt: now,
    };

    const primaryDiagram: Diagram = {
      id: diagramId,
      installationId,
      name: `Esquema principal — ${validated.name}`,
      isPrimary: true,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodeLayouts: {},
      busSegments: [],
      edgeLayouts: {},
      auxTableConfig: {
        visible: false,
        x: 40,
        y: 40,
        columns: ['name', 'role', 'ip', 'vlan'],
      },
      layerFlags: {
        showVlans: true,
        showInterfaces: true,
        showSuggestedLinks: true,
        showNatIps: true,
      },
      createdAt: now,
      updatedAt: now,
    };

    await this.database.transaction(
      'rw',
      [this.database.installations, this.database.diagrams, this.database.changeLogs],
      async () => {
        await this.database.installations.add(installation);
        await this.database.diagrams.add(primaryDiagram);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId,
          operation: 'create',
          entityType: 'installation',
          entityId: installationId,
          summary: `Alta de instalación «${installation.name}» y creación de su esquema principal.`,
        });
      }
    );

    return { installation, primaryDiagram };
  }

  async updateBasicInfo(
    id: string,
    patch: Partial<Pick<Installation, 'name' | 'code' | 'type' | 'location' | 'status' | 'notes'>>
  ): Promise<Installation> {
    this.database.assertWritable();
    let updated!: Installation;

    await this.database.transaction(
      'rw',
      [this.database.installations, this.database.changeLogs],
      async () => {
        const existing = await this.database.installations.get(id);
        if (!existing) {
          throw new Error('No se encontró la instalación solicitada.');
        }

        const nextName =
          patch.name !== undefined ? sanitizeText(patch.name) : existing.name;
        if (nextName.length < 2) {
          throw new Error('El nombre de la instalación debe tener al menos 2 caracteres.');
        }

        const now = nowIso();
        updated = {
          ...existing,
          name: nextName,
          code:
            patch.code !== undefined
              ? sanitizeText(patch.code) || undefined
              : existing.code,
          type: patch.type ?? existing.type,
          location:
            patch.location !== undefined
              ? sanitizeText(patch.location)
              : existing.location,
          status: patch.status ?? existing.status,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : existing.notes,
          updatedAt: now,
        };

        await this.database.installations.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: id,
          operation: 'update',
          entityType: 'installation',
          entityId: id,
          summary: `Edición de instalación «${updated.name}».`,
        });
      }
    );

    return updated;
  }

  /**
   * Elimina de forma transaccional una instalación y todas sus entidades dependientes.
   * Requiere confirmación explícita previa en la interfaz de usuario.
   */
  async deleteCascade(id: string): Promise<void> {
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
        this.database.diagnosticSessions,
        this.database.changeLogs,
      ],
      async () => {
        const existing = await this.database.installations.get(id);
        if (!existing) {
          return;
        }

        await this.database.groups.where('installationId').equals(id).delete();
        await this.database.devices.where('installationId').equals(id).delete();
        await this.database.interfaces.where('installationId').equals(id).delete();
        await this.database.networks.where('installationId').equals(id).delete();
        await this.database.ipAddresses.where('installationId').equals(id).delete();
        await this.database.connections.where('installationId').equals(id).delete();
        await this.database.diagrams.where('installationId').equals(id).delete();
        await this.database.validationVersions.where('installationId').equals(id).delete();
        await this.database.diagnosticSessions.where('installationId').equals(id).delete();
        await this.database.installations.delete(id);

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          installationId: id,
          operation: 'delete',
          entityType: 'installation',
          entityId: id,
          summary: `Eliminación completa de la instalación «${existing.name}» y sus registros asociados.`,
        });
      }
    );
  }
}

export const installationRepository = new InstallationRepository(db);
