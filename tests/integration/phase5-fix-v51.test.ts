import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import {
  DiagramRepository,
  getDiagramModeLayerFlags,
  getDiagramModeNodeLayouts,
} from '../../src/storage/repositories/diagramRepository';
import { WindTurbineRepository } from '../../src/storage/repositories/windTurbineRepository';
import { DashboardRepository } from '../../src/storage/repositories/dashboardRepository';
import {
  BUILTIN_ICON_KEYS,
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  WIND_TECHNOLOGISTS,
} from '../../src/domain/models/catalogs';
import {
  getSlotRangeForVlanZone,
  isHandleCompatibleWithVlanSlotRange,
  SLOT_RATIOS,
} from '../../src/domain/topology/topologyEngine';

describe('Fase 5 Fix (v0.5.1) — Sincronización bidireccional Aeros, 3 modos independientes con bloqueo, Switch Multi-VLAN sin divisoria y SET/FV', () => {
  it('verifica catálogos actualizados (Gamesa sin Siemens Gamesa, Alstom/Ecotecnia, tecnólogos de fauna e iconos de ave y murciélago)', () => {
    expect(WIND_TECHNOLOGISTS).toContain('Gamesa');
    expect(WIND_TECHNOLOGISTS).toContain('Alstom');
    expect(WIND_TECHNOLOGISTS).toContain('Ecotecnia');
    expect(WIND_TECHNOLOGISTS).not.toContain('Siemens Gamesa');

    expect(DEFAULT_AVIFAUNA_TECHNOLOGISTS).toContain('Biodiv');
    expect(DEFAULT_AVIFAUNA_TECHNOLOGISTS).toContain('DTBird');
    expect(DEFAULT_AVIFAUNA_TECHNOLOGISTS).toContain('3D Observer');

    expect(BUILTIN_ICON_KEYS).toContain('bird_avifauna');
    expect(BUILTIN_ICON_KEYS).toContain('bat_chiroptera');
    expect(BUILTIN_ICON_KEYS).toContain('substation_set');

    // En un Switch bicolor (2 VLANs), los rangos [0, 2] y [4, 6] excluyen estrictamente la ranura 3 (50% divisoria)
    const leftZone = getSlotRangeForVlanZone(0, 2);
    const rightZone = getSlotRangeForVlanZone(1, 2);
    expect(leftZone).toEqual([0, 2]);
    expect(rightZone).toEqual([4, 6]);
    for (let s = leftZone[0]; s <= leftZone[1]; s += 1) {
      expect(SLOT_RATIOS[s]).toBeLessThan(0.5);
    }
    for (let s = rightZone[0]; s <= rightZone[1]; s += 1) {
      expect(SLOT_RATIOS[s]).toBeGreaterThan(0.5);
    }
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-3', leftZone)).toBe(false);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-3', rightZone)).toBe(false);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-2', leftZone)).toBe(true);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-6', leftZone)).toBe(false);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-left-2', rightZone)).toBe(false);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-right-2', rightZone)).toBe(true);
  });

  it('sincroniza bidireccionalmente Instalaciones <-> Aerogeneradores, SET de evacuación y resumen Fotovoltaico en Dashboard', async () => {
    const dbName = `test-phase5fix-sync-turbines-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);
    const dashRepo = new DashboardRepository(testDb);

    // 1) SET de Cabecera independiente
    const { installation: setHeader } = await instRepo.create({
      name: 'SET Colectora 220kV',
      type: 'substation',
      isHeaderSubstation: true,
    });
    expect(setHeader.isHeaderSubstation).toBe(true);

    // 2) Parque Eólico con 8 aeros, 3 en Avifauna Auto, 2 en Avifauna Manual y Quirópteros en AE01, AE02 -> debe crear automáticamente AE01..AE08 en windTurbines!
    const { installation: windPark } = await instRepo.create({
      name: 'PE Sierra Norte',
      type: 'wind',
      evacuationSubstationId: setHeader.id,
      nominalPowerMw: 24,
      turbineCount: 8,
      turbineTechnologists: ['Gamesa'],
      avifaunaConfig: {
        enabled: true,
        autoTurbinesList: 'AE01, AE02, AE03',
        manualTurbinesList: 'AE04, AE05',
      },
      chiropteraConfig: {
        enabled: true,
        allTurbinesAuto: false,
        autoTurbinesList: 'AE01, AE02',
      },
    });

    const syncedTurbines = await wtRepo.listByInstallation(windPark.id);
    expect(syncedTurbines).toHaveLength(8);
    expect(syncedTurbines[0].turbineNumber).toBe('AE01');
    expect(syncedTurbines[0].avifaunaMode).toBe('auto');
    expect(syncedTurbines[0].hasChiroptera).toBe(true);
    expect(syncedTurbines[3].avifaunaMode).toBe('manual');

    // Añadir AE09 desde la pestaña Aerogeneradores con tecnólogo de dispositivo Avifauna (DTBird) -> actualiza el parque a 9 aeros!
    await wtRepo.create({
      installationId: windPark.id,
      turbineNumber: 'AE09',
      technologist: 'Vestas',
      avifaunaMode: 'auto',
      hasChiroptera: false,
      faunaTechnologist: 'DTBird',
    });

    const refreshedPark = await instRepo.getById(windPark.id);
    expect(refreshedPark?.turbineCount).toBe(9);
    expect(refreshedPark?.turbineTechnologists).toContain('Vestas');

    // 3) Planta Fotovoltaica con CTs, Inversores, StringBox, Trackers y Paneles
    await instRepo.create({
      name: 'PFV Sol Sur',
      type: 'pv',
      evacuationSubstationId: setHeader.id,
      pvConfig: {
        ctCount: 4,
        invertersCount: 8,
        stringBoxesCount: 32,
        trackersCount: 180,
        solarPanelsCount: 12000,
      },
    });

    const metrics = await dashRepo.getMetrics();
    expect(metrics.totalWindTurbines).toBe(9);
    expect(metrics.avifaunaTurbinesCount).toBe(6); // 4 auto + 2 manual
    expect(metrics.chiropteraTurbinesCount).toBe(2);
    expect(metrics.pvTotals.cts).toBe(4);
    expect(metrics.pvTotals.trackers).toBe(180);

    testDb.close();
    await testDb.delete();
  });

  it('mantiene independientes los 3 modos de esquema, soporta bloqueo por validación y centra armarios compactos', async () => {
    const dbName = `test-phase5fix-diagrams-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'PE Esquemas Independientes',
      type: 'wind',
    });

    const telecoCab = await grpRepo.create({
      installationId: installation.id,
      name: 'Armario Teleco',
      type: 'cabinet',
    });

    const rtr = await devRepo.create({
      installationId: installation.id,
      groupId: telecoCab.id,
      name: 'Router',
      role: 'router',
    });
    const nport = await devRepo.create({
      installationId: installation.id,
      groupId: telecoCab.id,
      name: 'Nport',
      role: 'nport_gateway',
    });

    // 1) Activar showDeviceNames en modo `simple` NO cambia a `without_cabinets` ni altera `with_cabinets`
    await diagRepo.setViewMode(primaryDiagram.id, 'simple');
    const afterSimpleFlags = await diagRepo.updateLayerFlags(
      primaryDiagram.id,
      { showDeviceNames: true },
      'simple'
    );
    expect(afterSimpleFlags.viewMode).toBe('simple');
    expect(getDiagramModeLayerFlags(afterSimpleFlags, 'simple').showDeviceNames).toBe(true);
    expect(getDiagramModeLayerFlags(afterSimpleFlags, 'simple').showDeviceIps).toBe(false);
    expect(getDiagramModeLayerFlags(afterSimpleFlags, 'without_cabinets').showDeviceIps).toBe(true);

    // 2) Compactar y centrar dispositivos muy separados dentro de Armario Teleco
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [
        { entityId: telecoCab.id, entityKind: 'group', x: 100, y: 100, width: 650, height: 620, manualSize: true },
        { entityId: rtr.id, entityKind: 'device', x: 140, y: 180 },
        { entityId: nport.id, entityKind: 'device', x: 320, y: 520 },
      ],
      'with_cabinets'
    );

    const compacted = await diagRepo.runSnapAlignAdjustment(
      primaryDiagram.id,
      'with_cabinets',
      true
    );
    const cabLayout = getDiagramModeNodeLayouts(compacted, 'with_cabinets')[telecoCab.id];
    const rtrLayout = getDiagramModeNodeLayouts(compacted, 'with_cabinets')[rtr.id];
    const npLayout = getDiagramModeNodeLayouts(compacted, 'with_cabinets')[nport.id];
    expect(cabLayout.width!).toBeLessThan(350);
    expect(cabLayout.height!).toBeLessThan(430);
    // Centrados en la misma vertical X dentro del armario
    expect(Math.abs(rtrLayout.x - npLayout.x)).toBeLessThanOrEqual(2);

    // 3) Validar y bloquear `without_cabinets`: impide mover nodos y coloca equipos nuevos abajo en `unconfiguredInLockedModes`
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: rtr.id, entityKind: 'device', x: 300, y: 250 }],
      'without_cabinets'
    );
    await diagRepo.setModeValidationLock(primaryDiagram.id, 'without_cabinets', true);

    // Intento de mover estando bloqueado -> mantiene x=300, y=250
    const blockedMove = await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: rtr.id, entityKind: 'device', x: 800, y: 800 }],
      'without_cabinets'
    );
    expect(getDiagramModeNodeLayouts(blockedMove, 'without_cabinets')[rtr.id].x).toBe(300);

    // Crear un dispositivo nuevo mientras `without_cabinets` está bloqueado -> va abajo y queda registrado en `unconfiguredInLockedModes`
    const lateDev = await devRepo.create({
      installationId: installation.id,
      name: 'Equipo Nuevo Tras Bloqueo',
      role: 'meter',
    });

    const diagAfterNew = await diagRepo.getOrCreatePrimaryDiagram(installation.id);
    expect(diagAfterNew.unconfiguredInLockedModes?.without_cabinets).toContain(lateDev.id);
    expect(
      getDiagramModeNodeLayouts(diagAfterNew, 'without_cabinets')[lateDev.id].y
    ).toBeGreaterThan(500);

    testDb.close();
    await testDb.delete();
  });
});
