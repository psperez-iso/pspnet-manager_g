import type Dexie from 'dexie';
import type { SchemaMigrationDefinition } from './types';
import { migrationV1Initial } from './v1_initial';
import { migrationV2Phase5 } from './v2_phase5_turbines_and_import';

export const SCHEMA_MIGRATIONS: SchemaMigrationDefinition[] = [
  migrationV1Initial,
  migrationV2Phase5,
];

export function registerDexieMigrations(db: Dexie): void {
  for (const migration of SCHEMA_MIGRATIONS) {
    const versionBuilder = db.version(migration.version).stores(migration.stores);
    if (migration.upgradeIndexedDb) {
      versionBuilder.upgrade(migration.upgradeIndexedDb);
    }
  }
}
