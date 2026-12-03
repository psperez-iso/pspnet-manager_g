import { describe, expect, it } from 'vitest';
import {
  initializeDatabase,
  PSPnetDatabase,
  ReadOnlyDatabaseError,
} from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';
import { DashboardRepository } from '../../src/storage/repositories/dashboardRepository';
import { CURRENT_SCHEMA_VERSION } from '../../src/storage/version';

describe('IndexedDB, migración inicial v1 y persistencia entre sesiones', () => {
  it('inicializa esquema v1, reglas de color y persiste registros tras cerrar y reabrir la BD', async () => {
    const dbName = `test-persistence-${Date.now()}`;

    // 1. Primera sesión del navegador
    const dbSession1 = new PSPnetDatabase(dbName);
    const boot1 = await initializeDatabase(dbSession1);

    expect(boot1.readOnly).toBe(false);
    expect(boot1.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(boot1.settings.subnetColorRules).toHaveLength(3);
    expect(boot1.settings.subnetColorRules.map((r) => r.cidr)).toEqual([
      '192.168.0.0/16',
      '10.205.0.0/16',
      '10.61.0.0/16',
    ]);

    const instRepo1 = new InstallationRepository(dbSession1);
    const settingsRepo1 = new SettingsRepository(dbSession1);

    const { installation, primaryDiagram } = await instRepo1.create({
      name: 'PV Aljarafe',
      code: 'ALJ',
      type: 'pv',
      location: 'Sevilla',
      notes: 'Prueba de persistencia Fase 1',
    });

    await settingsRepo1.setTheme('light');

    expect(primaryDiagram.installationId).toBe(installation.id);
    expect(primaryDiagram.isPrimary).toBe(true);

    // Cerrar conexión (simula cerrar pestaña/navegador)
    dbSession1.close();

    // 2. Segunda sesión sobre el mismo origen IndexedDB
    const dbSession2 = new PSPnetDatabase(dbName);
    const boot2 = await initializeDatabase(dbSession2);

    expect(boot2.settings.theme).toBe('light');

    const instRepo2 = new InstallationRepository(dbSession2);
    const dashRepo2 = new DashboardRepository(dbSession2);
    const settingsRepo2 = new SettingsRepository(dbSession2);

    const persistedList = await instRepo2.listAll();
    expect(persistedList).toHaveLength(1);
    expect(persistedList[0].id).toBe(installation.id);
    expect(persistedList[0].name).toBe('PV Aljarafe');

    const metrics = await dashRepo2.getMetrics();
    expect(metrics.totalInstallations).toBe(1);
    expect(metrics.totalDiagrams).toBe(1);

    const migrations = await settingsRepo2.getMigrationHistory();
    expect(migrations).toHaveLength(2);
    expect(migrations[0].version).toBe(1);
    expect(migrations[1].version).toBe(2);

    dbSession2.close();
    await dbSession2.delete();
  });

  it('permite nombres repetidos de instalaciones asignando UUIDs distintos y soporta borrado cascada', async () => {
    const dbName = `test-duplicates-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const repo = new InstallationRepository(testDb);
    const first = await repo.create({ name: 'Parque Homónimo', type: 'wind' });
    const second = await repo.create({ name: 'Parque Homónimo', type: 'wind' });

    expect(first.installation.id).not.toBe(second.installation.id);

    const allBefore = await repo.listAll();
    expect(allBefore).toHaveLength(2);

    await repo.deleteCascade(first.installation.id);

    const allAfter = await repo.listAll();
    expect(allAfter).toHaveLength(1);
    expect(allAfter[0].id).toBe(second.installation.id);

    const remainingDiagrams = await testDb.diagrams.toArray();
    expect(remainingDiagrams).toHaveLength(1);
    expect(remainingDiagrams[0].installationId).toBe(second.installation.id);

    testDb.close();
    await testDb.delete();
  });

  it('protege en modo solo lectura si IndexedDB contiene un schemaVersion futuro desconocido', async () => {
    const dbName = `test-future-schema-${Date.now()}`;
    const seedDb = new PSPnetDatabase(dbName);
    await initializeDatabase(seedDb);

    const currentSettings = await seedDb.appSettings.get('global');
    await seedDb.appSettings.put({
      ...currentSettings!,
      schemaVersion: 99,
    });
    seedDb.close();

    const reopenedDb = new PSPnetDatabase(dbName);
    const boot = await initializeDatabase(reopenedDb);

    expect(boot.readOnly).toBe(true);
    expect(reopenedDb.isReadOnly()).toBe(true);

    const repo = new InstallationRepository(reopenedDb);
    await expect(
      repo.create({ name: 'Intento escritura', type: 'pv' })
    ).rejects.toThrow(ReadOnlyDatabaseError);

    reopenedDb.close();
    await reopenedDb.delete();
  });
});
