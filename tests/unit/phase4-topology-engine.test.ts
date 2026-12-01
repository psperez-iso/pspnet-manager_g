import { describe, expect, it } from 'vitest';
import {
  computeDeterministicAutoLayout,
  createUndoRedoState,
  getRoleHierarchyRank,
  pushUndoSnapshot,
  stepRedo,
  stepUndo,
} from '../../src/domain/topology/topologyEngine';
import type { Device, Group } from '../../src/domain/models/entities';

describe('Fase 4 — Motor de auto-layout jerárquico, rendimiento >200 nodos y Undo/Redo', () => {
  it('ordena jerárquicamente routers encima de firewalls, switches, servidores e inversores', () => {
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
      mkDev('d-inv', 'Inverter 1', 'inverter'),
      mkDev('d-sw', 'SW-Core', 'switch'),
      mkDev('d-rtr', 'Router 2911', 'router'),
      mkDev('d-fw', 'Firewall', 'firewall'),
    ];

    const result = computeDeterministicAutoLayout({
      devices,
      groups: [],
      connections: [],
    });

    expect(result.nodeLayouts['d-rtr'].y).toBeLessThan(result.nodeLayouts['d-fw'].y);
    expect(result.nodeLayouts['d-fw'].y).toBeLessThan(result.nodeLayouts['d-sw'].y);
    expect(result.nodeLayouts['d-sw'].y).toBeLessThan(result.nodeLayouts['d-inv'].y);
  });

  it('calcula layout determinista para 240 dispositivos y 12 armarios en tiempo mínimo', () => {
    const now = '2026-12-01T10:00:00.000Z';
    const groups: Group[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `grp-${idx + 1}`,
      installationId: 'inst-240',
      name: `CT-${idx + 1}`,
      type: 'ct',
      collapsed: idx === 11, // Último grupo plegado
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

    expect(Object.keys(computed.nodeLayouts).length).toBe(252); // 240 equipos + 12 grupos
    expect(elapsedMs).toBeLessThan(200);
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
