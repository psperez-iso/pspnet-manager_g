import type Dexie from 'dexie';
import type { SchemaMigrationDefinition } from './types';
import { migrationV1Initial } from './v1_initial';

export const SCHEMA_MIGRATIONS: SchemaMigrationDefinition[] = [
  migrationV1Initial,
];

/**
 * Registra de forma declarativa todas las versiones de esquema en una instancia de Dexie.
 * Las futuras migraciones (v2, v3...) se añadirán a SCHEMA_MIGRATIONS sin destruir datos previos.
 */
export function registerDexieMigrations(db: Dexie): void {
  for (const migration of SCHEMA_MIGRATIONS) {
    const versionBuilder = db.version(migration.version).stores(migration.stores);
    if (migration.upgradeIndexedDb) {
      versionBuilder.upgrade(migration.upgradeIndexedDb);
    }
  }
}
