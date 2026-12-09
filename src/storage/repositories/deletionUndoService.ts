import type {
  Connection,
  Device,
  Diagram,
  DiagnosticSession,
  Group,
  Installation,
  IpAddress,
  Network,
  NetworkInterface,
  ValidationVersion,
  WindTurbine,
} from '../../domain/models/entities';
import { generateId, nowIso } from '../../utils/id';
import {
  normalizeTurbineUniqueKey,
  syncWindTurbinesToInstallation,
} from './windFarmSyncHelper';
import { db, type PSPnetDatabase } from '../db';

export const MAX_UNDO_HISTORY_ITEMS = 15;
const UNDO_STORAGE_KEY = 'pspnet-bounded-undo-stack-v1';

export interface ReversibleDeletionEntry {
  id: string;
  label: string;
  deletedAt: string;
  payload: {
    installations?: Installation[];
    groups?: Group[];
    devices?: Device[];
    windTurbines?: WindTurbine[];
    interfaces?: NetworkInterface[];
    networks?: Network[];
    ipAddresses?: IpAddress[];
    connections?: Connection[];
    diagrams?: Diagram[];
    validationVersions?: ValidationVersion[];
    diagnosticSessions?: DiagnosticSession[];
  };
}

type Listener = () => void;

class DeletionUndoManager {
  private stack: ReversibleDeletionEntry[] = [];
  private activeToastId: string | null = null;
  private listeners = new Set<Listener>();

  constructor() {
    this.hydrateFromStorage();
  }

  private hydrateFromStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(UNDO_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.stack = parsed.slice(0, MAX_UNDO_HISTORY_ITEMS);
      }
    } catch {
      this.stack = [];
    }
  }

  private persistToStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      while (this.stack.length > MAX_UNDO_HISTORY_ITEMS) {
        this.stack.pop();
      }
      const json = JSON.stringify(this.stack);
      // Protección anti-saturación: si supera ~1.8 MB, recortar las entradas más antiguas
      if (json.length > 1_800_000 && this.stack.length > 3) {
        this.stack = this.stack.slice(0, Math.max(3, this.stack.length - 3));
        window.localStorage.setItem(UNDO_STORAGE_KEY, JSON.stringify(this.stack));
      } else {
        window.localStorage.setItem(UNDO_STORAGE_KEY, json);
      }
    } catch {
      // Si la cuota de localStorage estuviera llena, conservar en memoria las 5 más recientes
      this.stack = this.stack.slice(0, 5);
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn();
    }
  }

  push(entry: Omit<ReversibleDeletionEntry, 'id' | 'deletedAt'>): ReversibleDeletionEntry {
    const full: ReversibleDeletionEntry = {
      id: generateId(),
      deletedAt: nowIso(),
      ...entry,
    };
    this.stack = [full, ...this.stack].slice(0, MAX_UNDO_HISTORY_ITEMS);
    this.activeToastId = full.id;
    this.persistToStorage();
    this.notify();
    return full;
  }

  getLatest(): ReversibleDeletionEntry | null {
    return this.stack[0] ?? null;
  }

  getActiveToastEntry(): ReversibleDeletionEntry | null {
    if (!this.activeToastId) return null;
    return this.stack.find((e) => e.id === this.activeToastId) ?? null;
  }

  dismissToastOnly(): void {
    this.activeToastId = null;
    this.notify();
  }

  getAll(): ReversibleDeletionEntry[] {
    return [...this.stack];
  }

  removeEntryById(id: string): void {
    this.stack = this.stack.filter((e) => e.id !== id);
    if (this.activeToastId === id) {
      this.activeToastId = null;
    }
    this.persistToStorage();
    this.notify();
  }

  clear(): void {
    this.stack = [];
    this.activeToastId = null;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(UNDO_STORAGE_KEY);
      } catch {
        // Ignorado
      }
    }
    this.notify();
  }

  async undoById(
    id: string,
    database: PSPnetDatabase = db
  ): Promise<ReversibleDeletionEntry | null> {
    const entry = this.stack.find((e) => e.id === id);
    if (!entry) return null;
    database.assertWritable();

    await database.transaction(
      'rw',
      [
        database.installations,
        database.groups,
        database.devices,
        database.windTurbines,
        database.interfaces,
        database.networks,
        database.ipAddresses,
        database.connections,
        database.diagrams,
        database.validationVersions,
        database.diagnosticSessions,
        database.changeLogs,
      ],
      async () => {
        const { payload } = entry;
        if (payload.installations?.length) {
          await database.installations.bulkPut(payload.installations);
        }
        if (payload.groups?.length) {
          await database.groups.bulkPut(payload.groups);
        }
        if (payload.devices?.length) {
          await database.devices.bulkPut(payload.devices);
        }
        if (payload.windTurbines?.length) {
          const affectedParkIds = Array.from(
            new Set(payload.windTurbines.map((t) => t.installationId))
          );
          const currentInParks = await database.windTurbines
            .where('installationId')
            .anyOf(affectedParkIds)
            .toArray();

          for (const tbToRestore of payload.windTurbines) {
            const restoreKey = normalizeTurbineUniqueKey(
              tbToRestore.turbineNumber
            );
            const collision = currentInParks.find(
              (cur) =>
                cur.installationId === tbToRestore.installationId &&
                cur.id !== tbToRestore.id &&
                normalizeTurbineUniqueKey(cur.turbineNumber) === restoreKey
            );
            if (collision) {
              throw new Error(
                `No se puede deshacer el borrado de «${tbToRestore.turbineNumber}» porque ya existe en el parque otro aerogenerador creado manualmente con ese mismo número (${collision.turbineNumber}).`
              );
            }
          }

          await database.windTurbines.bulkPut(payload.windTurbines);
          for (const pId of affectedParkIds) {
            await syncWindTurbinesToInstallation(database, pId);
          }
        }
        if (payload.networks?.length) {
          await database.networks.bulkPut(payload.networks);
        }
        if (payload.interfaces?.length) {
          await database.interfaces.bulkPut(payload.interfaces);
        }
        if (payload.ipAddresses?.length) {
          await database.ipAddresses.bulkPut(payload.ipAddresses);
        }
        if (payload.connections?.length) {
          await database.connections.bulkPut(payload.connections);
        }
        if (payload.diagrams?.length) {
          await database.diagrams.bulkPut(payload.diagrams);
        }
        if (payload.validationVersions?.length) {
          await database.validationVersions.bulkPut(payload.validationVersions);
        }
        if (payload.diagnosticSessions?.length) {
          await database.diagnosticSessions.bulkPut(payload.diagnosticSessions);
        }

        await database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          operation: 'restore',
          entityType: 'system',
          entityId: entry.id,
          summary: `Deshecho borrado: «${entry.label}».`,
        });
      }
    );

    this.stack = this.stack.filter((e) => e.id !== id);
    if (this.activeToastId === id) {
      this.activeToastId = null;
    }
    this.persistToStorage();
    this.notify();
    return entry;
  }

  async undoLatest(database: PSPnetDatabase = db): Promise<ReversibleDeletionEntry | null> {
    const first = this.stack[0];
    if (!first) return null;
    return this.undoById(first.id, database);
  }
}

export const deletionUndoManager = new DeletionUndoManager();
