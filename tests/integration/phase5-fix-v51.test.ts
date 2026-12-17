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
  applyTurbinesSmartDiffPlan,
  buildInstallationsDiffPlan,
  buildNetworkSmartDiffPlan,
  buildTurbinesSmartDiffPlan,
  normalizeExcelHeaderKey,
  parseNumericTurbineToAeCode,
} from '../../src/features/imports/smartTemplatesService';
import {
  BUILTIN_ICON_KEYS,
  DEVICE_ROLE_LABELS,
  REALISTIC_ICON_KEYS,
  REALISTIC_ICON_LABELS,
  TECH_LOGO_ICON_KEYS,
} from '../../src/domain/models/catalogs';
import { SPAIN_LOCATIONS_CATALOG } from '../../src/domain/models/spainLocationsCatalog';
import { buildSortedTechLogoEntries } from '../../src/components/ui/TechnologistLogoIcons';
import {
  chooseDistributedHandlesForEdges,
  computeLowBendObstacleFreePath,
  getSlotRangeForVlanZone,
  interpolatePointAlongPolyline,
  MULTI_VLAN_SLOT_RATIOS,
  parseHandleSideAndSlot,
  projectPointToPolylineRatio,
} from '../../src/domain/topology/topologyEngine';
import { buildSortedRoleOptions } from '../../src/components/ui/DeviceIconBadge';
import { buildSortedRealisticCatalogEntries } from '../../src/components/ui/RealisticNetworkIcons';
import { computeFirstFreeTurbineCode } from '../../src/storage/repositories/windFarmSyncHelper';

describe('Fase 5 Fix (v0.5.4) — 52 Iconos Realistas editables, Descruce 1->2->3, Esquema Simple 4 puntos, Plantillas Vacías/Rellenas, Aeros completos y Control Anti-Duplicados', () => {
  it('iguala 52 iconos realistas con 52 estándar, normaliza cabeceras Nº Aeros*, descruza puntos automáticamente y usa 4 puntos en modo Simple', () => {
    expect(BUILTIN_ICON_KEYS).toHaveLength(59);
    expect(REALISTIC_ICON_KEYS).toHaveLength(68);
    expect(REALISTIC_ICON_KEYS).toContain('real_solar_plant_array');
    expect(REALISTIC_ICON_KEYS).toContain('real_tracker_cluster_3d');
    expect(REALISTIC_ICON_KEYS).toContain('real_ct_cluster_3d');
    expect(REALISTIC_ICON_KEYS).toContain('real_inverter_cluster_3d');
    expect(REALISTIC_ICON_KEYS).toContain('real_hv_transmission_tower');
    expect(REALISTIC_ICON_KEYS).toContain('real_set_full_yard');
    expect(REALISTIC_ICON_KEYS).toContain('real_scada_central_3d');
    expect(REALISTIC_ICON_KEYS).toContain('real_control_center_3d');
    expect(REALISTIC_ICON_KEYS).toContain('real_nm_abb_3d');
    expect(TECH_LOGO_ICON_KEYS.length).toBeGreaterThanOrEqual(30);
    expect(SPAIN_LOCATIONS_CATALOG.length).toBeGreaterThan(250);
    expect(DEVICE_ROLE_LABELS.scada).toBe('Servidor SCADA / Plant SCADA');
    expect(REALISTIC_ICON_LABELS.real_ups_horizontal).toBe('SAI / UPS');
    expect(normalizeExcelHeaderKey('Nº Aeros*')).toBe('n aeros');
    expect(normalizeExcelHeaderKey('N° CTs')).toBe('n cts');
    expect(normalizeExcelHeaderKey('Nº Máquina*')).toBe('n maquina');
    expect(parseNumericTurbineToAeCode('1', 20).canonicalCode).toBe('AE01');
    expect(parseNumericTurbineToAeCode('2', 20).canonicalCode).toBe('AE02');
    expect(parseNumericTurbineToAeCode('10', 20).canonicalCode).toBe('AE10');

    // Ordenación alfabética global de roles sin "(Personalizado)" y catálogo realista ordenado
    const sortedRoles = buildSortedRoleOptions({}, [
      { key: 'custom_analizador', label: 'Analizador de Red', iconSpec: 'gauge' },
    ]);
    expect(sortedRoles.some((r) => r.label.includes('(Personalizado)'))).toBe(false);
    for (let i = 1; i < sortedRoles.length; i += 1) {
      expect(
        sortedRoles[i - 1].label.localeCompare(sortedRoles[i].label, 'es', {
          sensitivity: 'base',
          numeric: true,
        })
      ).toBeLessThanOrEqual(0);
    }

    const sortedRealistic = buildSortedRealisticCatalogEntries();
    expect(sortedRealistic).toHaveLength(REALISTIC_ICON_KEYS.length);
    const sortedTechLogos = buildSortedTechLogoEntries();
    expect(sortedTechLogos.length).toBe(TECH_LOGO_ICON_KEYS.length);
    for (let i = 1; i < sortedRealistic.length; i += 1) {
      expect(
        sortedRealistic[i - 1].label.localeCompare(
          sortedRealistic[i].label,
          'es',
          { sensitivity: 'base', numeric: true }
        )
      ).toBeLessThanOrEqual(0);
    }

    // Geometría de deslizamiento de etiquetas a lo largo de la polilínea sin alterar la línea
    const poly = [
      { x: 100, y: 100 },
      { x: 100, y: 200 },
      { x: 300, y: 200 },
    ];
    const ratioAtCorner = projectPointToPolylineRatio(poly, 100, 200);
    expect(ratioAtCorner).toBeCloseTo(100 / 300, 2);
    const ptMidHoriz = interpolatePointAlongPolyline(poly, 200 / 300);
    expect(ptMidHoriz.x).toBeCloseTo(200, 1);
    expect(ptMidHoriz.y).toBeCloseTo(200, 1);

    expect(MULTI_VLAN_SLOT_RATIOS).toHaveLength(8);
    expect(getSlotRangeForVlanZone(0, 2)).toEqual([0, 3]);
    expect(getSlotRangeForVlanZone(1, 2)).toEqual([4, 7]);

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

    const dbName = `test-phase5fix-v54-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);
    deletionUndoManager.clear();

    const setRepo = new SettingsRepository(testDb);
    const instRepo = new InstallationRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);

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

  it('crea TODOS los aerogeneradores (AE01..AE06) con reparto multi-tecnólogo al importar plantilla eólica, bloquea duplicados en análisis previo y gestiona plantillas rellenas', async () => {
    const dbName = `test-phase5fix-smart54-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);

    // 1) Plantilla de Instalaciones Eólica con «Nº Aeros*» = 6 y varios tecnólogos (Gamesa, Vestas)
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
    expect(windPlan.entries).toHaveLength(1);
    expect(windPlan.entries[0].payload.turbineCount).toBe(6);

    // Simular reparto multi-tecnólogo elegido en el modal de análisis antes de aplicar
    windPlan.entries[0].payload.turbineTechAssignments = {
      Gamesa: 'AE01, AE02, AE03',
      Vestas: 'AE04, AE05, AE06',
    };
    await applyInstallationsDiffPlan(windPlan, false, testDb);

    const createdParks = await testDb.installations.toArray();
    expect(createdParks).toHaveLength(1);
    expect(createdParks[0].turbineCount).toBe(6);

    // Verificar que los 6 aerogeneradores fueron creados realmente en `windTurbines` con su tecnólogo y fauna!
    const createdTbs = await wtRepo.listByInstallation(createdParks[0].id);
    expect(createdTbs).toHaveLength(6);
    expect(createdTbs.find((t) => t.turbineNumber === 'AE01')?.technologist).toBe('Gamesa');
    expect(createdTbs.find((t) => t.turbineNumber === 'AE05')?.technologist).toBe('Vestas');
    expect(createdTbs.find((t) => t.turbineNumber === 'AE03')?.avifaunaMode).toBe('auto');
    expect(createdTbs.find((t) => t.turbineNumber === 'AE06')?.hasChiroptera).toBe(true);

    // 2) Volver a analizar el mismo parque: queda bloqueado por duplicado hasta que el usuario elija actualizar, renombrar u omitir
    const dupWindPlan = await buildInstallationsDiffPlan(
      [
        {
          'Nombre*': 'PE Sierra Norte',
          'Nº Aeros*': '6',
          'Tecnólogo*': 'Gamesa, Vestas',
        },
      ],
      'wind',
      testDb
    );
    expect(dupWindPlan.entries[0].duplicateKind).toBe('existing_in_db');
    expect(dupWindPlan.entries[0].duplicateResolution).toBe('block_until_resolved');
    await expect(
      applyInstallationsDiffPlan(dupWindPlan, false, testDb)
    ).rejects.toThrow();

    // 3) Plantilla de Aerogeneradores rellena: bloquea duplicado AE01 salvo que se marque `update_existing`, y añade AE07
    const tbPlan = await buildTurbinesSmartDiffPlan({
      rows: [
        { 'Nº Máquina*': '1', Tecnólogo: 'Gamesa', 'Versión SW': 'v5.0.1' },
        { 'Nº Máquina*': '7', Tecnólogo: 'Vestas', 'Versión SW': 'v2.1.0' },
      ],
      targetInstallationId: createdParks[0].id,
      database: testDb,
    });
    expect(tbPlan.entries).toHaveLength(2);
    expect(tbPlan.entries[0].duplicateKind).toBe('existing_in_db');
    tbPlan.entries[0].duplicateResolution = 'update_existing';
    const tbRes = await applyTurbinesSmartDiffPlan({
      plan: tbPlan,
      applyDeletions: false,
      database: testDb,
    });
    expect(tbRes.added).toBe(1);
    expect(tbRes.modified).toBe(1);

    // 4) Plantilla diferencial de Red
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
    expect(netPlan1.entries.filter((e) => e.action === 'add')).toHaveLength(2);
    await applyNetworkSmartDiffPlan({
      plan: netPlan1,
      applyDeletions: false,
      database: testDb,
    });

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
    expect(netPlan2.entries.filter((e) => e.action === 'add')).toHaveLength(1);
    expect(netPlan2.entries.filter((e) => e.action === 'modify')).toHaveLength(1);
    expect(netPlan2.deleted).toHaveLength(1);

    // 5) Ceñir armario y optimizar puntos manteniendo posiciones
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
    expect(cabBox.width!).toBeLessThan(360);

    const afterOpt = await diagRepo.optimizeConnectionsKeepingPositions(
      primaryDiag.id,
      'with_cabinets'
    );
    expect(getDiagramModeLayerFlags(afterOpt, 'simple').showNatIps).toBe(true);

    // 6) Icono realista libre (Nube WAN) + enlace manual y limpieza de tecnólogos al borrar todos los aeros
    const withCloud = await diagRepo.addFreeRealisticNode(primaryDiag.id, {
      label: 'Nube WAN Operador',
      showLabel: true,
      iconSpec: 'real_cloud_wan',
      visibleInModes: { with_cabinets: true, without_cabinets: true, simple: true },
    });
    expect(withCloud.freeRealisticNodes).toHaveLength(1);
    const withLink = await diagRepo.addFreeRealisticLink(primaryDiag.id, {
      sourceId: withCloud.freeRealisticNodes![0].id,
      targetId: nport.id,
    });
    expect(withLink.freeRealisticLinks).toHaveLength(1);

    // 7) Estilo visual individual de línea aislado por modo de esquema + iconos 3D independientes por conjunto agrupado
    const freeLinkId = withLink.freeRealisticLinks![0].id;
    const styledSimpleOnly = await diagRepo.updateEdgeVisualStyle(
      primaryDiag.id,
      freeLinkId,
      'simple',
      { strokeColor: '#ff3366', dashStyle: 'dashed', strokeWidth: 3.8, centerLabelPosRatio: 0.72 },
      'WAN Operador'
    );
    const updatedFreeLink = styledSimpleOnly.freeRealisticLinks![0];
    expect(updatedFreeLink.label).toBe('WAN Operador');
    expect(updatedFreeLink.styleByMode?.simple?.strokeColor).toBe('#ff3366');
    expect(updatedFreeLink.styleByMode?.with_cabinets).toBeUndefined();

    const withClusterIcons = await diagRepo.updateClusterRealisticIcon(
      primaryDiag.id,
      'cluster-trackers',
      'real_solar_tracker'
    );
    const withBothClusters = await diagRepo.updateClusterRealisticIcon(
      primaryDiag.id,
      'cluster-inverters',
      'real_solar_inverter'
    );
    expect(withClusterIcons.clusterRealisticIcons?.['cluster-trackers']).toBe('real_solar_tracker');
    expect(withBothClusters.clusterRealisticIcons?.['cluster-trackers']).toBe('real_solar_tracker');
    expect(withBothClusters.clusterRealisticIcons?.['cluster-inverters']).toBe('real_solar_inverter');

    const allParkTbs = await wtRepo.listByInstallation(createdParks[0].id);
    await wtRepo.deleteMany(allParkTbs.map((t) => t.id));
    const clearedPark = await testDb.installations.get(createdParks[0].id);
    expect(clearedPark?.turbineCount).toBe(0);
    expect(clearedPark?.turbineTechnologists).toEqual([]);

    testDb.close();
    await testDb.delete();
  });
});
