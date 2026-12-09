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
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';
import { deletionUndoManager } from '../../src/storage/repositories/deletionUndoService';
import { parseWorkbookBuffer } from '../../src/features/imports/excelImportService';
import {
  applyInstallationsDiffPlan,
  applyNetworkSmartDiffPlan,
  buildInstallationsDiffPlan,
  buildNetworkSmartDiffPlan,
} from '../../src/features/imports/smartTemplatesService';
import {
  BUILTIN_ICON_KEYS,
  DEVICE_ROLE_LABELS,
  REALISTIC_ICON_KEYS,
  REALISTIC_ICON_LABELS,
} from '../../src/domain/models/catalogs';
import {
  chooseDistributedHandlesForEdges,
  computeLowBendObstacleFreePath,
  getSlotRangeForVlanZone,
  MULTI_VLAN_SLOT_RATIOS,
  parseHandleSideAndSlot,
} from '../../src/domain/topology/topologyEngine';
import { computeFirstFreeTurbineCode } from '../../src/storage/repositories/windFarmSyncHelper';

describe('Fase 5 Fix (v0.5.3) — 52 Iconos Realistas, Descruce automático 1->2->3, Esquema Simple 4 puntos, Anti-duplicado Undo Aero, Reglas CIDR y Plantillas Diferenciales', () => {
  it('iguala 52 iconos realistas con 52 estándar, descruza puntos automáticamente al mover Router a la derecha de Nport y usa 4 puntos en modo Simple', () => {
    expect(REALISTIC_ICON_KEYS.length).toBe(BUILTIN_ICON_KEYS.length);
    expect(DEVICE_ROLE_LABELS.scada).toBe('Servidor SCADA / Plant SCADA');
    expect(REALISTIC_ICON_LABELS.real_ups_horizontal).toBe('SAI / UPS');
    expect(REALISTIC_ICON_KEYS).toContain('real_rack_fujitsu');
    expect(REALISTIC_ICON_KEYS).toContain('real_rack_ibm');
    expect(REALISTIC_ICON_KEYS).toContain('real_rack_hp');
    expect(REALISTIC_ICON_KEYS).toContain('real_rack_dell');
    expect(REALISTIC_ICON_KEYS).toContain('real_solar_tracker');
    expect(REALISTIC_ICON_KEYS).toContain('real_rtu_pc');

    expect(MULTI_VLAN_SLOT_RATIOS).toHaveLength(8);
    expect(getSlotRangeForVlanZone(0, 2)).toEqual([0, 3]);
    expect(getSlotRangeForVlanZone(1, 2)).toEqual([4, 7]);

    // Simulación exacta de capturas 1 -> 2 -> 3: Nport cerca del centro del Switch (x=580) y Router movido a la derecha (x=880), ambos en VLAN izquierda [0,3]
    const uncrossed = chooseDistributedHandlesForEdges({
      edges: [
        {
          id: 'e-fw',
          sourceId: 'sw',
          targetId: 'fw',
          preferredSourceSlotRange: [0, 3],
        },
        {
          id: 'e-nport',
          sourceId: 'sw',
          targetId: 'nport',
          preferredSourceSlotRange: [0, 3],
        },
        {
          id: 'e-router',
          sourceId: 'sw',
          targetId: 'router',
          preferredSourceSlotRange: [0, 3],
        },
      ],
      nodePositions: new Map([
        ['sw', { x: 200, y: 400, width: 620, height: 88, isSwitchBus: true, isMultiVlanSwitch: true }],
        ['fw', { x: 180, y: 120, width: 245, height: 138 }],
        ['nport', { x: 580, y: 120, width: 245, height: 138 }],
        ['router', { x: 880, y: 120, width: 245, height: 138 }],
      ]),
    });

    const slotFw = parseHandleSideAndSlot(uncrossed.get('e-fw')!.sourceHandle)!.slot;
    const slotNport = parseHandleSideAndSlot(uncrossed.get('e-nport')!.sourceHandle)!.slot;
    const slotRouter = parseHandleSideAndSlot(uncrossed.get('e-router')!.sourceHandle)!.slot;
    expect(slotFw).toBeLessThan(slotNport);
    expect(slotNport).toBeLessThan(slotRouter);
    expect(slotRouter).toBeLessThanOrEqual(3);

    // Modo Simple: singleSlotPerSide asigna siempre la ranura central 3 (1 punto por lado = 4 puntos totales)
    const simpleHandles = chooseDistributedHandlesForEdges({
      edges: [{ id: 'e-simple', sourceId: 'sw', targetId: 'rtr-simple' }],
      nodePositions: new Map([
        ['sw', { x: 400, y: 400, width: 124, height: 96, isSwitchBus: true }],
        ['rtr-simple', { x: 420, y: 160, width: 92, height: 96, singleSlotPerSide: true }],
      ]),
    });
    expect(simpleHandles.get('e-simple')!.targetHandle).toBe('perim-in-bottom-3');

    const pathRes = computeLowBendObstacleFreePath({
      sourceX: 420,
      sourceY: 480,
      targetX: 980,
      targetY: 420,
      sourceSide: 'top',
      targetSide: 'bottom',
      laneOffset: 24,
      obstacles: [{ id: 'core::sw', x: 316, y: 496, width: 588, height: 56 }],
    });
    const nums = pathRes.svgPath.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    const yCoords = nums.filter((_, idx) => idx % 2 === 1);
    for (const y of yCoords) {
      expect(y).toBeLessThanOrEqual(480);
    }
  });

  it('impide duplicar un aero al deshacer su borrado si fue recreado manualmente y conserva reglas CIDR manuales al restaurar colores', async () => {
    const existing9 = ['AE01', 'AE02', 'AE03', 'AE04', 'AE06', 'AE07', 'AE08', 'AE09', 'AE10'];
    expect(computeFirstFreeTurbineCode(existing9, 10)).toBe('AE05');

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([{ Dispositivo: 'R1', Tipo: 'Router' }]),
      'Plantilla_Red'
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Router']]), '_Catalogos');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Manual']]), 'Leyenda_y_Manual');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsedSheets = parseWorkbookBuffer(buf);
    expect(parsedSheets).toHaveLength(1);
    expect(parsedSheets[0].sheetName).toBe('Plantilla_Red');

    const dbName = `test-phase5fix-v53-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);
    deletionUndoManager.clear();

    const setRepo = new SettingsRepository(testDb);
    const instRepo = new InstallationRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);

    // Añadir regla CIDR manual + cambiar color de una regla base -> Restaurar colores conserva la regla manual
    const currentSet = await setRepo.getSettings();
    await setRepo.updateSubnetColorRules([
      { ...currentSet.subnetColorRules[0], colorHex: '#ff0055' },
      ...currentSet.subnetColorRules.slice(1),
      {
        id: 'manual-rule-172',
        cidr: '172.25.0.0/16',
        label: 'Subred Manual OT',
        colorHex: '#06b6d4',
        enabled: true,
      },
    ]);
    const restoredSet = await setRepo.resetSubnetColorRules();
    expect(restoredSet.subnetColorRules.some((r) => r.id === 'manual-rule-172')).toBe(true);
    expect(restoredSet.subnetColorRules[0].colorHex).not.toBe('#ff0055');

    // Borrar AE02 -> Volver a crear AE02 manualmente -> Intentar deshacer desde cola -> Bloqueado sin duplicar
    const { installation: park } = await instRepo.create({
      name: 'PE Control Undo',
      type: 'wind',
      turbineCount: 3,
      turbineTechnologists: ['Gamesa'],
    });
    const listBefore = await wtRepo.listByInstallation(park.id);
    const ae02Old = listBefore.find((t) => t.turbineNumber === 'AE02')!;
    await wtRepo.deleteMany([ae02Old.id]);

    await wtRepo.create({
      installationId: park.id,
      turbineNumber: 'AE02',
      technologist: 'Vestas',
    });

    const undoEntry = deletionUndoManager.getAll()[0];
    expect(undoEntry).toBeDefined();
    await expect(
      deletionUndoManager.undoById(undoEntry.id, testDb)
    ).rejects.toThrow();

    const listAfter = await wtRepo.listByInstallation(park.id);
    expect(listAfter.filter((t) => t.turbineNumber === 'AE02')).toHaveLength(1);

    testDb.close();
    await testDb.delete();
  });

  it('interpreta plantillas diferenciales de Instalaciones (Eólica/FV/SET) y Red (altas, modificaciones y bajas), ciñe armarios con margen homogéneo y optimiza uniones manteniendo posiciones', async () => {
    const dbName = `test-phase5fix-smart-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);

    // 1) Plantilla de Instalaciones Eólica con Avifauna M (1,2), Avifauna A (3,4) y Quirópteros (ALL)
    const windPlan = await buildInstallationsDiffPlan(
      [
        {
          'Nombre*': 'PE Sierra Norte',
          Siglas: 'PSN',
          'Nominal Mw': '30',
          'Liberada Mw': '29.5',
          Ubicación: 'Soria',
          'Nº Aeros*': '6',
          'Tecnólogo*': 'Gamesa, Vestas',
          'Avifauna M': '1,2',
          'Avifauna A': '3,4',
          Quirópteros: 'ALL',
          Observaciones: 'Carga por plantilla',
        },
      ],
      'wind',
      testDb
    );
    expect(windPlan.added).toHaveLength(1);
    await applyInstallationsDiffPlan(windPlan, false, testDb);

    const createdParks = await testDb.installations.toArray();
    expect(createdParks).toHaveLength(1);
    expect(createdParks[0].avifaunaConfig?.manualTurbinesList).toBe('AE01, AE02');
    expect(createdParks[0].avifaunaConfig?.autoTurbinesList).toBe('AE03, AE04');
    expect(createdParks[0].chiropteraConfig?.allTurbinesAuto).toBe(true);

    // 2) Plantilla diferencial de Red sobre ese parque: alta inicial, luego modificación + baja
    const netPlan1 = await buildNetworkSmartDiffPlan({
      rows: [
        {
          'Dispositivo*': 'Firewall',
          'Tipo*': 'Firewall',
          Proveedor: 'Fortinet',
          Armario: 'Armario Control',
          'IP CORP': '10.205.33.7',
          Mask: '255.255.255.240',
          Gateway: '10.205.33.1',
        },
        {
          'Dispositivo*': 'Router',
          'Tipo*': 'Router',
          Proveedor: 'Cisco',
          Armario: 'Armario Control',
          'IP CORP': '10.205.33.1',
          Mask: '255.255.255.240',
        },
      ],
      targetInstallationId: createdParks[0].id,
      database: testDb,
    });
    expect(netPlan1.added).toHaveLength(2);
    await applyNetworkSmartDiffPlan({
      plan: netPlan1,
      applyDeletions: false,
      database: testDb,
    });

    // Segunda carga modificando Proveedor de Firewall, añadiendo Switch y omitiendo Router -> detecta +1, ~1, -1
    const netPlan2 = await buildNetworkSmartDiffPlan({
      rows: [
        {
          'Dispositivo*': 'Firewall',
          'Tipo*': 'Firewall',
          Proveedor: 'PaloAlto',
          Armario: 'Armario Control',
          'IP CORP': '10.205.33.7',
          Mask: '255.255.255.240',
          Gateway: '10.205.33.1',
        },
        {
          'Dispositivo*': 'Switch',
          'Tipo*': 'Switch',
          Proveedor: 'Cisco',
          Armario: 'Armario Control',
        },
      ],
      targetInstallationId: createdParks[0].id,
      database: testDb,
    });
    expect(netPlan2.added).toHaveLength(1);
    expect(netPlan2.modified).toHaveLength(1);
    expect(netPlan2.deleted).toHaveLength(1);

    // 3) Ceñir armario individual y optimizar conexiones respetando posiciones actuales
    const primaryDiag = await diagRepo.getOrCreatePrimaryDiagram(createdParks[0].id);
    const telecoCab = await grpRepo.create({
      installationId: createdParks[0].id,
      name: 'Armario Teleco',
      type: 'cabinet',
    });
    const nport = await devRepo.create({
      installationId: createdParks[0].id,
      groupId: telecoCab.id,
      name: 'Nport',
      role: 'nport_gateway',
    });
    await diagRepo.updateNodePositions(
      primaryDiag.id,
      [
        { entityId: telecoCab.id, entityKind: 'group', x: 80, y: 80, width: 720, height: 650, manualSize: true },
        { entityId: nport.id, entityKind: 'device', x: 390, y: 500 },
      ],
      'with_cabinets'
    );
    const singleCompacted = await diagRepo.compactSingleCabinet(
      primaryDiag.id,
      telecoCab.id
    );
    const cabBox = getDiagramModeNodeLayouts(singleCompacted, 'with_cabinets')[telecoCab.id];
    expect(cabBox.width!).toBeLessThan(350);

    const beforePos = getDiagramModeNodeLayouts(singleCompacted, 'with_cabinets')[nport.id];
    const afterOpt = await diagRepo.optimizeConnectionsKeepingPositions(
      primaryDiag.id,
      'with_cabinets'
    );
    const afterPos = getDiagramModeNodeLayouts(afterOpt, 'with_cabinets')[nport.id];
    expect(afterPos.x).toBe(beforePos.x);
    expect(afterPos.y).toBe(beforePos.y);
    expect(getDiagramModeLayerFlags(afterOpt, 'simple').showNatIps).toBe(true);

    testDb.close();
    await testDb.delete();
  });
});
