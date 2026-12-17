import type { Diagram, Installation } from '../../domain/models/entities';
import {
  createInstallationInputSchema,
  type CreateInstallationInput,
} from '../../domain/models/schemas';
import {
  DEFAULT_AUX_TABLE_COLUMNS,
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
import { db, type PSPnetDatabase } from '../db';
import { appActionUndoService } from '../appActionUndoService';
import { deletionUndoManager } from './deletionUndoService';
import { syncInstallationToWindTurbines } from './windFarmSyncHelper';
import {
  createValidatedSnapshot,
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface InstallationSummaryItem {
  installation: Installation;
  evacuationResolvedName?: string;
  evacuatingParkNames: string[];
  visibleDevicesCount: number;
  hiddenDevicesCount: number;
  groupsCount: number;
  ipCount: number;
  turbinesCount: number;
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
    | 'name'
    | 'code'
    | 'type'
    | 'location'
    | 'status'
    | 'nominalPowerMw'
    | 'releasedPowerMw'
    | 'turbineCount'
    | 'isHeaderSubstation'
    | 'evacuationSubstationId'
    | 'evacuationSubstationName'
    | 'pvConfig'
    | 'turbineTechnologists'
    | 'turbineTechAssignments'
    | 'avifaunaConfig'
    | 'chiropteraConfig'
    | 'notes'
    | 'customFields'
  >
>;

export class InstallationRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async listAll(): Promise<Installation[]> {
    const items = await this.database.installations.toArray();
    return items.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }));
  }

  async listSummaries(
    filters?: InstallationFilterCriteria
  ): Promise<InstallationSummaryItem[]> {
    const [installations, devices, groups, ips, turbines] = await Promise.all([
      this.listAll(),
      this.database.devices.toArray(),
      this.database.groups.toArray(),
      this.database.ipAddresses.toArray(),
      this.database.windTurbines.toArray(),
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
      const techs = (inst.turbineTechnologists ?? []).join(' ');

      const haystack = normalizeForSearch(
        `${inst.name} ${inst.code ?? ''} ${inst.location} ${INSTALLATION_TYPE_LABELS[inst.type]} ${techs} ${inst.notes} ${customValues}`
      );
      return haystack.includes(q);
    });

    const instMap = new Map(installations.map((i) => [i.id, i.name]));
    const evacuatingBySetId = new Map<string, string[]>();
    for (const other of installations) {
      if (other.evacuationSubstationId) {
        const arr = evacuatingBySetId.get(other.evacuationSubstationId) ?? [];
        arr.push(other.name);
        evacuatingBySetId.set(other.evacuationSubstationId, arr);
      }
    }
    return filtered.map((installation) => {
      const evacuationResolvedName = installation.evacuationSubstationId
        ? instMap.get(installation.evacuationSubstationId) ??
          installation.evacuationSubstationName
        : installation.evacuationSubstationName;
      const evacuatingParkNames =
        installation.type === 'substation'
          ? evacuatingBySetId.get(installation.id) ?? []
          : [];
      const instDevices = devices.filter(
        (d) => d.installationId === installation.id
      );
      const visibleDevicesCount = instDevices.filter((d) => !d.isHidden).length;
      const hiddenDevicesCount = instDevices.length - visibleDevicesCount;
      const groupsCount = groups.filter(
        (g) => g.installationId === installation.id && !g.hidden
      ).length;
      const instIps = ips.filter((ip) => ip.installationId === installation.id);
      const turbinesCount = turbines.filter(
        (t) => t.installationId === installation.id
      ).length;

      return {
        installation,
        evacuationResolvedName,
        evacuatingParkNames,
        visibleDevicesCount,
        hiddenDevicesCount,
        groupsCount,
        ipCount: instIps.length,
        turbinesCount,
        sampleIps: instIps.slice(0, 3).map((ip) => ip.address),
      };
    });
  }

  async getById(id: string): Promise<Installation | undefined> {
    return this.database.installations.get(id);
  }

  async create(rawInput: CreateInstallationInput): Promise<{
    installation: Installation;
    primaryDiagram: Diagram;
  }> {
    this.database.assertWritable();
    const validated = createInstallationInputSchema.parse(rawInput);
    await appActionUndoService.captureBeforeAction(`Creación de instalación «${validated.name}»`);

    const now = nowIso();
    const installationId = generateId();
    const diagramId = generateId();

    const installation: Installation = {
      id: installationId,
      name: validated.name,
      code: validated.code,
      type: validated.type,
      location: validated.location ?? '',
      status: validated.status,
      nominalPowerMw: validated.nominalPowerMw,
      releasedPowerMw: validated.releasedPowerMw,
      turbineCount: validated.turbineCount,
      turbineTechnologists: validated.turbineTechnologists,
      turbineTechAssignments: validated.turbineTechAssignments,
      isHeaderSubstation: validated.isHeaderSubstation,
      evacuationSubstationId: validated.evacuationSubstationId,
      evacuationSubstationName: validated.evacuationSubstationName,
      pvConfig: validated.pvConfig,
      avifaunaConfig: validated.avifaunaConfig,
      chiropteraConfig: validated.chiropteraConfig,
      customFields: validated.customFields,
      notes: validated.notes ?? '',
      createdAt: now,
      updatedAt: now,
    };

    const primaryDiagram: Diagram = {
      id: diagramId,
      installationId,
      name: `Esquema principal — ${installation.name}`,
      isPrimary: true,
      viewport: { x: 0, y: 0, zoom: 0.85 },
      viewMode: 'with_cabinets',
      autoAdjustRouting: true,
      nodeLayouts: {},
      nodeLayoutsNoCabinets: {},
      nodeLayoutsSimple: {},
      busSegments: [],
      edgeLayouts: {},
      edgeLayoutsNoCabinets: {},
      edgeLayoutsSimple: {},
      auxTableConfig: {
        visible: false,
        x: 40,
        y: 40,
        width: 640,
        height: 270,
        columns: [...DEFAULT_AUX_TABLE_COLUMNS],
      },
      layerFlags: {
        showDeviceNames: true,
        showDeviceIps: true,
        showLineLabels: true,
        showVlans: true,
        showInterfaces: true,
        showSuggestedLinks: true,
        showNatIps: true,
        showUnconnectedDevices: true,
      },
      layerFlagsNoCabinets: {
        showDeviceNames: true,
        showDeviceIps: true,
        showLineLabels: true,
        showVlans: true,
        showInterfaces: true,
        showSuggestedLinks: true,
        showNatIps: true,
        showUnconnectedDevices: true,
      },
      layerFlagsSimple: {
        simpleMode: true,
        showDeviceNames: false,
        showDeviceIps: false,
        showLineLabels: false,
        showVlans: false,
        showInterfaces: false,
        showSuggestedLinks: true,
        showNatIps: false,
        showUnconnectedDevices: true,
      },
      lockedModes: {},
      unconfiguredInLockedModes: {},
      createdAt: now,
      updatedAt: now,
    };

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        await this.database.installations.add(installation);
        await this.database.diagrams.add(primaryDiagram);
        await syncInstallationToWindTurbines(this.database, installation);

        if (installation.status === 'validated') {
          const snap = await createValidatedSnapshot(
            this.database,
            installation.id,
            `Validación inicial de «${installation.name}»`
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
          summary: `Alta de instalación «${installation.name}» (${INSTALLATION_TYPE_LABELS[installation.type]}).`,
        });
      }
    );

    return { installation, primaryDiagram };
  }

  async update(
    id: string,
    patch: UpdateInstallationPatch
  ): Promise<Installation> {
    this.database.assertWritable();
    await appActionUndoService.captureBeforeAction('Edición de ficha de instalación');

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
          throw new Error(
            'El nombre de la instalación debe tener al menos 2 caracteres.'
          );
        }

        const nextCode =
          'code' in patch
            ? sanitizeText(patch.code) || undefined
            : existing.code;

        const nextType = patch.type ?? existing.type;
        const nextLocation =
          patch.location !== undefined
            ? sanitizeText(patch.location)
            : existing.location;
        const nextNomMw =
          'nominalPowerMw' in patch
            ? patch.nominalPowerMw
            : existing.nominalPowerMw;
        const nextRelMw =
          'releasedPowerMw' in patch
            ? patch.releasedPowerMw
            : existing.releasedPowerMw;
        const nextTbCount =
          'turbineCount' in patch ? patch.turbineCount : existing.turbineCount;
        const nextTbTechs =
          'turbineTechnologists' in patch
            ? patch.turbineTechnologists
            : existing.turbineTechnologists;
        const nextTbAssign =
          'turbineTechAssignments' in patch
            ? patch.turbineTechAssignments
            : existing.turbineTechAssignments;
        const nextHeaderSub =
          'isHeaderSubstation' in patch
            ? patch.isHeaderSubstation
            : existing.isHeaderSubstation;
        const nextEvacId =
          'evacuationSubstationId' in patch
            ? patch.evacuationSubstationId
            : existing.evacuationSubstationId;
        const nextEvacName =
          'evacuationSubstationName' in patch
            ? patch.evacuationSubstationName
            : existing.evacuationSubstationName;
        const nextPv = 'pvConfig' in patch ? patch.pvConfig : existing.pvConfig;
        const nextAvi =
          'avifaunaConfig' in patch
            ? patch.avifaunaConfig
            : existing.avifaunaConfig;
        const nextChiro =
          'chiropteraConfig' in patch
            ? patch.chiropteraConfig
            : existing.chiropteraConfig;
        const nextCustom =
          patch.customFields !== undefined
            ? sanitizeCustomFields(patch.customFields)
            : existing.customFields;
        const nextNotes =
          patch.notes !== undefined
            ? sanitizeMultilineText(patch.notes)
            : existing.notes;

        const canon = (v: unknown) => JSON.stringify(v ?? null);
        const anyMasterDataChanged =
          nextName !== existing.name ||
          (nextCode ?? '') !== (existing.code ?? '') ||
          nextType !== existing.type ||
          nextLocation !== existing.location ||
          nextNomMw !== existing.nominalPowerMw ||
          nextRelMw !== existing.releasedPowerMw ||
          nextTbCount !== existing.turbineCount ||
          Boolean(nextHeaderSub) !== Boolean(existing.isHeaderSubstation) ||
          (nextEvacId ?? '') !== (existing.evacuationSubstationId ?? '') ||
          (nextEvacName ?? '') !== (existing.evacuationSubstationName ?? '') ||
          canon(nextTbTechs ?? []) !== canon(existing.turbineTechnologists ?? []) ||
          canon(nextTbAssign ?? {}) !== canon(existing.turbineTechAssignments ?? {}) ||
          canon(nextPv ?? null) !== canon(existing.pvConfig ?? null) ||
          canon(nextAvi?.enabled ? nextAvi : { enabled: false }) !==
            canon(
              existing.avifaunaConfig?.enabled
                ? existing.avifaunaConfig
                : { enabled: false }
            ) ||
          canon(nextChiro?.enabled ? nextChiro : { enabled: false }) !==
            canon(
              existing.chiropteraConfig?.enabled
                ? existing.chiropteraConfig
                : { enabled: false }
            ) ||
          canon(nextCustom) !== canon(existing.customFields) ||
          nextNotes !== existing.notes;

        let forcePendingAfterEdit = false;
        if (existing.status === 'validated' && anyMasterDataChanged) {
          await markPendingReviewIfValidated(
            this.database,
            id,
            `Edición de ficha de instalación «${nextName}»`
          );
          forcePendingAfterEdit = true;
        }

        const refreshedExisting =
          (await this.database.installations.get(id)) ?? existing;
        const now = nowIso();
        const targetStatus = forcePendingAfterEdit
          ? 'pending_review'
          : patch.status ?? refreshedExisting.status;

        updated = {
          ...refreshedExisting,
          name: nextName,
          code: nextCode,
          type: nextType,
          location: nextLocation,
          status: targetStatus,
          nominalPowerMw: nextNomMw,
          releasedPowerMw: nextRelMw,
          turbineCount: nextTbCount,
          turbineTechnologists: nextTbTechs,
          turbineTechAssignments: nextTbAssign,
          isHeaderSubstation: nextHeaderSub,
          evacuationSubstationId: nextEvacId,
          evacuationSubstationName: nextEvacName,
          pvConfig: nextPv,
          avifaunaConfig: nextAvi,
          chiropteraConfig: nextChiro,
          customFields: nextCustom,
          notes: nextNotes,
          updatedAt: now,
        };

        await this.database.installations.put(updated);
        await syncInstallationToWindTurbines(this.database, updated);

        if (existing.status !== 'validated' && updated.status === 'validated') {
          const snap = await createValidatedSnapshot(
            this.database,
            id,
            `Validación manual de instalación «${updated.name}»`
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
          summary: `Actualización de instalación «${updated.name}».`,
        });
      }
    );

    return updated;
  }

  async setValidationChecklistItemAcknowledged(
    id: string,
    checkKey: string,
    acknowledged: boolean,
    note?: string
  ): Promise<Installation> {
    this.database.assertWritable();
    const existing = await this.database.installations.get(id);
    if (!existing) {
      throw new Error('Instalación no encontrada.');
    }
    const nextAck = { ...(existing.acknowledgedValidationItems ?? {}) };
    if (acknowledged) {
      nextAck[checkKey] = {
        acknowledgedAt: nowIso(),
        ...(note && note.trim() ? { note: sanitizeText(note) } : {}),
      };
    } else {
      delete nextAck[checkKey];
    }
    const updated: Installation = {
      ...existing,
      acknowledgedValidationItems: nextAck,
    };
    await this.database.installations.put(updated);
    return updated;
  }

  async deleteCascade(id: string): Promise<void> {
    this.database.assertWritable();

    await this.database.transaction(
      'rw',
      [
        this.database.installations,
        this.database.groups,
        this.database.devices,
        this.database.windTurbines,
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
          turbinesSnap,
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
          this.database.windTurbines.where('installationId').equals(id).toArray(),
          this.database.interfaces.where('installationId').equals(id).toArray(),
          this.database.networks.where('installationId').equals(id).toArray(),
          this.database.ipAddresses.where('installationId').equals(id).toArray(),
          this.database.connections.where('installationId').equals(id).toArray(),
          this.database.diagrams.where('installationId').equals(id).toArray(),
          this.database.validationVersions.where('installationId').equals(id).toArray(),
          this.database.diagnosticSessions.where('installationId').equals(id).toArray(),
        ]);

        deletionUndoManager.push({
          label: `Instalación «${existing.name}» (${devicesSnap.length} eq., ${turbinesSnap.length} aeros)`,
          payload: {
            installations: [existing],
            groups: groupsSnap,
            devices: devicesSnap,
            windTurbines: turbinesSnap,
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
        await this.database.windTurbines.where('installationId').equals(id).delete();
        await this.database.interfaces.where('installationId').equals(id).delete();
        await this.database.networks.where('installationId').equals(id).delete();
        await this.database.ipAddresses.where('installationId').equals(id).delete();
        const crossConns = (await this.database.connections.toArray()).filter(
          (c) => c.installationId === id || c.targetInstallationId === id
        );
        if (crossConns.length > 0) {
          await this.database.connections.bulkDelete(crossConns.map((c) => c.id));
        }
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
          summary: `Eliminación en cascada de la instalación «${existing.name}».`,
        });
      }
    );
  }
  async findDuplicateByNameOrCode(
    name: string,
    code?: string,
    excludeId?: string
  ): Promise<Installation | undefined> {
    const normName = normalizeForSearch(name);
    const normCode = code ? normalizeForSearch(code) : '';
    const all = await this.database.installations.toArray();
    return all.find((inst) => {
      if (excludeId && inst.id === excludeId) return false;
      if (normName && normalizeForSearch(inst.name) === normName) return true;
      if (
        normCode &&
        inst.code &&
        normalizeForSearch(inst.code) === normCode
      ) {
        return true;
      }
      return false;
    });
  }

  /**
   * Sincroniza bidireccionalmente qué parques renovables evacúan en una Subestación (`SET`).
   */
  async setParksEvacuatingIntoSubstation(
    substationId: string,
    selectedParkIds: string[]
  ): Promise<void> {
    this.database.assertWritable();
    const wanted = new Set(selectedParkIds);
    const all = await this.database.installations.toArray();
    const now = nowIso();
    const updates: Installation[] = [];

    for (const inst of all) {
      if (inst.id === substationId || inst.type === 'substation') continue;
      if (wanted.has(inst.id) && inst.evacuationSubstationId !== substationId) {
        updates.push({
          ...inst,
          evacuationSubstationId: substationId,
          evacuationSubstationName: undefined,
          updatedAt: now,
        });
      } else if (
        !wanted.has(inst.id) &&
        inst.evacuationSubstationId === substationId
      ) {
        updates.push({
          ...inst,
          evacuationSubstationId: undefined,
          updatedAt: now,
        });
      }
    }

    if (updates.length > 0) {
      await this.database.installations.bulkPut(updates);
    }
  }
}

export const installationRepository = new InstallationRepository(db);
