import * as XLSX from 'xlsx';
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
import { parseWorkbookBuffer } from '../../src/features/imports/excelImportService';
import {
  BUILTIN_ICON_KEYS,
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  REALISTIC_ICON_KEYS,
  WIND_TECHNOLOGISTS,
} from '../../src/domain/models/catalogs';
import {
  computeLowBendObstacleFreePath,
  getSlotRangeForVlanZone,
  isHandleCompatibleWithVlanSlotRange,
  MULTI_VLAN_SLOT_RATIOS,
} from '../../src/domain/topology/topologyEngine';
import { computeFirstFreeTurbineCode } from '../../src/storage/repositories/windFarmSyncHelper';

describe('Fase 5 Fix (v0.5.2) — Aeros únicos y primer hueco libre, SET bidireccional, 8 puntos Multi-VLAN sin divisoria, Iconos Realistas, Manual Excel y Bloqueo persistente', () => {
  it('verifica 8 puntos simétricos en Switch Multi-VLAN sin caer en el 50% divisorio y catálogo de iconos realistas', () => {
    expect(WIND_TECHNOLOGISTS).toContain('Gamesa');
    expect(WIND_TECHNOLOGISTS).toContain('Alstom');
    expect(WIND_TECHNOLOGISTS).toContain('Ecotecnia');
    expect(WIND_TECHNOLOGISTS).not.toContain('Siemens Gamesa');

    expect(DEFAULT_AVIFAUNA_TECHNOLOGISTS).toContain('Biodiv');
    expect(REALISTIC_ICON_KEYS).toContain('real_firewall_brick');
    expect(REALISTIC_ICON_KEYS).toContain('real_switch_rack');
    expect(BUILTIN_ICON_KEYS).toContain('bird_avifauna');
    expect(BUILTIN_ICON_KEYS).toContain('bat_chiroptera');
    expect(BUILTIN_ICON_KEYS).toContain('substation_set');

    // 8 ranuras Multi-VLAN: [0, 3] izquierda (< 0.5) y [4, 7] derecha (> 0.5), CERO puntos en el 50%
    expect(MULTI_VLAN_SLOT_RATIOS).toHaveLength(8);
    for (const r of MULTI_VLAN_SLOT_RATIOS) {
      expect(Math.abs(r - 0.5)).toBeGreaterThan(0.05);
    }

    const leftZone = getSlotRangeForVlanZone(0, 2);
    const rightZone = getSlotRangeForVlanZone(1, 2);
    expect(leftZone).toEqual([0, 3]);
    expect(rightZone).toEqual([4, 7]);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-3', leftZone)).toBe(true);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-4', leftZone)).toBe(false);
    expect(isHandleCompatibleWithVlanSlotRange('perim-out-bottom-7', rightZone)).toBe(true);

    // Enrutado vertical jamás cruza por detrás del propio Switch cuando el Firewall está arriba a la derecha
    const pathRes = computeLowBendObstacleFreePath({
      sourceX: 420,
      sourceY: 480,
      targetX: 980,
      targetY: 420,
      sourceSide: 'top',
      targetSide: 'bottom',
      laneOffset: 42,
      obstacles: [{ id: 'core::sw', x: 316, y: 496, width: 588, height: 56 }],
    });
    expect(pathRes.svgPath).toContain('M 420 480');
    // Ningún punto Y del camino baja por debajo de 480 (interior del Switch)
    const nums = pathRes.svgPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const yCoords = nums.filter((_, idx) => idx % 2 === 1);
    for (const y of yCoords) {
      expect(y).toBeLessThanOrEqual(480);
    }
  });

  it('impide duplicar nº de aero, detecta el primer hueco libre (AE05 antes de AE11), separa tecnólogos de fauna e ignora la pestaña Leyenda_y_Manual en Excel', async () => {
    // Cálculo del primer hueco libre: del 1 al 10 faltando el 5 -> devuelve AE05, y luego AE11
    const existing9 = ['AE01', 'AE02', 'AE03', 'AE04', 'AE06', 'AE07', 'AE08', 'AE09', 'AE10'];
    expect(computeFirstFreeTurbineCode(existing9, 10)).toBe('AE05');
    expect(computeFirstFreeTurbineCode([...existing9, 'AE05'], 10)).toBe('AE11');

    // Ignorar segunda pestaña informativa Leyenda_y_Manual al importar Excel
    const wb = XLSX.utils.book_new();
    const wsData = XLSX.utils.json_to_sheet([
      { Armario: 'Armario Control', Dispositivo: 'Router 01', Tipo: 'Router' },
    ]);
    const wsManual = XLSX.utils.aoa_to_sheet([
      ['MANUAL DE USO'],
      ['Columna', 'Descripción'],
      ['Dispositivo', 'Nombre único'],
    ]);
    XLSX.utils.book_append_sheet(wb, wsData, 'Inventario_Red_v2');
    XLSX.utils.book_append_sheet(wb, wsManual, 'Leyenda_y_Manual');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsedSheets = parseWorkbookBuffer(buf);
    expect(parsedSheets).toHaveLength(1);
    expect(parsedSheets[0].sheetName).toBe('Inventario_Red_v2');

    const dbName = `test-phase5fix-v52-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);
    const dashRepo = new DashboardRepository(testDb);

    const { installation: setHeader } = await instRepo.create({
      name: 'SET Promotores 220kV',
      type: 'substation',
      isHeaderSubstation: true,
    });

    const { installation: windPark } = await instRepo.create({
      name: 'PE Vuelos',
      code: 'VUE',
      type: 'wind',
      turbineCount: 6,
      turbineTechnologists: ['Gamesa', 'Vestas'],
      turbineTechAssignments: {
        Gamesa: 'AE01, AE02, AE03',
        Vestas: 'AE04, AE05, AE06',
      },
      avifaunaConfig: {
        enabled: true,
        autoTurbinesList: 'AE01, AE04',
        manualTurbinesList: 'AE02',
        autoTechnologist: 'DTBird',
      },
      chiropteraConfig: {
        enabled: true,
        allTurbinesAuto: false,
        autoTurbinesList: 'AE01, AE05',
        technologist: 'Biodiv',
      },
    });

    // Asociar parques desde la propia SET bidireccionalmente
    await instRepo.setParksEvacuatingIntoSubstation(setHeader.id, [windPark.id]);
    const summaries = await instRepo.listSummaries({});
    const setSummary = summaries.find((s) => s.installation.id === setHeader.id);
    expect(setSummary?.evacuatingParkNames).toContain('PE Vuelos');

    // Detectar instalación duplicada
    const dupFound = await instRepo.findDuplicateByNameOrCode('pe vuelos');
    expect(dupFound?.id).toBe(windPark.id);

    const tbs = await wtRepo.listByInstallation(windPark.id);
    expect(tbs).toHaveLength(6);
    const ae01 = tbs.find((t) => t.turbineNumber === 'AE01')!;
    const ae04 = tbs.find((t) => t.turbineNumber === 'AE04')!;
    expect(ae01.technologist).toBe('Gamesa');
    expect(ae04.technologist).toBe('Vestas');
    expect(ae01.avifaunaMode).toBe('auto');
    expect(ae01.avifaunaTechnologist).toBe('DTBird');
    expect(ae01.hasChiroptera).toBe(true);
    expect(ae01.chiropteraTechnologist).toBe('Biodiv');

    // Impedir crear dos aeros con el mismo número (AE01 o AE1)
    await expect(
      wtRepo.create({
        installationId: windPark.id,
        turbineNumber: 'AE01',
        technologist: 'Gamesa',
      })
    ).rejects.toThrow();

    expect(await wtRepo.getNextFreeTurbineNumber(windPark.id)).toBe('AE07');

    const metrics = await dashRepo.getMetrics();
    expect(metrics.installationsByType.wind).toBe(1);
    expect(metrics.installationsByType.substation).toBe(1);

    testDb.close();
    await testDb.delete();
  });

  it('conserva permanentemente el bloqueo en cualquiera de los 3 modos tras saveViewport/cambio de pestañas y ciñe un armario individual', async () => {
    const dbName = `test-phase5fix-lock-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'PE Persistencia Bloqueo',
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

    // Ceñir y centrar únicamente el armario seleccionado (`compactSingleCabinet`)
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [
        { entityId: telecoCab.id, entityKind: 'group', x: 80, y: 80, width: 720, height: 650, manualSize: true },
        { entityId: rtr.id, entityKind: 'device', x: 130, y: 160 },
        { entityId: nport.id, entityKind: 'device', x: 390, y: 500 },
      ],
      'with_cabinets'
    );
    const singleCompacted = await diagRepo.compactSingleCabinet(
      primaryDiagram.id,
      telecoCab.id
    );
    const cabBox = getDiagramModeNodeLayouts(singleCompacted, 'with_cabinets')[telecoCab.id];
    expect(cabBox.width!).toBeLessThan(350);

    // Bloquear `without_cabinets`, cambiar a `simple`, activar nombres, guardar viewport y volver: el bloqueo permanece intacto!
    await diagRepo.setModeValidationLock(primaryDiagram.id, 'without_cabinets', true);
    await diagRepo.setViewMode(primaryDiagram.id, 'simple');
    await diagRepo.updateLayerFlags(primaryDiagram.id, { showDeviceNames: true }, 'simple');
    await diagRepo.saveViewport(primaryDiagram.id, { x: 15, y: 25, zoom: 0.9 });
    await diagRepo.setViewMode(primaryDiagram.id, 'without_cabinets');

    const reloaded = await diagRepo.getOrCreatePrimaryDiagram(installation.id);
    expect(reloaded.lockedModes?.without_cabinets).toBe(true);
    expect(reloaded.lockedModes?.simple).toBeFalsy();
    expect(getDiagramModeLayerFlags(reloaded, 'simple').showDeviceNames).toBe(true);

    testDb.close();
    await testDb.delete();
  });
});
