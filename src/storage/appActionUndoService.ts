import { db } from './db';
import { generateId, nowIso } from '../utils/id';
import { recordLocalEditInDeviceControl } from './multiDeviceControl';

export const MAX_ACTION_REVERT_STEPS = 12;

export interface AppRevertCheckpoint {
  id: string;
  label: string;
  createdAt: string;
  countsSummary: string;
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
  private undoStack: AppRevertCheckpoint[] = [];
  private redoStack: AppRevertCheckpoint[] = [];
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

  getUndoStack(): AppRevertCheckpoint[] {
    return [...this.undoStack];
  }

  getRedoStack(): AppRevertCheckpoint[] {
    return [...this.redoStack];
  }

  getLatestUndo(): AppRevertCheckpoint | null {
    return this.undoStack[0] ?? null;
  }

  getLatestRedo(): AppRevertCheckpoint | null {
    return this.redoStack[0] ?? null;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
  }

  private async buildCurrentSnapshot(label: string): Promise<AppRevertCheckpoint> {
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

    return {
      id: generateId(),
      label,
      createdAt: nowIso(),
      countsSummary: `${installations.length} instalaciones · ${devices.length} equipos · ${windTurbines.length} aeros · ${ipAddresses.length} IPs · ${connections.length} enlaces`,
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
  }

  private trimMemoryBudget(): void {
    let approxBytes =
      JSON.stringify(this.undoStack).length +
      JSON.stringify(this.redoStack).length;
    while (
      approxBytes > 6_000_000 &&
      (this.undoStack.length > 2 || this.redoStack.length > 1)
    ) {
      if (this.redoStack.length > 1) this.redoStack.pop();
      else this.undoStack.pop();
      approxBytes =
        JSON.stringify(this.undoStack).length +
        JSON.stringify(this.redoStack).length;
    }
  }

  async captureBeforeAction(label: string): Promise<void> {
    if (this.isRestoring || db.isReadOnly()) return;
    try {
      const entry = await this.buildCurrentSnapshot(label);
      this.undoStack = [entry, ...this.undoStack].slice(
        0,
        MAX_ACTION_REVERT_STEPS
      );
      // Cualquier acción nueva limpia la pila de rehacer/revertir
      this.redoStack = [];
      this.trimMemoryBudget();
      this.notify();
      if (!label.startsWith('Importación de copia')) {
        void recordLocalEditInDeviceControl(label);
      }
    } catch {
      // Ignorar fallos no críticos de captura
    }
  }

  private async applyCheckpointTables(
    target: AppRevertCheckpoint,
    logMessage: string
  ): Promise<void> {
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
          summary: logMessage,
        });
      }
    );
  }

  /** Deshace el último cambio guardando el estado posterior en `redoStack` para poder revertir el deshacer. */
  async undoLatest(): Promise<AppRevertCheckpoint | null> {
    const target = this.undoStack[0];
    if (!target) return null;
    db.assertWritable();

    this.isRestoring = true;
    try {
      const stateBeforeUndo = await this.buildCurrentSnapshot(target.label);
      await this.applyCheckpointTables(
        target,
        `Deshecho cambio: «${target.label}».`
      );
      this.undoStack = this.undoStack.slice(1);
      this.redoStack = [stateBeforeUndo, ...this.redoStack].slice(
        0,
        MAX_ACTION_REVERT_STEPS
      );
      this.trimMemoryBudget();
      this.notify();
      return target;
    } finally {
      this.isRestoring = false;
    }
  }

  /** Revierte (rehace) el último cambio que se había deshecho. */
  async redoLatest(): Promise<AppRevertCheckpoint | null> {
    const target = this.redoStack[0];
    if (!target) return null;
    db.assertWritable();

    this.isRestoring = true;
    try {
      const stateBeforeRedo = await this.buildCurrentSnapshot(target.label);
      await this.applyCheckpointTables(
        target,
        `Revertido cambio deshecho: «${target.label}».`
      );
      this.redoStack = this.redoStack.slice(1);
      this.undoStack = [stateBeforeRedo, ...this.undoStack].slice(
        0,
        MAX_ACTION_REVERT_STEPS
      );
      this.trimMemoryBudget();
      this.notify();
      return target;
    } finally {
      this.isRestoring = false;
    }
  }
}

export const appActionUndoService = new AppActionUndoService();
