import { db } from './db';
import { generateId, nowIso } from '../utils/id';

export const MAX_ACTION_REVERT_STEPS = 12;

export interface AppRevertCheckpoint {
  id: string;
  label: string;
  createdAt: string;
  tables: {
    installations: unknown[];
    groups: unknown[];
    devices: unknown[];
    windTurbines: unknown[];
    interfaces: unknown[];
    networks: unknown[];
    ipAddresses: unknown[];
    connections: unknown[];
    diagrams: unknown[];
  };
}

type Listener = () => void;

class AppActionUndoService {
  private stack: AppRevertCheckpoint[] = [];
  private listeners = new Set<Listener>();
  private isRestoring = false;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  getStack(): AppRevertCheckpoint[] {
    return [...this.stack];
  }

  getLatest(): AppRevertCheckpoint | null {
    return this.stack[0] ?? null;
  }

  clear(): void {
    this.stack = [];
    this.notify();
  }

  /**
   * Captura de forma ligera y acotada en memoria (máx. 12 estados y límite de ~6 MB en RAM)
   * el estado previo antes de aplicar cualquier cambio para poder revertirlo desde cualquier pantalla.
   */
  async captureBeforeAction(label: string): Promise<void> {
    if (this.isRestoring || db.isReadOnly()) return;
    try {
      const [
        installations,
        groups,
        devices,
        windTurbines,
        interfaces,
        networks,
        ipAddresses,
        connections,
        diagrams,
      ] = await Promise.all([
        db.installations.toArray(),
        db.groups.toArray(),
        db.devices.toArray(),
        db.windTurbines.toArray(),
        db.interfaces.toArray(),
        db.networks.toArray(),
        db.ipAddresses.toArray(),
        db.connections.toArray(),
        db.diagrams.toArray(),
      ]);

      const entry: AppRevertCheckpoint = {
        id: generateId(),
        label,
        createdAt: nowIso(),
        tables: {
          installations,
          groups,
          devices,
          windTurbines,
          interfaces,
          networks,
          ipAddresses,
          connections,
          diagrams,
        },
      };

      this.stack = [entry, ...this.stack].slice(0, MAX_ACTION_REVERT_STEPS);

      // Control estricto de memoria para no saturar jamás recursos con instalaciones grandes
      let approxBytes = JSON.stringify(this.stack).length;
      while (approxBytes > 6_000_000 && this.stack.length > 2) {
        this.stack.pop();
        approxBytes = JSON.stringify(this.stack).length;
      }

      this.notify();
    } catch {
      // Ignorar fallos no críticos de captura
    }
  }

  async revertById(id: string): Promise<AppRevertCheckpoint | null> {
    const target = this.stack.find((s) => s.id === id);
    if (!target) return null;
    db.assertWritable();

    this.isRestoring = true;
    try {
      await db.transaction(
        'rw',
        [
          db.installations,
          db.groups,
          db.devices,
          db.windTurbines,
          db.interfaces,
          db.networks,
          db.ipAddresses,
          db.connections,
          db.diagrams,
          db.changeLogs,
        ],
        async () => {
          await Promise.all([
            db.installations.clear(),
            db.groups.clear(),
            db.devices.clear(),
            db.windTurbines.clear(),
            db.interfaces.clear(),
            db.networks.clear(),
            db.ipAddresses.clear(),
            db.connections.clear(),
            db.diagrams.clear(),
          ]);

          const t = target.tables;
          if (t.installations.length) await db.installations.bulkAdd(t.installations as never[]);
          if (t.groups.length) await db.groups.bulkAdd(t.groups as never[]);
          if (t.devices.length) await db.devices.bulkAdd(t.devices as never[]);
          if (t.windTurbines.length) await db.windTurbines.bulkAdd(t.windTurbines as never[]);
          if (t.interfaces.length) await db.interfaces.bulkAdd(t.interfaces as never[]);
          if (t.networks.length) await db.networks.bulkAdd(t.networks as never[]);
          if (t.ipAddresses.length) await db.ipAddresses.bulkAdd(t.ipAddresses as never[]);
          if (t.connections.length) await db.connections.bulkAdd(t.connections as never[]);
          if (t.diagrams.length) await db.diagrams.bulkAdd(t.diagrams as never[]);

          await db.changeLogs.add({
            id: generateId(),
            timestamp: nowIso(),
            operation: 'restore',
            entityType: 'system',
            entityId: target.id,
            summary: `Revertido cambio: «${target.label}».`,
          });
        }
      );

      const idx = this.stack.findIndex((s) => s.id === id);
      this.stack = idx >= 0 ? this.stack.slice(idx + 1) : [];
      this.notify();
      return target;
    } finally {
      this.isRestoring = false;
    }
  }

  async revertLatest(): Promise<AppRevertCheckpoint | null> {
    const first = this.stack[0];
    if (!first) return null;
    return this.revertById(first.id);
  }
}

export const appActionUndoService = new AppActionUndoService();
