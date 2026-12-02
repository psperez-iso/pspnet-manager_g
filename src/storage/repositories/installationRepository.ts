import type { Diagram, Installation } from '../../domain/models/entities';
import {
  createInstallationInputSchema,
  type CreateInstallationInput,
} from '../../domain/models/schemas';
import {
  INSTALLATION_TYPE_LABELS,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import { generateId, nowIso } from '../../utils/id';
import {
  normalizeForSearch,
  sanitizeCustomFields,
  sanitizeMultilineText,
  sanitizeText,
} from '../../utils/sanitize';
import { DEFAULT_AUX_TABLE_COLUMNS } from '../../domain/models/catalogs';
import { db, type PSPnetDatabase } from '../db';
import { deletionUndoManager } from './deletionUndoService';
import {
  createValidatedSnapshot,
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface InstallationSummaryItem {
  installation: Installation;
  visibleDevicesCount: number;
  hiddenDevicesCount: number;
  groupsCount: number;
  ipCount: number;
  sampleIps: string[];
}

export interface InstallationFilterCriteria {
  query?: string;
  type?: InstallationType | 'all';
  status?: ValidationStatus | 'all';
}

export type UpdateInstallationPatch = Partial<
  Pick<
    Installation,
    'name' | 'code' | 'type' | 'location' | 'status' | 'notes' | 'customFields'
  >
>;

export class InstallationRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listAll(): Promise<Installation[]> {
    const items = await this.database.installations.toArray();
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listSummaries(
    filters?: InstallationFilterCriteria
  ): Promise<InstallationSummaryItem[]> {
    const [installations, devices, groups, ips] = await Promise.all([
      this.listAll(),
      this.database.devices.toArray(),
      this.database.groups.toArray(),
      this.database.ipAddresses.toArray(),
    ]);

    const q = normalizeForSearch(filters?.query);
    const typeFilter = filters?.type ?? 'all';
    const statusFilter = filters?.status ?? 'all';

    const filtered = installations.filter((inst) => {
      if (typeFilter !== 'all' && inst.type !== typeFilter) return false;
      if (statusFilter !== 'all' && inst.status !== statusFilter) return false;
      if (!q) return true;

      const customValues = Object.entries(inst.customFields)
        .map(([k, v]) => `${k} ${v}`)
        .join(' ');

      const haystack = normalizeForSearch(
        `${inst.name} ${inst.code ?? ''} ${inst.location} ${INSTALLATION_TYPE_LABELS[inst.type]} ${inst.notes} ${customValues} ${inst.id}`
      );
      return haystack.includes(q);
    });

    return filtered.map((installation) => {
      const instDevices = devices.filter((d) => d.installationId === installation.id);
      const visibleDevicesCount = instDevices.filter((d) => !d.isHidden).length;
      const hiddenDevicesCount = instDevices.length - visibleDevicesCount;
      const groupsCount = groups.filter((g) => g.installationId === installation.id).length;
      const instIps = ips.filter((ip) => ip.installationId === installation.id);

      return {
        installation,
        visibleDevicesCount,
        hiddenDevicesCount,
        groupsCount,
        ipCount: instIps.length,
        sampleIps: instIps.slice(0, 3).map((ip) => `${ip.address}/${ip.prefixLength}`),
      };
    });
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
        width: 640,
        height: 270,
        columns: [...DEFAULT_AUX_TABLE_COLUMNS],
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
      getSnapshotTransactionTables(this.database),
      async () => {
        await this.database.installations.add(installation);
        await this.database.diagrams.add(primaryDiagram);

        if (installation.status === 'validated') {
          const snap = await createValidatedSnapshot(
            this.database,
            installationId,
            `Validación inicial de «${installation.name}».`
          );
          installation.activeValidatedVersionId = snap.id;
          await this.database.installations.put(installation);
        }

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
    patch: UpdateInstallationPatch
  ): Promise<Installation> {
    return this.update(id, patch);
  }

  async update(id: string, patch: UpdateInstallationPatch): Promise<Installation> {
    this.database.assertWritable();
    let updated!: Installation;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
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
        if (nextName.length > 120) {
          throw new Error('El nombre de la instalación no puede superar 120 caracteres.');
        }

        const contentChanged =
          (patch.name !== undefined && nextName !== existing.name) ||
          (patch.code !== undefined &&
            (sanitizeText(patch.code) || undefined) !== existing.code) ||
          (patch.type !== undefined && patch.type !== existing.type) ||
          (patch.location !== undefined &&
            sanitizeText(patch.location) !== existing.location) ||
          (patch.notes !== undefined &&
            sanitizeMultilineText(patch.notes) !== existing.notes) ||
          patch.customFields !== undefined;

        if (
          existing.status === 'validated' &&
          contentChanged &&
          patch.status === undefined
        ) {
          await markPendingReviewIfValidated(
            this.database,
            id,
            `Edición de ficha de instalación «${existing.name}»`
          );
        }

        const latestExisting = (await this.database.installations.get(id))!;
        const now = nowIso();
        const requestedStatus = patch.status ?? latestExisting.status;

        updated = {
          ...latestExisting,
          name: nextName,
          code:
            patch.code !== undefined
              ? sanitizeText(patch.code) || undefined
              : latestExisting.code,
          type: patch.type ?? latestExisting.type,
          location:
            patch.location !== undefined
              ? sanitizeText(patch.location)
              : latestExisting.location,
          status: requestedStatus,
          customFields:
            patch.customFields !== undefined
              ? sanitizeCustomFields(patch.customFields)
              : latestExisting.customFields,
          notes:
            patch.notes !== undefined
              ? sanitizeMultilineText(patch.notes)
              : latestExisting.notes,
          updatedAt: now,
        };

        await this.database.installations.put(updated);

        // Si cambió el nombre, sincronizar el título por defecto del esquema principal
        if (nextName !== existing.name) {
          const diagrams = await this.database.diagrams
            .where('installationId')
            .equals(id)
            .toArray();
          for (const diag of diagrams) {
            if (
              diag.isPrimary &&
              diag.name === `Esquema principal — ${existing.name}`
            ) {
              await this.database.diagrams.put({
                ...diag,
                name: `Esquema principal — ${nextName}`,
                updatedAt: now,
              });
            }
          }
        }

        // Si transiciona a Validado, crear snapshot inmutable de validación
        if (existing.status !== 'validated' && requestedStatus === 'validated') {
          const snap = await createValidatedSnapshot(
            this.database,
            id,
            `Validación manual de la instalación «${updated.name}».`
          );
          updated = {
            ...updated,
            activeValidatedVersionId: snap.id,
          };
          await this.database.installations.put(updated);
        }

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: id,
          operation: 'update',
          entityType: 'installation',
          entityId: id,
          summary: `Edición de instalación «${updated.name}» (estado: ${updated.status}).`,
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

        const [
          groupsSnap,
          devicesSnap,
          interfacesSnap,
          networksSnap,
          ipsSnap,
          connsSnap,
          diagramsSnap,
          versionsSnap,
          sessionsSnap,
        ] = await Promise.all([
          this.database.groups.where('installationId').equals(id).toArray(),
          this.database.devices.where('installationId').equals(id).toArray(),
          this.database.interfaces.where('installationId').equals(id).toArray(),
          this.database.networks.where('installationId').equals(id).toArray(),
          this.database.ipAddresses.where('installationId').equals(id).toArray(),
          this.database.connections.where('installationId').equals(id).toArray(),
          this.database.diagrams.where('installationId').equals(id).toArray(),
          this.database.validationVersions.where('installationId').equals(id).toArray(),
          this.database.diagnosticSessions.where('installationId').equals(id).toArray(),
        ]);

        deletionUndoManager.push({
          label: `Instalación «${existing.name}» (${devicesSnap.length} dispositivos)`,
          payload: {
            installations: [existing],
            groups: groupsSnap,
            devices: devicesSnap,
            interfaces: interfacesSnap,
            networks: networksSnap,
            ipAddresses: ipsSnap,
            connections: connsSnap,
            diagrams: diagramsSnap,
            validationVersions: versionsSnap,
            diagnosticSessions: sessionsSnap,
          },
        });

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
