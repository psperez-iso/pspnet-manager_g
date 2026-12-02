import { describe, expect, it } from 'vitest';
import {
  computeDeterministicAutoLayout,
  createUndoRedoState,
  getRoleHierarchyRank,
  pushUndoSnapshot,
  stepRedo,
  stepUndo,
} from '../../src/domain/topology/topologyEngine';
import type { Connection, Device, Group } from '../../src/domain/models/entities';

describe('Fase 4 — Motor de auto-layout horizontal, rendimiento >200 nodos y Undo/Redo', () => {
  it('ordena en horizontal con el Switch en el centro, Routers/Firewalls arriba, Equipos abajo y sin conexión al final', () => {
    expect(getRoleHierarchyRank('router')).toBeLessThan(getRoleHierarchyRank('firewall'));
    expect(getRoleHierarchyRank('firewall')).toBeLessThan(getRoleHierarchyRank('switch'));
    expect(getRoleHierarchyRank('switch')).toBeLessThan(getRoleHierarchyRank('scada'));
    expect(getRoleHierarchyRank('scada')).toBeLessThan(getRoleHierarchyRank('inverter'));

    const now = '2026-12-01T10:00:00.000Z';
    const mkDev = (id: string, name: string, role: Device['role']): Device => ({
      id,
      installationId: 'inst-1',
      name,
      role,
      vendor: 'Cisco',
      isHidden: false,
      isVirtual: false,
      customFields: {},
      notes: '',
      createdAt: now,
      updatedAt: now,
    });

    const devices: Device[] = [
      mkDev('d-sw', 'SW-Core', 'switch'),
      mkDev('d-rtr', 'Router 2911', 'router'),
      mkDev('d-fw', 'Firewall', 'firewall'),
      mkDev('d-srv', 'Hyper-V', 'server'),
      mkDev('d-unconn', 'Equipo Suelto', 'meter'),
    ];

    const connections: Connection[] = [
      {
        id: 'c1',
        installationId: 'inst-1',
        sourceDeviceId: 'd-sw',
        targetDeviceId: 'd-rtr',
        mediumType: 'ethernet',
        validationState: 'confirmed',
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'c2',
        installationId: 'inst-1',
        sourceDeviceId: 'd-sw',
        targetDeviceId: 'd-fw',
        mediumType: 'ethernet',
        validationState: 'confirmed',
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'c3',
        installationId: 'inst-1',
        sourceDeviceId: 'd-sw',
        targetDeviceId: 'd-srv',
        mediumType: 'ethernet',
        validationState: 'confirmed',
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
    ];

    const result = computeDeterministicAutoLayout({
      devices,
      groups: [],
      connections,
      options: { viewMode: 'without_cabinets' },
    });

    // Router y Firewall encima del Switch central; Servidor debajo del Switch; Equipo sin conexión abajo del todo
    expect(result.nodeLayouts['d-rtr'].y).toBeLessThan(result.nodeLayouts['d-sw'].y);
    expect(result.nodeLayouts['d-fw'].y).toBeLessThan(result.nodeLayouts['d-sw'].y);
    expect(result.nodeLayouts['d-srv'].y).toBeGreaterThan(result.nodeLayouts['d-sw'].y);
    expect(result.nodeLayouts['d-unconn'].y).toBeGreaterThan(result.nodeLayouts['d-srv'].y);
  });

  it('calcula layout determinista para 240 dispositivos y 12 armarios en tiempo mínimo', () => {
    const now = '2026-12-01T10:00:00.000Z';
    const groups: Group[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `grp-${idx + 1}`,
      installationId: 'inst-240',
      name: `CT-${idx + 1}`,
      type: 'ct',
      collapsed: idx === 11,
      hidden: false,
      sortOrder: idx,
      notes: '',
      createdAt: now,
      updatedAt: now,
    }));

    const devices: Device[] = Array.from({ length: 240 }, (_, idx) => ({
      id: `dev-${idx + 1}`,
      installationId: 'inst-240',
      groupId: idx < 200 ? groups[idx % 12].id : undefined,
      name: idx % 2 === 0 ? 'Inverter Control' : 'SWITCH',
      role: idx % 2 === 0 ? 'inverter' : 'switch',
      vendor: 'Ingeteam',
      isHidden: false,
      isVirtual: false,
      customFields: {},
      notes: '',
      createdAt: now,
      updatedAt: now,
    }));

    const startMs = performance.now();
    const computed = computeDeterministicAutoLayout({
      devices,
      groups,
      connections: [],
    });
    const elapsedMs = performance.now() - startMs;

    // 11 armarios desplegados con sus equipos + 1 armario plegado + 40 equipos sueltos
    expect(Object.keys(computed.nodeLayouts).length).toBeGreaterThan(200);
    expect(elapsedMs).toBeLessThan(250);
  });

  it('gestiona pila inmutable de Deshacer y Rehacer acotada en profundidad', () => {
    let history = createUndoRedoState({ x: 10 });
    history = pushUndoSnapshot(history, { x: 50 });
    history = pushUndoSnapshot(history, { x: 120 });

    expect(history.present.x).toBe(120);
    expect(history.past).toHaveLength(2);

    history = stepUndo(history);
    expect(history.present.x).toBe(50);
    expect(history.future).toHaveLength(1);

    history = stepUndo(history);
    expect(history.present.x).toBe(10);

    history = stepRedo(history);
    expect(history.present.x).toBe(50);
  });
});
