import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';
import {
  BUILTIN_ICON_KEYS,
  SELECTABLE_DEVICE_ROLES,
} from '../../src/domain/models/catalogs';
import { compareSnapshotJsonWithLocalDb } from '../../src/storage/localFolderSync';

describe('Fase 4 Fix v4 — UCS/RTU/PLC independientes, duplicado masivo, cuadros contraídos, Ajustar y Sync JSON', () => {
  it('incluye roles separados UCS/RTU/PLC, >30 iconos renovables/redes y personalización de nombre y color de rol', async () => {
    expect(SELECTABLE_DEVICE_ROLES).toContain('ucs');
    expect(SELECTABLE_DEVICE_ROLES).toContain('rtu');
    expect(SELECTABLE_DEVICE_ROLES).toContain('plc');
    expect(SELECTABLE_DEVICE_ROLES).toContain('tracker');
    expect(BUILTIN_ICON_KEYS.length).toBeGreaterThanOrEqual(30);
    expect(BUILTIN_ICON_KEYS).toContain('wind_turbine');
    expect(BUILTIN_ICON_KEYS).toContain('solar_panel');
    expect(BUILTIN_ICON_KEYS).toContain('hydro_dam');
    expect(BUILTIN_ICON_KEYS).toContain('substation_set');
    expect(BUILTIN_ICON_KEYS).toContain('bess_battery');

    const dbName = `test-4fix-v4-roles-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);
    const settingsRepo = new SettingsRepository(testDb);

    const updated = await settingsRepo.updatePreferences({
      roleCustomLabels: { ucs: 'UCS Subestación 220kV' },
      roleTextColors: { ucs: '#22c55e' },
    });
    expect(updated.roleCustomLabels?.ucs).toBe('UCS Subestación 220kV');
    expect(updated.roleTextColors?.ucs).toBe('#22c55e');

    testDb.close();
    await testDb.delete();
  });

  it('duplica N dispositivos de una vez, los combina en un cuadro contraído Trackers con 1 línea al Switch y auto-expande armarios', async () => {
    const dbName = `test-4fix-v4-cluster-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'PV Solar Sur',
      type: 'pv',
    });

    const cab = await grpRepo.create({
      installationId: installation.id,
      name: 'Cuadro PB1',
      type: 'tracker_pb',
    });

    const sw = await devRepo.create({
      installationId: installation.id,
      groupId: cab.id,
      name: 'Switch PB1',
      role: 'switch',
    });

    const tracker1 = await devRepo.create({
      installationId: installation.id,
      groupId: cab.id,
      name: 'Tracker 1',
      role: 'tracker',
    });

    // Crear 9 copias adicionales de golpe -> Tracker 2 .. Tracker 10
    const clones = await devRepo.duplicateMany(tracker1.id, 9, true);
    expect(clones).toHaveLength(9);
    expect(clones[0].name).toBe('Tracker 2');
    expect(clones[8].name).toBe('Tracker 10');

    // Combinar los 10 Trackers en un único cuadro contraído «Trackers» unido al Switch PB1
    const allTrackerIds = [tracker1.id, ...clones.map((c) => c.id)];
    const clusterBox = await devRepo.combineDevicesIntoCluster({
      installationId: installation.id,
      deviceIds: allTrackerIds,
      clusterName: 'Trackers',
      connectToPeerDeviceId: sw.id,
    });
    expect(clusterBox.role).toBe('device_cluster');

    const conns = await testDb.connections
      .where('installationId')
      .equals(installation.id)
      .toArray();
    expect(conns).toHaveLength(1);
    expect(conns[0].targetDeviceId).toBe(clusterBox.id);

    // Mover un dispositivo lejos dentro del armario auto-expande el cuadro del armario para contenerlo
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [
        { entityId: cab.id, entityKind: 'group', x: 100, y: 100, width: 320, height: 220 },
        { entityId: sw.id, entityKind: 'device', x: 650, y: 480 },
      ],
      'with_cabinets'
    );

    const expandedDiag = await diagRepo.getOrCreatePrimaryDiagram(installation.id);
    const cabBox = expandedDiag.nodeLayouts[cab.id];
    expect(cabBox.x + (cabBox.width ?? 0)).toBeGreaterThan(650);
    expect(cabBox.y + (cabBox.height ?? 0)).toBeGreaterThan(480);

    // Probar botón «Ajustar» (endereza alineaciones cercanas)
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [
        { entityId: sw.id, entityKind: 'device', x: 400, y: 300, width: 480 },
        { entityId: clusterBox.id, entityKind: 'device', x: 530, y: 520, width: 245 },
      ],
      'without_cabinets'
    );
    const snapped = await diagRepo.runSnapAlignAdjustment(
      primaryDiagram.id,
      'without_cabinets'
    );
    // El centro de clusterBox (x + 245/2) se alinea con el centro de sw (400 + 480/2 = 640 -> x ≈ 518)
    expect(Math.abs(snapped.nodeLayoutsNoCabinets![clusterBox.id].x + 122.5 - 640)).toBeLessThan(5);

    // Descombinar devuelve los 10 Trackers a equipos independientes
    const released = await devRepo.uncombineCluster(clusterBox.id);
    expect(released).toBe(10);

    testDb.close();
    await testDb.delete();
  });

  it('compara la fecha exportedAt de un fichero JSON frente a la base local para avisar si el JSON es más reciente', async () => {
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const sampleJson = JSON.stringify({
      format: 'pspnet-manager-backup',
      formatVersion: 1,
      schemaVersion: 1,
      appVersion: '0.4.4',
      exportedAt: futureIso,
      data: {
        installations: [{ id: 'i1' }],
        devices: [{ id: 'd1' }, { id: 'd2' }],
        ipAddresses: [{ id: 'ip1' }],
      },
    });

    const cmp = await compareSnapshotJsonWithLocalDb(
      'PSPnet_Backup_Reciente.json',
      sampleJson
    );
    expect(cmp.status).toBe('file_is_newer');
    expect(cmp.fileCounts).toEqual({ installations: 1, devices: 2, ips: 1, turbines: 0 });
  });
});
