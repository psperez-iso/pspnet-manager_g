import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';
import { deletionUndoManager } from '../../src/storage/repositories/deletionUndoService';
import {
  chooseDistributedHandlesForEdges,
  computeSnapAlignAdjustment,
  parseHandleSideAndSlot,
  SLOT_RATIOS,
} from '../../src/domain/topology/topologyEngine';
import { BUILTIN_ICON_KEYS } from '../../src/domain/models/catalogs';
import { getSpainFileTimestamp } from '../../src/utils/sanitize';

describe('Fase 4 Fix v5 — Armarios ceñidos y manuales, cero puntos repetidos, NPort fino, borrado múltiple/agrupado y Hora España', () => {
  it('calcula sello horario en zona Europe/Madrid (invierno CET UTC+1 y verano CEST UTC+2)', () => {
    const winterUtc = new Date('2026-12-02T17:30:00.000Z'); // En España (CET, +1) son las 18:30
    expect(getSpainFileTimestamp(true, winterUtc)).toBe('2026-12-02_18-30');

    const summerUtc = new Date('2026-07-15T17:30:00.000Z'); // En España (CEST, +2) son las 19:30
    expect(getSpainFileTimestamp(true, summerUtc)).toBe('2026-07-15_19-30');

    // Nuevos iconos informáticos y renovables diferenciados
    expect(BUILTIN_ICON_KEYS).toContain('firewall_wall');
    expect(BUILTIN_ICON_KEYS).toContain('switch_compact');
    expect(BUILTIN_ICON_KEYS).toContain('router_mini');
    expect(BUILTIN_ICON_KEYS.length).toBeGreaterThanOrEqual(42);
  });

  it('impide que dos líneas compartan el mismo punto de unión y alinea al píxel enlaces laterales como NPort', () => {
    const handles = chooseDistributedHandlesForEdges({
      edges: [
        {
          id: 'irmc-edge',
          sourceId: 'sw',
          targetId: 'hyperv',
          fixedSourceHandle: 'perim-out-bottom-0',
          fixedTargetHandle: 'child-in-left-irmc',
        },
        {
          id: 'trackers-edge',
          sourceId: 'sw',
          targetId: 'trackers',
        },
      ],
      nodePositions: new Map([
        ['sw', { x: 400, y: 300, width: 480, height: 84, isSwitchBus: true }],
        ['hyperv', { x: 520, y: 520, width: 245, height: 230 }],
        ['trackers', { x: 220, y: 520, width: 245, height: 120 }],
      ]),
    });

    // irmc-edge reservó perim-out-bottom-0 -> trackers-edge JAMÁS puede recibir perim-out-bottom-0
    expect(handles.get('irmc-edge')!.sourceHandle).toBe('perim-out-bottom-0');
    expect(handles.get('trackers-edge')!.sourceHandle).not.toBe('perim-out-bottom-0');

    // Ajuste fino lateral Switch <-> NPort: iguala exactamente la coordenada Y de las dos ranuras conectadas
    const now = '2026-12-02T18:00:00.000Z';
    const swDev = {
      id: 'sw',
      installationId: 'i1',
      name: 'Switch',
      role: 'switch' as const,
      vendor: 'Cisco',
      isHidden: false,
      isVirtual: false,
      customFields: {},
      notes: '',
      createdAt: now,
      updatedAt: now,
    };
    const nportDev = {
      ...swDev,
      id: 'nport',
      name: 'Nport',
      role: 'nport_gateway' as const,
    };
    const otherDev = {
      ...swDev,
      id: 'fw',
      name: 'FW',
      role: 'firewall' as const,
    };

    const aligned = computeSnapAlignAdjustment({
      devices: [swDev, nportDev, otherDev],
      groups: [],
      connections: [
        {
          id: 'c-nport',
          installationId: 'i1',
          sourceDeviceId: 'sw',
          targetDeviceId: 'nport',
          mediumType: 'ethernet',
          validationState: 'confirmed',
          notes: '',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'c-fw',
          installationId: 'i1',
          sourceDeviceId: 'sw',
          targetDeviceId: 'fw',
          mediumType: 'ethernet',
          validationState: 'confirmed',
          notes: '',
          createdAt: now,
          updatedAt: now,
        },
      ],
      currentLayouts: {
        sw: { entityId: 'sw', entityKind: 'device', x: 300, y: 300, width: 480, height: 84 },
        nport: { entityId: 'nport', entityKind: 'device', x: 960, y: 290, width: 245, height: 126 },
        fw: { entityId: 'fw', entityKind: 'device', x: 420, y: 90, width: 245, height: 126 },
      },
      viewMode: 'without_cabinets',
    });

    const postHandles = chooseDistributedHandlesForEdges({
      edges: [{ id: 'c-nport', sourceId: 'sw', targetId: 'nport' }],
      nodePositions: new Map([
        ['sw', { x: aligned.sw.x, y: aligned.sw.y, width: 480, height: 84, isSwitchBus: true }],
        ['nport', { x: aligned.nport.x, y: aligned.nport.y, width: 245, height: 126 }],
      ]),
    });
    const swSlot = parseHandleSideAndSlot(postHandles.get('c-nport')!.sourceHandle)!.slot;
    const npSlot = parseHandleSideAndSlot(postHandles.get('c-nport')!.targetHandle)!.slot;
    const swY = aligned.sw.y + 84 * SLOT_RATIOS[swSlot];
    const npY = aligned.nport.y + 126 * SLOT_RATIOS[npSlot];
    expect(Math.abs(swY - npY)).toBeLessThanOrEqual(1);
  });

  it('ciñe armarios sin agigantarlos, respeta el tamaño manual y soporta borrado selectivo de agrupaciones y cola de Deshacer', async () => {
    const dbName = `test-4fix-v5-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);
    deletionUndoManager.clear();

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);
    const setRepo = new SettingsRepository(testDb);

    // Configurar intervalo de revisión automática de sincronización
    const prefs = await setRepo.updatePreferences({
      autoSyncCheckEnabled: true,
      autoSyncIntervalMinutes: 10,
    });
    expect(prefs.autoSyncIntervalMinutes).toBe(10);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'Parque v5',
      type: 'wind',
    });

    const cab = await grpRepo.create({
      installationId: installation.id,
      name: 'Armario Teleco',
      type: 'cabinet',
    });

    const rtr = await devRepo.create({
      installationId: installation.id,
      groupId: cab.id,
      name: 'Router',
      role: 'router',
    });

    // 1) Si NO tiene tamaño manual, al mover Router el armario se ciñe a él en vez de hacerse gigante desde su coordenada vieja
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: cab.id, entityKind: 'group', x: 50, y: 50 }],
      'with_cabinets'
    );
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: rtr.id, entityKind: 'device', x: 500, y: 400 }],
      'with_cabinets'
    );
    let diag = await diagRepo.getOrCreatePrimaryDiagram(installation.id);
    expect(diag.nodeLayouts[cab.id].x).toBeGreaterThan(450);
    expect(diag.nodeLayouts[cab.id].width!).toBeLessThan(340);

    // 2) Si el usuario redimensiona manualmente el armario (ej. width=600, height=420), se respeta al mover Router dentro!
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: cab.id, entityKind: 'group', x: 460, y: 330, width: 600, height: 420 }],
      'with_cabinets'
    );
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [{ entityId: rtr.id, entityKind: 'device', x: 540, y: 410 }],
      'with_cabinets'
    );
    diag = await diagRepo.getOrCreatePrimaryDiagram(installation.id);
    expect(diag.nodeLayouts[cab.id].manualSize).toBe(true);
    expect(diag.nodeLayouts[cab.id].width).toBe(600);
    expect(diag.nodeLayouts[cab.id].height).toBe(420);

    // 3) Combinar 3 equipos y probar borrado SÓLO del contenedor vs borrado de TODOS + Deshacer por ID desde Administración
    const t1 = await devRepo.create({
      installationId: installation.id,
      name: 'Tracker 1',
      role: 'tracker',
    });
    const more = await devRepo.duplicateMany(t1.id, 2, true);
    const cluster = await devRepo.combineDevicesIntoCluster({
      installationId: installation.id,
      deviceIds: [t1.id, ...more.map((m) => m.id)],
      clusterName: 'Trackers',
    });

    // Borrar sólo la agrupación conserva los 3 Trackers sueltos
    await devRepo.deleteCascade(cluster.id, { deleteClusterMembers: false });
    expect(await devRepo.getById(cluster.id)).toBeUndefined();
    expect((await devRepo.getById(t1.id))?.clusterParentId).toBeUndefined();

    // Deshacer desde la cola por ID restaura la agrupación
    const latestEntry = deletionUndoManager.getAll()[0];
    expect(latestEntry).toBeDefined();
    await deletionUndoManager.undoById(latestEntry.id, testDb);
    expect((await devRepo.getById(cluster.id))?.name).toBe('Trackers');

    // Borrar agrupación Y todos sus dispositivos combinados
    await devRepo.deleteCascade(cluster.id, { deleteClusterMembers: true });
    expect(await devRepo.getById(t1.id)).toBeUndefined();

    // Probar borrado múltiple en bloque y recuperación
    const dA = await devRepo.create({
      installationId: installation.id,
      name: 'PC-1',
      role: 'pc',
    });
    const dB = await devRepo.create({
      installationId: installation.id,
      name: 'PC-2',
      role: 'pc',
    });
    const bulkRemoved = await devRepo.deleteManyCascade([dA.id, dB.id]);
    expect(bulkRemoved).toBe(2);
    await deletionUndoManager.undoLatest(testDb);
    expect((await devRepo.getById(dA.id))?.name).toBe('PC-1');
    expect((await devRepo.getById(dB.id))?.name).toBe('PC-2');

    testDb.close();
    await testDb.delete();
  });
});
