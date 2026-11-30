import type { Transaction } from 'dexie';

export interface SchemaMigrationDefinition {
  version: number;
  description: string;
  stores: Record<string, string | null>;
  upgradeIndexedDb?: (tx: Transaction) => Promise<void> | void;
  migrateBackupPayload?: (payloadData: Record<string, unknown>) => Record<string, unknown>;
}
