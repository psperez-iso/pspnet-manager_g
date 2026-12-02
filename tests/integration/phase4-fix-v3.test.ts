import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';
import {
  computeLowBendObstacleFreePath,
} from '../../src/domain/topology/topologyEngine';
import {
  formatPortBadgeLabel,
  isNonNetworkElementRole,
  mapPortTypeToMedium,
} from '../../src/domain/models/catalogs';

describe('Fase 4 Fix v3 — Doble vista Con/Sin armarios, evasión de obstáculos, iRMC propio y conversores', () => {
  it('formatea etiquetas de bocas en línea (eth 1, com 2, fo 1) y distingue medios rosa (fibra) y gris (serie/no-red)', () => {
    expect(formatPortBadgeLabel('ETH1')).toBe('eth 1');
    expect(formatPortBadgeLabel('ETH 15')).toBe('eth 15');
    expect(formatPortBadgeLabel('COM_2')).toBe('com 2');
    expect(formatPortBadgeLabel('FO 4')).toBe('fo 4');

    expect(mapPortTypeToMedium('fiber')).toBe('fiber');
    expect(mapPortTypeToMedium('com_485')).toBe('serial');
    expect(isNonNetworkElementRole('meter')).toBe(true);
    expect(isNonNetworkElementRole('switch')).toBe(false);
  });

  it('evita obstáculos intermedios con mínimas curvas y sitúa las cápsulas pegadas a los dispositivos', () => {
    // Línea directa alineada sin obstáculos -> 0 curvas (tramo recto M x y L x y)
    const straight = computeLowBendObstacleFreePath({
      sourceX: 300,
      sourceY: 120,
      targetX: 300,
      targetY: 360,
      sourceSide: 'bottom',
      targetSide: 'top',
      obstacles: [],
    });
    expect(straight.svgPath.includes('Q')).toBe(false);
    expect(straight.sourcePortPill.y).toBeGreaterThan(120);
    expect(straight.targetPortPill.y).toBeLessThan(360);

    // Con obstáculo intermedio (ej. Hyper-V entre Switch y UCS) -> toma desvío lateral limpio
    const detoured = computeLowBendObstacleFreePath({
      sourceX: 300,
      sourceY: 120,
      targetX: 300,
      targetY: 520,
      sourceSide: 'bottom',
      targetSide: 'top',
      obstacles: [{ id: 'hyperv', x: 200, y: 240, width: 240, height: 180 }],
    });
    expect(detoured.svgPath.includes('Q')).toBe(true);
  });

  it('mantiene layouts independientes Con armarios vs Sin armarios, reconecta extremos manuales, limpia sugerencias y da cable propio a iRMC', async () => {
    const dbName = `test-4fix-v3-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const connRepo = new ConnectionRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'Planta Saso v3',
      type: 'wind',
    });

    const cabMain = await grpRepo.create({
      installationId: installation.id,
      name: 'Armario Isotrol',
      type: 'cabinet',
    });
    const cabSat = await grpRepo.create({
      installationId: installation.id,
      name: 'Armario Teleco',
      type: 'cabinet',
    });

    const sw = await devRepo.create({
      installationId: installation.id,
      groupId: cabMain.id,
      name: 'Switch',
      role: 'switch',
    });
    const hyperv = await devRepo.create({
      installationId: installation.id,
      groupId: cabMain.id,
      name: 'Hyper-V',
      role: 'server',
    });
    const irmc = await devRepo.create({
      installationId: installation.id,
      groupId: cabMain.id,
      parentDeviceId: hyperv.id,
      name: 'iRMC',
      role: 'bmc_irmc',
    });
    const nport = await devRepo.create({
      installationId: installation.id,
      groupId: cabSat.id,
      name: 'NPort',
      role: 'nport_gateway',
    });

    // iRMC tiene su propio cable dedicado hacia el Switch aunque esté alojado en Hyper-V
    const irmcLink = await connRepo.create({
      installationId: installation.id,
      sourceDeviceId: irmc.id,
      sourcePortLabel: 'eth 1',
      targetDeviceId: sw.id,
      targetPortLabel: 'eth 12',
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });

    await connRepo.create({
      installationId: installation.id,
      sourceDeviceId: sw.id,
      targetDeviceId: nport.id,
      mediumType: 'ethernet',
      validationState: 'suggested',
    });

    // Fijar handle manual al reconectar extremo y probar respetar vs recalcular en Auto-ordenar
    await diagRepo.saveEdgeManualHandles(primaryDiagram.id, irmcLink.id, {
      manualTargetHandle: 'perim-in-bottom-4',
    });

    const orderedWithCabs = await diagRepo.runAutoLayout(primaryDiagram.id, {
      viewMode: 'with_cabinets',
      preserveManualHandles: true,
    });
    expect(
      orderedWithCabs.edgeLayouts[irmcLink.id]?.manualTargetHandle
    ).toBe('perim-in-bottom-4');

    // Cambiar y ordenar de forma independiente la vista Sin armarios sin pisar la vista Con armarios
    const savedMainCabX = orderedWithCabs.nodeLayouts[cabMain.id].x;
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: sw.id, entityKind: 'device', x: 777, y: 333, width: 520 }],
      'without_cabinets'
    );

    const reloaded = await diagRepo.getOrCreatePrimaryDiagram(installation.id);
    expect(reloaded.nodeLayouts[cabMain.id].x).toBe(savedMainCabX);
    expect(reloaded.nodeLayoutsNoCabinets?.[sw.id]?.x).toBe(777);
    expect(reloaded.nodeLayoutsNoCabinets?.[sw.id]?.width).toBe(520);

    // Quitar todas las sugerencias conserva intacto el enlace confirmado de iRMC
    const removedSuggested = await connRepo.deleteSuggestedConnections(
      installation.id
    );
    expect(removedSuggested).toBe(1);
    const remaining = await connRepo.listByInstallation(installation.id);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(irmcLink.id);

    testDb.close();
    await testDb.delete();
  });
});
