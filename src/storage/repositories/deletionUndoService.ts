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
} from '../../domain/models/entities';
import { generateId, nowIso } from '../../utils/id';
import { db, type PSPnetDatabase } from '../db';

export interface ReversibleDeletionEntry {
  id: string;
  label: string;
  deletedAt: string;
  payload: {
    installations?: Installation[];
    groups?: Group[];
    devices?: Device[];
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
  private listeners = new Set<Listener>();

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
    this.stack = [full, ...this.stack].slice(0, 15);
    this.notify();
    return full;
  }

  getLatest(): ReversibleDeletionEntry | null {
    return this.stack[0] ?? null;
  }

  clear(): void {
    this.stack = [];
    this.notify();
  }

  async undoLatest(database: PSPnetDatabase = db): Promise<ReversibleDeletionEntry | null> {
    const entry = this.stack[0];
    if (!entry) return null;
    database.assertWritable();

    await database.transaction(
      'rw',
      [
        database.installations,
        database.groups,
        database.devices,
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

    this.stack = this.stack.slice(1);
    this.notify();
    return entry;
  }
}

export const deletionUndoManager = new DeletionUndoManager();
