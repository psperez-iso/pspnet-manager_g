import { DEFAULT_AUX_TABLE_COLUMNS, type ConnectionMediumType } from '../../domain/models/catalogs';
import type {
  BusSegmentVisual,
  CabinetVisualStyleOverride,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  DiagramLayerFlags,
  EdgeLayoutEntry,
  EdgeVisualStyleOverride,
  FreeRealisticLinkVisual,
  FreeRealisticNodeVisual,
  NodeLayoutEntry,
} from '../../domain/models/entities';
import {
  compactAndCenterMembersInsideCabinet,
  computeDeterministicAutoLayout,
  computeExpandedGroupEnvelope,
  computeSnapAlignAdjustment,
  resolveRootHostDeviceId,
  type SwitchVlanMembershipHint,
} from '../../domain/topology/topologyEngine';
import {
  computeNetworkFromIpAndPrefix,
  parseIpv4ToInt,
  resolveNetworkColor,
  sortByCorporateTechnicalIpv4Priority,
} from '../../domain/ipv4/ipv4Engine';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeText } from '../../utils/sanitize';
import { appActionUndoService } from '../appActionUndoService';
import { db, type PSPnetDatabase } from '../db';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface ClipboardDeviceItem {
  sourceDeviceId: string;
  offsetX: number;
  offsetY: number;
}

export interface DiagramClipboardPayload {
  copiedAt: string;
  items: ClipboardDeviceItem[];
}

const DEFAULT_DETAILED_FLAGS: DiagramLayerFlags = {
  simpleMode: false,
  showDeviceNames: true,
  showDeviceIps: true,
  showLineLabels: true,
  showVlans: true,
  showInterfaces: true,
  showSuggestedLinks: true,
  showNatIps: true,
  showUnconnectedDevices: true,
  showPlantFrames: true,
};

const DEFAULT_SIMPLE_FLAGS: DiagramLayerFlags = {
  simpleMode: true,
  showDeviceNames: false,
  showDeviceIps: false,
  showLineLabels: false,
  showVlans: false,
  showInterfaces: false,
  showSuggestedLinks: true,
  showNatIps: true,
  showUnconnectedDevices: true,
  showPlantFrames: true,
};

export function getDiagramModeNodeLayouts(
  diagram: Diagram,
  mode: DiagramCabinetViewMode
): Record<string, NodeLayoutEntry> {
  if (mode === 'without_cabinets') return diagram.nodeLayoutsNoCabinets ?? {};
  if (mode === 'simple') return diagram.nodeLayoutsSimple ?? {};
  return diagram.nodeLayouts ?? {};
}

export function getDiagramModeEdgeLayouts(
  diagram: Diagram,
  mode: DiagramCabinetViewMode
): Record<string, EdgeLayoutEntry> {
  if (mode === 'without_cabinets') {
    return diagram.edgeLayoutsNoCabinets ?? diagram.edgeLayouts ?? {};
  }
  if (mode === 'simple') return diagram.edgeLayoutsSimple ?? {};
  return diagram.edgeLayouts ?? {};
}

export function getDiagramModeLayerFlags(
  diagram: Diagram,
  mode: DiagramCabinetViewMode
): DiagramLayerFlags {
  if (mode === 'simple') {
    return {
      ...DEFAULT_SIMPLE_FLAGS,
      ...(diagram.layerFlagsSimple ?? {}),
    };
  }
  if (mode === 'without_cabinets') {
    return {
      ...DEFAULT_DETAILED_FLAGS,
      ...(diagram.layerFlagsNoCabinets ?? diagram.layerFlags ?? {}),
      simpleMode: false,
    };
  }
  return {
    ...DEFAULT_DETAILED_FLAGS,
    ...(diagram.layerFlags ?? {}),
    simpleMode: false,
  };
}

export function buildSharedDiagramVirtualKey(installationIds: string[]): string {
  const uniqueSorted = Array.from(new Set(installationIds.filter(Boolean))).sort();
  return `shared::${uniqueSorted.join('::')}`;
}

export class DiagramRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  private normalizeDiagram(d: Diagram): Diagram {
    return {
      ...d,
      viewMode: d.viewMode ?? 'with_cabinets',
      autoAdjustRouting: d.autoAdjustRouting ?? true,
      nodeLayouts: d.nodeLayouts ?? {},
      nodeLayoutsNoCabinets: d.nodeLayoutsNoCabinets ?? {},
      nodeLayoutsSimple: d.nodeLayoutsSimple ?? {},
      edgeLayouts: d.edgeLayouts ?? {},
      edgeLayoutsNoCabinets: d.edgeLayoutsNoCabinets ?? {},
      edgeLayoutsSimple: d.edgeLayoutsSimple ?? {},
      layerFlags: getDiagramModeLayerFlags(d, 'with_cabinets'),
      layerFlagsNoCabinets: getDiagramModeLayerFlags(d, 'without_cabinets'),
      layerFlagsSimple: getDiagramModeLayerFlags(d, 'simple'),
      freeRealisticNodes: d.freeRealisticNodes ?? [],
      freeRealisticLinks: d.freeRealisticLinks ?? [],
      clusterRealisticIcons: d.clusterRealisticIcons ?? {},
      cabinetStyles: d.cabinetStyles ?? {},
      plantFrameLabels: d.plantFrameLabels ?? {},
      lockedModes: d.lockedModes ?? {},
      unconfiguredInLockedModes: d.unconfiguredInLockedModes ?? {},
    };
  }

  private async orderInterconnectedPlantsChain(
    installationIds: string[]
  ): Promise<string[]> {
    if (installationIds.length <= 2) return [...installationIds];
    const idSet = new Set(installationIds);
    const allConns = await this.database.connections.toArray();
    const adj = new Map<string, Set<string>>();
    for (const id of installationIds) adj.set(id, new Set());

    for (const c of allConns) {
      const dst = c.targetInstallationId;
      if (
        (c.isInterPlantLink || (dst && dst !== c.installationId)) &&
        dst &&
        idSet.has(c.installationId) &&
        idSet.has(dst) &&
        c.installationId !== dst
      ) {
        adj.get(c.installationId)!.add(dst);
        adj.get(dst)!.add(c.installationId);
      }
    }

    // Empezar por un extremo de cadena (grado <= 1) para minimizar cruces entre plantas
    const sortedByDeg = [...installationIds].sort(
      (a, b) => (adj.get(a)?.size ?? 0) - (adj.get(b)?.size ?? 0)
    );
    const visited = new Set<string>();
    const ordered: string[] = [];

    for (const seed of sortedByDeg) {
      if (visited.has(seed)) continue;
      const queue = [seed];
      visited.add(seed);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        ordered.push(cur);
        const neighbors = Array.from(adj.get(cur) ?? []).sort(
          (a, b) => (adj.get(a)?.size ?? 0) - (adj.get(b)?.size ?? 0)
        );
        for (const nxt of neighbors) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
    }
    return ordered;
  }

  private decollideSinglePlantLayoutsInSharedView(params: {
    devices: Device[];
    groups: Array<{ id: string; hidden?: boolean; collapsed?: boolean }>;
    connections: Array<{ sourceDeviceId: string; targetDeviceId: string }>;
    layouts: Record<string, NodeLayoutEntry>;
    mode: DiagramCabinetViewMode;
    compactSimpleNodes: boolean;
    switchZoneCounts: Map<string, number>;
  }): void {
    const {
      devices,
      groups,
      connections,
      layouts,
      mode,
      compactSimpleNodes,
      switchZoneCounts,
    } = params;

    const visDevs = devices.filter((d) => !d.isHidden);
    const devMap = new Map(visDevs.map((d) => [d.id, d]));
    const rootDevs = visDevs.filter(
      (d) =>
        resolveRootHostDeviceId(d.id, devMap) === d.id &&
        !layouts[d.id]?.hidden
    );

    const childCountMap = new Map<string, number>();
    for (const d of visDevs) {
      if (d.parentDeviceId && devMap.has(d.parentDeviceId)) {
        const r = resolveRootHostDeviceId(d.id, devMap);
        if (r !== d.id) childCountMap.set(r, (childCountMap.get(r) ?? 0) + 1);
      }
    }

    const degMap = new Map<string, number>();
    for (const c of connections) {
      const s = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
      const t = resolveRootHostDeviceId(c.targetDeviceId, devMap);
      if (s === t) continue;
      degMap.set(s, (degMap.get(s) ?? 0) + 1);
      degMap.set(t, (degMap.get(t) ?? 0) + 1);
    }

    const getDevSize = (d: Device) => {
      const l = layouts[d.id];
      const isSw =
        d.role === 'switch' &&
        ((degMap.get(d.id) ?? 0) >= 2 || (switchZoneCounts.get(d.id) ?? 0) >= 2);
      if (mode === 'simple') {
        return {
          w: isSw ? 128 : 96 + (childCountMap.get(d.id) ?? 0) * 92,
          h: 108,
        };
      }
      if (compactSimpleNodes && !isSw) {
        return { w: 72, h: 72 };
      }
      const defSwW = (switchZoneCounts.get(d.id) ?? 0) >= 2 ? 620 : 480;
      return {
        w: l?.width ?? (isSw ? defSwW : 250),
        h: l?.height ?? (isSw ? 90 : 142 + (childCountMap.get(d.id) ?? 0) * 74),
      };
    };

    const separateBoxes = (
      boxIds: string[],
      getBoxSize: (id: string) => { w: number; h: number },
      gapX: number,
      gapY: number,
      onMoved?: (id: string, dx: number, dy: number) => void
    ) => {
      for (let pass = 0; pass < 6; pass += 1) {
        let changed = false;
        const sorted = [...boxIds].sort((a, b) => {
          const la = layouts[a];
          const lb = layouts[b];
          if (!la || !lb) return 0;
          return Math.abs(la.y - lb.y) > 30 ? la.y - lb.y : la.x - lb.x;
        });

        for (let i = 0; i < sorted.length; i += 1) {
          const idA = sorted[i];
          const la = layouts[idA];
          if (!la) continue;
          const sa = getBoxSize(idA);

          for (let j = i + 1; j < sorted.length; j += 1) {
            const idB = sorted[j];
            const lb = layouts[idB];
            if (!lb) continue;
            const sb = getBoxSize(idB);

            const overlapX =
              Math.min(la.x + sa.w + gapX, lb.x + sb.w + gapX) -
              Math.max(la.x, lb.x);
            const overlapY =
              Math.min(la.y + sa.h + gapY, lb.y + sb.h + gapY) -
              Math.max(la.y, lb.y);

            if (overlapX > gapX && overlapY > gapY) {
              const pushRight = la.x + sa.w + gapX - lb.x;
              const pushDown = la.y + sa.h + gapY - lb.y;
              if (pushRight <= pushDown * 1.35) {
                lb.x = Math.round(lb.x + pushRight);
                onMoved?.(idB, Math.round(pushRight), 0);
              } else {
                lb.y = Math.round(lb.y + pushDown);
                onMoved?.(idB, 0, Math.round(pushDown));
              }
              changed = true;
            }
          }
        }
        if (!changed) break;
      }
    };

    const visGroups =
      mode === 'with_cabinets' ? groups.filter((g) => !g.hidden) : [];
    const visGroupSet = new Set(visGroups.map((g) => g.id));

    if (mode === 'with_cabinets' && visGroups.length > 0) {
      // 1. Separar dispositivos dentro de cada armario y ceñir su envolvente
      for (const grp of visGroups) {
        if (grp.collapsed) continue;
        const members = rootDevs.filter((d) => d.groupId === grp.id && layouts[d.id]);
        separateBoxes(
          members.map((m) => m.id),
          (id) => getDevSize(devMap.get(id)!),
          30,
          26
        );
        const env = computeExpandedGroupEnvelope({
          groupId: grp.id,
          devices: rootDevs,
          layouts,
          degMap,
          childCountMap,
          forceTighten: true,
          compactMode: compactSimpleNodes,
        });
        if (env) {
          layouts[grp.id] = env;
        }
      }

      // 2. Separar armarios y equipos sin armario entre sí (trasladando solidariamente los miembros del armario)
      const topLevelIds = [
        ...visGroups.map((g) => g.id).filter((id) => Boolean(layouts[id])),
        ...rootDevs
          .filter((d) => (!d.groupId || !visGroupSet.has(d.groupId)) && layouts[d.id])
          .map((d) => d.id),
      ];

      separateBoxes(
        topLevelIds,
        (id) => {
          if (visGroupSet.has(id)) {
            const gl = layouts[id];
            const grpObj = visGroups.find((g) => g.id === id);
            return {
              w: grpObj?.collapsed ? 280 : gl?.width ?? 440,
              h: grpObj?.collapsed ? 82 : gl?.height ?? 290,
            };
          }
          return getDevSize(devMap.get(id)!);
        },
        48,
        42,
        (movedId, dx, dy) => {
          if (visGroupSet.has(movedId)) {
            for (const m of rootDevs) {
              if (m.groupId === movedId && layouts[m.id]) {
                layouts[m.id].x += dx;
                layouts[m.id].y += dy;
              }
            }
          }
        }
      );
    } else {
      separateBoxes(
        rootDevs.filter((d) => Boolean(layouts[d.id])).map((d) => d.id),
        (id) => getDevSize(devMap.get(id)!),
        mode === 'simple' ? 36 : 38,
        mode === 'simple' ? 34 : 36
      );
    }
  }

  /**
   * Garantiza exclusivamente en esquemas interconectados (`isSharedDiagram === true`) que:
   * 1. Todos los dispositivos y armarios de cada instalación permanezcan siempre dentro de su recuadro `plant::<instId>`.
   * 2. Ningún recuadro de instalación pueda encogerse dejando fuera equipos de su planta ni solaparse con el recuadro de otra planta vecina.
   */
  private async enforceSharedPlantContainmentAndNonOverlap(params: {
    sharedInstallationIds: string[];
    layouts: Record<string, NodeLayoutEntry>;
    mode: DiagramCabinetViewMode;
    compactSimpleNodes: boolean;
    resizedPlantFrameId?: string;
    tightenPlantFrameIds?: Set<string>;
  }): Promise<void> {
    const {
      sharedInstallationIds,
      layouts,
      mode,
      compactSimpleNodes,
      resizedPlantFrameId,
      tightenPlantFrameIds,
    } = params;

    const orderedIds = await this.orderInterconnectedPlantsChain(
      sharedInstallationIds
    );
    const [allDevs, allGrps, allConns] = await Promise.all([
      this.database.devices
        .where('installationId')
        .anyOf(orderedIds)
        .toArray(),
      this.database.groups
        .where('installationId')
        .anyOf(orderedIds)
        .toArray(),
      this.database.connections.toArray(),
    ]);

    const visDevs = allDevs.filter((d) => !d.isHidden);
    const devMap = new Map(visDevs.map((d) => [d.id, d]));

    const childCountMap = new Map<string, number>();
    for (const d of visDevs) {
      if (d.parentDeviceId && devMap.has(d.parentDeviceId)) {
        const r = resolveRootHostDeviceId(d.id, devMap);
        if (r !== d.id) childCountMap.set(r, (childCountMap.get(r) ?? 0) + 1);
      }
    }

    const degMap = new Map<string, number>();
    for (const c of allConns) {
      if (!devMap.has(c.sourceDeviceId) || !devMap.has(c.targetDeviceId)) {
        continue;
      }
      const s = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
      const t = resolveRootHostDeviceId(c.targetDeviceId, devMap);
      if (s === t) continue;
      degMap.set(s, (degMap.get(s) ?? 0) + 1);
      degMap.set(t, (degMap.get(t) ?? 0) + 1);
    }

    const padX = 48;
    const padTop = 82;
    const padBottom = 46;

    // 1. Mantener contención de cada dispositivo/armario dentro del recuadro `plant::<instId>`
    orderedIds.forEach((instId, pIdx) => {
      const frameKey = `plant::${instId}`;
      const plantDevs = visDevs.filter(
        (d) =>
          d.installationId === instId &&
          resolveRootHostDeviceId(d.id, devMap) === d.id &&
          !layouts[d.id]?.hidden
      );
      const plantGrps =
        mode === 'with_cabinets'
          ? allGrps.filter((g) => g.installationId === instId && !g.hidden)
          : [];
      const collapsedGrpIds = new Set(
        plantGrps.filter((g) => g.collapsed).map((g) => g.id)
      );

      // Si estamos en modo Con armarios, asegurar también que cada equipo con armario esté dentro de su armario
      if (mode === 'with_cabinets') {
        for (const grp of plantGrps) {
          if (grp.collapsed) continue;
          const gl = layouts[grp.id];
          if (!gl) continue;
          const gw = gl.width ?? 440;
          const gh = gl.height ?? 290;
          let gMinX = gl.x;
          let gMinY = gl.y;
          let gMaxX = gl.x + gw;
          let gMaxY = gl.y + gh;
          let expandedCab = false;

          for (const d of plantDevs) {
            if (d.groupId !== grp.id) continue;
            const dl = layouts[d.id];
            if (!dl) continue;
            const isSw = d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2;
            const dw = compactSimpleNodes && !isSw ? 72 : dl.width ?? (isSw ? 560 : 250);
            const dh =
              compactSimpleNodes && !isSw
                ? 72
                : dl.height ?? (isSw ? 90 : 142 + (childCountMap.get(d.id) ?? 0) * 74);

            if (dl.y < gl.y + 56) {
              dl.y = gl.y + 56;
            }
            if (dl.x < gMinX + 20) {
              gMinX = dl.x - 20;
              expandedCab = true;
            }
            if (dl.x + dw + 20 > gMaxX) {
              gMaxX = dl.x + dw + 20;
              expandedCab = true;
            }
            if (dl.y + dh + 20 > gMaxY) {
              gMaxY = dl.y + dh + 20;
              expandedCab = true;
            }
          }

          if (expandedCab) {
            layouts[grp.id] = {
              ...gl,
              x: Math.round(gMinX),
              y: Math.round(gMinY),
              width: Math.round(gMaxX - gMinX),
              height: Math.round(gMaxY - gMinY),
            };
          }
        }
      }

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const grp of plantGrps) {
        const gl = layouts[grp.id];
        if (!gl) continue;
        const gw = grp.collapsed ? 280 : gl.width ?? 440;
        const gh = grp.collapsed ? 82 : gl.height ?? 290;
        if (gl.x < minX) minX = gl.x;
        if (gl.y < minY) minY = gl.y;
        if (gl.x + gw > maxX) maxX = gl.x + gw;
        if (gl.y + gh > maxY) maxY = gl.y + gh;
      }

      for (const d of plantDevs) {
        if (d.groupId && collapsedGrpIds.has(d.groupId)) continue;
        const dl = layouts[d.id];
        if (!dl) continue;
        const isSw = d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2;
        const dw =
          mode === 'simple'
            ? isSw
              ? 128
              : 96 + (childCountMap.get(d.id) ?? 0) * 92
            : compactSimpleNodes && !isSw
              ? 72
              : dl.width ?? (isSw ? 560 : 250);
        const dh =
          mode === 'simple'
            ? 108
            : compactSimpleNodes && !isSw
              ? 72
              : dl.height ?? (isSw ? 90 : 142 + (childCountMap.get(d.id) ?? 0) * 74);

        if (dl.x < minX) minX = dl.x;
        if (dl.y < minY) minY = dl.y;
        if (dl.x + dw > maxX) maxX = dl.x + dw;
        if (dl.y + dh > maxY) maxY = dl.y + dh;
      }

      const curFrame = layouts[frameKey];
      if (!Number.isFinite(minX)) {
        if (!curFrame) {
          layouts[frameKey] = {
            entityId: frameKey,
            entityKind: 'plant_frame',
            x: 80 + pIdx * 960,
            y: 110,
            width: 520,
            height: 360,
            manualSize: false,
            hidden: false,
          };
        }
        return;
      }

      if (!curFrame) {
        layouts[frameKey] = {
          entityId: frameKey,
          entityKind: 'plant_frame',
          x: Math.round(minX - padX),
          y: Math.round(minY - padTop),
          width: Math.max(420, Math.round(maxX - minX + padX * 2)),
          height: Math.max(300, Math.round(maxY - minY + padTop + padBottom)),
          manualSize: false,
          hidden: false,
        };
        return;
      }

      // Impedir que ningún elemento suba a pisar la barra de título del marco de su instalación
      const minAllowedContentY = curFrame.y + 72;
      if (minY < minAllowedContentY && resizedPlantFrameId !== frameKey) {
        const pushDown = Math.round(minAllowedContentY - minY);
        for (const grp of plantGrps) {
          if (layouts[grp.id]) layouts[grp.id].y += pushDown;
        }
        for (const d of plantDevs) {
          if (layouts[d.id]) layouts[d.id].y += pushDown;
        }
        minY += pushDown;
        maxY += pushDown;
      }

      const reqLeft = Math.round(minX - padX);
      const reqTop = Math.round(minY - padTop);
      const reqRight = Math.round(maxX + padX);
      const reqBottom = Math.round(maxY + padBottom);

      const forceSnug = Boolean(tightenPlantFrameIds?.has(instId));
      if (forceSnug) {
        layouts[frameKey] = {
          ...curFrame,
          x: reqLeft,
          y: reqTop,
          width: Math.max(400, reqRight - reqLeft),
          height: Math.max(280, reqBottom - reqTop),
          manualSize: false,
        };
        return;
      }

      const curLeft = curFrame.x;
      const curTop = curFrame.y;
      const curRight = curFrame.x + (curFrame.width ?? 860);
      const curBottom = curFrame.y + (curFrame.height ?? 560);

      const finalLeft = Math.min(curLeft, reqLeft);
      const finalTop = Math.min(curTop, reqTop);
      const finalRight = Math.max(curRight, reqRight);
      const finalBottom = Math.max(curBottom, reqBottom);

      layouts[frameKey] = {
        ...curFrame,
        x: finalLeft,
        y: finalTop,
        width: Math.max(400, finalRight - finalLeft),
        height: Math.max(280, finalBottom - finalTop),
      };
    });

    // 2. Evitar solapamiento físico real entre recuadros `plant::` de distintas instalaciones (manteniendo pasillo compacto de 120 px)
    const minPlantCorridorGap = 120;
    const frameEntries = orderedIds
      .map((instId) => ({
        instId,
        frameKey: `plant::${instId}`,
        frame: layouts[`plant::${instId}`],
      }))
      .filter((x) => Boolean(x.frame))
      .sort((a, b) => a.frame.x - b.frame.x);

    for (let i = 0; i < frameEntries.length; i += 1) {
      const fa = frameEntries[i].frame;
      const faW = fa.width ?? 860;
      const faH = fa.height ?? 560;

      for (let j = i + 1; j < frameEntries.length; j += 1) {
        const entryB = frameEntries[j];
        const fb = entryB.frame;
        const fbW = fb.width ?? 860;
        const fbH = fb.height ?? 560;

        // Comprobar intersección real con margen vertical de 40 px y pasillo horizontal de 120 px
        const intersectsX =
          fa.x < fb.x + fbW + minPlantCorridorGap &&
          fb.x < fa.x + faW + minPlantCorridorGap;
        const intersectsY =
          fa.y < fb.y + fbH + 40 && fb.y < fa.y + faH + 40;

        if (intersectsX && intersectsY) {
          const shiftX = Math.round(fa.x + faW + minPlantCorridorGap - fb.x);
          if (shiftX > 0) {
            fb.x += shiftX;
            for (const d of visDevs) {
              if (d.installationId === entryB.instId && layouts[d.id]) {
                layouts[d.id].x += shiftX;
              }
            }
            for (const g of allGrps) {
              if (g.installationId === entryB.instId && layouts[g.id]) {
                layouts[g.id].x += shiftX;
              }
            }
          }
        }
      }
    }
  }

  private async computeSharedMultiPlantAutoLayout(
    installationIds: string[],
    mode: DiagramCabinetViewMode,
    existingLayouts: Record<string, NodeLayoutEntry>,
    compactSimpleNodes: boolean
  ): Promise<Record<string, NodeLayoutEntry>> {
    const orderedIds = await this.orderInterconnectedPlantsChain(
      installationIds
    );
    const combined: Record<string, NodeLayoutEntry> = {};
    let cursorX = 80;
    const plantGapX = 130;
    const padX = 48;
    const padTop = 84;
    const padBottom = 46;

    for (const instId of orderedIds) {
      const [devs, grps, conns, hints] = await Promise.all([
        this.database.devices.where('installationId').equals(instId).toArray(),
        this.database.groups.where('installationId').equals(instId).toArray(),
        this.database.connections
          .where('installationId')
          .equals(instId)
          .toArray(),
        this.buildMultiVlanHints(instId),
      ]);

      const intraConns = conns.filter(
        (c) =>
          !c.isInterPlantLink &&
          (!c.targetInstallationId || c.targetInstallationId === instId)
      );

      // IMPORTANTE: pasar únicamente el flag `hidden` (sin arrastrar coordenadas X/Y globales ni anchos manuales inflados)
      // para que cada planta calcule su geometría local limpia y ceñida antes de trasladarse a su columna `cursorX`!
      const cleanHiddenOnlyLayouts: Record<string, NodeLayoutEntry> = {};
      for (const d of devs) {
        if (existingLayouts[d.id]?.hidden) {
          cleanHiddenOnlyLayouts[d.id] = {
            entityId: d.id,
            entityKind: 'device',
            x: 0,
            y: 0,
            hidden: true,
          };
        }
      }

      const raw = computeDeterministicAutoLayout({
        devices: devs,
        groups: grps,
        connections: intraConns,
        existingLayouts: cleanHiddenOnlyLayouts,
        options: {
          viewMode: mode,
          compactSimpleNodes,
          vlanZoneHints: mode === 'simple' ? new Map() : hints.vlanZoneHints,
          switchZoneCounts:
            mode === 'simple' ? new Map() : hints.switchZoneCounts,
        },
      });

      const localAligned =
        mode === 'simple'
          ? raw.nodeLayouts
          : computeSnapAlignAdjustment({
              devices: devs,
              groups: grps,
              connections: intraConns,
              currentLayouts: raw.nodeLayouts,
              viewMode: mode,
              adjustCabinetsToo: mode === 'with_cabinets',
              compactSimpleNodes,
            });

      this.decollideSinglePlantLayoutsInSharedView({
        devices: devs,
        groups: grps,
        connections: intraConns,
        layouts: localAligned,
        mode,
        compactSimpleNodes,
        switchZoneCounts: hints.switchZoneCounts,
      });

      const visDevs = devs.filter((d) => !d.isHidden);
      const devMap = new Map(visDevs.map((d) => [d.id, d]));
      const childCountMap = new Map<string, number>();
      for (const d of visDevs) {
        if (d.parentDeviceId && devMap.has(d.parentDeviceId)) {
          const r = resolveRootHostDeviceId(d.id, devMap);
          if (r !== d.id) childCountMap.set(r, (childCountMap.get(r) ?? 0) + 1);
        }
      }
      const degMap = new Map<string, number>();
      for (const c of intraConns) {
        const s = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
        const t = resolveRootHostDeviceId(c.targetDeviceId, devMap);
        if (s === t) continue;
        degMap.set(s, (degMap.get(s) ?? 0) + 1);
        degMap.set(t, (degMap.get(t) ?? 0) + 1);
      }

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const [eid, e] of Object.entries(localAligned)) {
        if (e.hidden) continue;
        let ew = e.width;
        let eh = e.height;
        if (!ew || !eh) {
          if (e.entityKind === 'group') {
            ew = ew ?? 440;
            eh = eh ?? 290;
          } else {
            const dObj = devMap.get(eid);
            const isSw =
              dObj?.role === 'switch' &&
              ((degMap.get(eid) ?? 0) >= 2 ||
                (hints.switchZoneCounts.get(eid) ?? 0) >= 2);
            if (mode === 'simple') {
              ew = ew ?? (isSw ? 128 : 96 + (childCountMap.get(eid) ?? 0) * 92);
              eh = eh ?? 108;
            } else if (compactSimpleNodes && !isSw) {
              ew = ew ?? 72;
              eh = eh ?? 72;
            } else {
              const defSwW =
                (hints.switchZoneCounts.get(eid) ?? 0) >= 2 ? 620 : 480;
              ew = ew ?? (isSw ? defSwW : 250);
              eh =
                eh ??
                (isSw ? 90 : 142 + (childCountMap.get(eid) ?? 0) * 74);
            }
          }
        }
        if (e.x < minX) minX = e.x;
        if (e.y < minY) minY = e.y;
        if (e.x + ew > maxX) maxX = e.x + ew;
        if (e.y + eh > maxY) maxY = e.y + eh;
      }

      if (!Number.isFinite(minX)) {
        minX = 0;
        minY = 120;
        maxX = 400;
        maxY = 380;
      }

      const shiftX = Math.round(cursorX + padX - minX);
      const shiftY = Math.round(110 + padTop - minY);

      for (const [k, entry] of Object.entries(localAligned)) {
        combined[k] = {
          ...entry,
          x: entry.x + shiftX,
          y: entry.y + shiftY,
        };
      }

      const frameW = Math.max(420, Math.round(maxX - minX + padX * 2));
      const frameH = Math.max(300, Math.round(maxY - minY + padTop + padBottom));
      const frameKey = `plant::${instId}`;

      combined[frameKey] = {
        entityId: frameKey,
        entityKind: 'plant_frame',
        x: Math.round(cursorX),
        y: 110,
        width: frameW,
        height: frameH,
        manualSize: false,
        hidden: false,
      };

      cursorX += combined[frameKey].width! + plantGapX;
    }

    return combined;
  }

  /**
   * Obtiene o inicializa el esquema conjunto independiente de un grupo de instalaciones interconectadas.
   * Sus 3 modos (Con armarios, Sin armarios y Simple) y sus posiciones/bloqueos son 100 % independientes
   * de los esquemas individuales de cada instalación.
   */
  async getOrCreateSharedDiagram(installationIds: string[]): Promise<Diagram> {
    const sortedIds = Array.from(new Set(installationIds.filter(Boolean))).sort();
    const virtualKey = buildSharedDiagramVirtualKey(sortedIds);

    const existingList = await this.database.diagrams
      .where('installationId')
      .equals(virtualKey)
      .toArray();
    const found = existingList[0];
    if (found) {
      return this.normalizeDiagram(found);
    }

    const instObjs = await this.database.installations
      .where('id')
      .anyOf(sortedIds)
      .toArray();
    const titleNames = instObjs.map((i) => i.name).join(' + ');

    const [layoutWithCabs, layoutNoCabs, layoutSimple] = await Promise.all([
      this.computeSharedMultiPlantAutoLayout(
        sortedIds,
        'with_cabinets',
        {},
        false
      ),
      this.computeSharedMultiPlantAutoLayout(
        sortedIds,
        'without_cabinets',
        {},
        false
      ),
      this.computeSharedMultiPlantAutoLayout(sortedIds, 'simple', {}, true),
    ]);

    const now = nowIso();
    const created: Diagram = {
      id: generateId(),
      installationId: virtualKey,
      name: `Esquema interconectado — ${titleNames || 'Red compartida'}`,
      isPrimary: false,
      isSharedDiagram: true,
      sharedInstallationIds: sortedIds,
      plantFrameLabels: {},
      viewport: { x: 0, y: 0, zoom: 0.72 },
      viewMode: 'with_cabinets',
      autoAdjustRouting: true,
      nodeLayouts: layoutWithCabs,
      nodeLayoutsNoCabinets: layoutNoCabs,
      nodeLayoutsSimple: layoutSimple,
      busSegments: [],
      edgeLayouts: {},
      edgeLayoutsNoCabinets: {},
      edgeLayoutsSimple: {},
      auxTableConfig: {
        visible: false,
        x: 40,
        y: 40,
        width: 680,
        height: 290,
        columns: [...DEFAULT_AUX_TABLE_COLUMNS],
      },
      layerFlags: { ...DEFAULT_DETAILED_FLAGS, showPlantFrames: true },
      layerFlagsNoCabinets: {
        ...DEFAULT_DETAILED_FLAGS,
        showPlantFrames: true,
      },
      layerFlagsSimple: { ...DEFAULT_SIMPLE_FLAGS, showPlantFrames: true },
      lockedModes: {},
      unconfiguredInLockedModes: {},
      createdAt: now,
      updatedAt: now,
    };

    if (!this.database.isReadOnly()) {
      await this.database.diagrams.put(created);
    }
    return this.normalizeDiagram(created);
  }

  async renamePlantFrameInDiagram(
    diagramId: string,
    targetInstallationId: string,
    nextTitle: string
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');
    const clean = sanitizeText(nextTitle);
    const nextMap = { ...(existing.plantFrameLabels ?? {}) };
    if (clean) nextMap[targetInstallationId] = clean;
    else delete nextMap[targetInstallationId];

    const updated = this.normalizeDiagram({
      ...existing,
      plantFrameLabels: nextMap,
      updatedAt: nowIso(),
    });
    await this.database.diagrams.put(updated);
    return updated;
  }

  /**
   * Ciñe y ajusta el recuadro `plant::<targetInstallationId>` exactamente alrededor de los dispositivos
   * y armarios que alberga esa instalación en el modo activo del esquema interconectado.
   */
  async compactPlantFrameInSharedDiagram(
    diagramId: string,
    targetInstallationId: string,
    targetViewMode?: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        'Ceñir recuadro de instalación en esquema interconectado'
      );
    }
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);
    const mode = targetViewMode ?? existing.viewMode ?? 'with_cabinets';
    if (existing.lockedModes?.[mode] || !existing.isSharedDiagram) {
      return existing;
    }

    const nextLayouts = { ...getDiagramModeNodeLayouts(existing, mode) };
    const modeFlags = getDiagramModeLayerFlags(existing, mode);
    const compactSimpleNodes =
      mode === 'simple' ||
      (!modeFlags.showDeviceNames && !modeFlags.showDeviceIps);

    // Si estamos en modo Con armarios, ceñir primero los armarios desplegados de esa instalación para un ajuste limpio
    if (mode === 'with_cabinets') {
      const [pDevs, pGrps, pConns] = await Promise.all([
        this.database.devices
          .where('installationId')
          .equals(targetInstallationId)
          .toArray(),
        this.database.groups
          .where('installationId')
          .equals(targetInstallationId)
          .toArray(),
        this.database.connections
          .where('installationId')
          .equals(targetInstallationId)
          .toArray(),
      ]);
      const visDevs = pDevs.filter((d) => !d.isHidden);
      const devMap = new Map(visDevs.map((d) => [d.id, d]));
      const rootDevs = visDevs.filter(
        (d) => resolveRootHostDeviceId(d.id, devMap) === d.id
      );
      const childCountMap = new Map<string, number>();
      for (const d of visDevs) {
        if (d.parentDeviceId && devMap.has(d.parentDeviceId)) {
          const r = resolveRootHostDeviceId(d.id, devMap);
          if (r !== d.id) childCountMap.set(r, (childCountMap.get(r) ?? 0) + 1);
        }
      }
      const degMap = new Map<string, number>();
      for (const c of pConns) {
        const s = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
        const t = resolveRootHostDeviceId(c.targetDeviceId, devMap);
        if (s === t) continue;
        degMap.set(s, (degMap.get(s) ?? 0) + 1);
        degMap.set(t, (degMap.get(t) ?? 0) + 1);
      }

      for (const grp of pGrps.filter((g) => !g.hidden && !g.collapsed)) {
        const env = computeExpandedGroupEnvelope({
          groupId: grp.id,
          devices: rootDevs,
          layouts: nextLayouts,
          degMap,
          childCountMap,
          forceTighten: true,
          compactMode: compactSimpleNodes,
        });
        if (env) {
          nextLayouts[grp.id] = env;
        }
      }
    }

    await this.enforceSharedPlantContainmentAndNonOverlap({
      sharedInstallationIds: existing.sharedInstallationIds ?? [
        targetInstallationId,
      ],
      layouts: nextLayouts,
      mode,
      compactSimpleNodes,
      tightenPlantFrameIds: new Set([targetInstallationId]),
    });

    const updated = this.normalizeDiagram({
      ...existing,
      ...(mode === 'simple'
        ? { nodeLayoutsSimple: nextLayouts }
        : mode === 'without_cabinets'
          ? { nodeLayoutsNoCabinets: nextLayouts }
          : { nodeLayouts: nextLayouts }),
      updatedAt: nowIso(),
    });
    await this.database.diagrams.put(updated);
    return updated;
  }

  async getOrCreatePrimaryDiagram(installationId: string): Promise<Diagram> {
    const existingList = await this.database.diagrams
      .where('installationId')
      .equals(installationId)
      .toArray();

    const primary = existingList.find((d) => d.isPrimary) ?? existingList[0];
    if (primary) {
      return this.normalizeDiagram(primary);
    }

    this.database.assertWritable();
    const inst = await this.database.installations.get(installationId);
    if (!inst) {
      throw new Error('La instalación solicitada no existe.');
    }

    const now = nowIso();
    const created: Diagram = {
      id: generateId(),
      installationId,
      name: `Esquema principal — ${inst.name}`,
      isPrimary: true,
      viewport: { x: 0, y: 0, zoom: 0.85 },
      viewMode: 'with_cabinets',
      autoAdjustRouting: true,
      nodeLayouts: {},
      nodeLayoutsNoCabinets: {},
      nodeLayoutsSimple: {},
      busSegments: [],
      edgeLayouts: {},
      edgeLayoutsNoCabinets: {},
      edgeLayoutsSimple: {},
      auxTableConfig: {
        visible: false,
        x: 40,
        y: 40,
        width: 640,
        height: 270,
        columns: [...DEFAULT_AUX_TABLE_COLUMNS],
      },
      layerFlags: { ...DEFAULT_DETAILED_FLAGS },
      layerFlagsNoCabinets: { ...DEFAULT_DETAILED_FLAGS },
      layerFlagsSimple: { ...DEFAULT_SIMPLE_FLAGS },
      lockedModes: {},
      unconfiguredInLockedModes: {},
      createdAt: now,
      updatedAt: now,
    };

    await this.database.diagrams.add(created);
    return created;
  }

  async saveViewport(
    diagramId: string,
    viewport: { x: number; y: number; zoom: number }
  ): Promise<void> {
    if (this.database.isReadOnly()) return;
    await this.database.transaction('rw', this.database.diagrams, async () => {
      const existing = await this.database.diagrams.get(diagramId);
      if (!existing) return;
      await this.database.diagrams.put({
        ...existing,
        viewport: {
          x: Math.round(viewport.x * 100) / 100,
          y: Math.round(viewport.y * 100) / 100,
          zoom: Math.round(viewport.zoom * 1000) / 1000,
        },
      });
    });
  }

  async setViewMode(
    diagramId: string,
    viewMode: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;
    await this.database.transaction('rw', this.database.diagrams, async () => {
      const existing = await this.database.diagrams.get(diagramId);
      if (!existing) throw new Error('Esquema no encontrado.');
      updated = this.normalizeDiagram({
        ...existing,
        viewMode,
        updatedAt: nowIso(),
      });
      await this.database.diagrams.put(updated);
    });
    return updated;
  }

  async setModeValidationLock(
    diagramId: string,
    mode: DiagramCabinetViewMode,
    locked: boolean
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        locked
          ? `Validación y bloqueo de esquema (${mode})`
          : `Desbloqueo de esquema (${mode})`
      );
    }
    let updated!: Diagram;
    await this.database.transaction('rw', this.database.diagrams, async () => {
      const existing = await this.database.diagrams.get(diagramId);
      if (!existing) throw new Error('Esquema no encontrado.');

      const norm = this.normalizeDiagram(existing);
      const nextLocked = { ...(norm.lockedModes ?? {}), [mode]: locked };
      const nextUnconf = { ...(norm.unconfiguredInLockedModes ?? {}) };
      if (!locked) {
        nextUnconf[mode] = [];
      }

      updated = {
        ...norm,
        lockedModes: nextLocked,
        unconfiguredInLockedModes: nextUnconf,
        updatedAt: nowIso(),
      };
      await this.database.diagrams.put(updated);
    });
    return updated;
  }

  async dismissLockedUnconfiguredNotice(
    diagramId: string,
    mode: DiagramCabinetViewMode
  ): Promise<void> {
    if (this.database.isReadOnly()) return;
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) return;
    const norm = this.normalizeDiagram(existing);
    const nextUnconf = { ...(norm.unconfiguredInLockedModes ?? {}), [mode]: [] };
    const updated: Diagram = {
      ...norm,
      unconfiguredInLockedModes: nextUnconf,
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
  }

  async setAutoAdjustRouting(
    diagramId: string,
    enabled: boolean
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const updated = this.normalizeDiagram({
      ...existing,
      autoAdjustRouting: enabled,
      updatedAt: nowIso(),
    });
    await this.database.diagrams.put(updated);
    return updated;
  }

  async updateLayerFlags(
    diagramId: string,
    patch: Partial<DiagramLayerFlags>,
    targetMode?: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;
    await this.database.transaction('rw', this.database.diagrams, async () => {
      const existing = await this.database.diagrams.get(diagramId);
      if (!existing) throw new Error('Esquema no encontrado.');

      const norm = this.normalizeDiagram(existing);
      const mode = targetMode ?? norm.viewMode ?? 'with_cabinets';
      const currentFlags = getDiagramModeLayerFlags(norm, mode);
      const mergedFlags: DiagramLayerFlags = {
        ...currentFlags,
        ...patch,
      };

      updated = {
        ...norm,
        ...(mode === 'simple'
          ? { layerFlagsSimple: mergedFlags }
          : mode === 'without_cabinets'
            ? { layerFlagsNoCabinets: mergedFlags }
            : { layerFlags: mergedFlags }),
        updatedAt: nowIso(),
      };
      await this.database.diagrams.put(updated);
    });
    return updated;
  }

  async updateAuxTableConfig(
    diagramId: string,
    patch: Partial<Diagram['auxTableConfig']>
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const updated = this.normalizeDiagram({
      ...existing,
      auxTableConfig: {
        ...existing.auxTableConfig,
        ...patch,
      },
      updatedAt: nowIso(),
    });
    await this.database.diagrams.put(updated);
    return updated;
  }

  async updateNodePositions(
    diagramId: string,
    updates: Array<{
      entityId: string;
      entityKind: 'device' | 'group' | 'bus' | 'free' | 'plant_frame';
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      manualSize?: boolean;
    }>,
    targetViewMode?: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const rawExisting = await this.database.diagrams.get(diagramId);
        if (!rawExisting) throw new Error('Esquema no encontrado.');
        const existing = this.normalizeDiagram(rawExisting);

        const mode = targetViewMode ?? existing.viewMode ?? 'with_cabinets';
        if (existing.lockedModes?.[mode]) {
          updated = existing;
          return;
        }

        const baseMap = { ...getDiagramModeNodeLayouts(existing, mode) };
        const nextBuses = existing.busSegments.map((b) => ({ ...b }));
        const nextFreeNodes = (existing.freeRealisticNodes ?? []).map((fn) => ({
          ...fn,
          positionsByMode: { ...(fn.positionsByMode ?? {}) },
        }));

        for (const item of updates) {
          if (item.entityKind === 'free') {
            const fIdx = nextFreeNodes.findIndex((fn) => fn.id === item.entityId);
            if (fIdx >= 0) {
              const curPos = nextFreeNodes[fIdx].positionsByMode[mode] ?? {
                x: 180,
                y: 120,
              };
              nextFreeNodes[fIdx].positionsByMode[mode] = {
                x: item.x !== undefined ? Math.round(item.x) : curPos.x,
                y: item.y !== undefined ? Math.round(item.y) : curPos.y,
              };
            }
            continue;
          }
          if (item.entityKind === 'bus') {
            const busIdx = nextBuses.findIndex((b) => b.id === item.entityId);
            if (busIdx >= 0) {
              if (item.x !== undefined) nextBuses[busIdx].x = Math.round(item.x);
              if (item.y !== undefined) nextBuses[busIdx].y = Math.round(item.y);
              if (item.width !== undefined) {
                nextBuses[busIdx].width = Math.max(200, Math.round(item.width));
              }
            }
            continue;
          }

          const prev = baseMap[item.entityId];
          const rx = item.x !== undefined ? Math.round(item.x) : prev?.x ?? 100;
          const ry = item.y !== undefined ? Math.round(item.y) : prev?.y ?? 100;
          const rw =
            item.width !== undefined ? Math.round(item.width) : prev?.width;
          const rh =
            item.height !== undefined ? Math.round(item.height) : prev?.height;

          const nextManualSize =
            item.manualSize !== undefined
              ? item.manualSize
              : item.width !== undefined || item.height !== undefined
                ? true
                : prev?.manualSize ?? false;

          baseMap[item.entityId] = {
            entityId: item.entityId,
            entityKind: item.entityKind,
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            manualSize: nextManualSize,
            hidden: prev?.hidden ?? false,
          };
        }

        if (
          existing.isSharedDiagram &&
          existing.sharedInstallationIds &&
          existing.sharedInstallationIds.length > 0
        ) {
          const modeFlags = getDiagramModeLayerFlags(existing, mode);
          const compactSimpleNodes =
            mode === 'simple' ||
            (!modeFlags.showDeviceNames && !modeFlags.showDeviceIps);
          const resizedFrame = updates.find(
            (u) =>
              u.entityKind === 'plant_frame' &&
              (u.width !== undefined || u.height !== undefined)
          )?.entityId;
          await this.enforceSharedPlantContainmentAndNonOverlap({
            sharedInstallationIds: existing.sharedInstallationIds,
            layouts: baseMap,
            mode,
            compactSimpleNodes,
            resizedPlantFrameId: resizedFrame,
          });
        }

        if (
          mode === 'with_cabinets' &&
          updates.some(
            (u) =>
              u.entityKind === 'device' &&
              (u.x !== undefined || u.y !== undefined)
          )
        ) {
          const allDevs = await this.database.devices
            .where('installationId')
            .equals(existing.installationId)
            .toArray();
          const touchedGroupIds = new Set<string>();
          for (const u of updates) {
            if (u.entityKind === 'device') {
              const dv = allDevs.find((d) => d.id === u.entityId);
              if (dv?.groupId) touchedGroupIds.add(dv.groupId);
            }
          }
          const allConns = await this.database.connections
            .where('installationId')
            .equals(existing.installationId)
            .toArray();
          const degMap = new Map<string, number>();
          for (const c of allConns) {
            degMap.set(c.sourceDeviceId, (degMap.get(c.sourceDeviceId) ?? 0) + 1);
            degMap.set(c.targetDeviceId, (degMap.get(c.targetDeviceId) ?? 0) + 1);
          }
          const childCountMap = new Map<string, number>();
          for (const d of allDevs) {
            if (d.parentDeviceId) {
              childCountMap.set(
                d.parentDeviceId,
                (childCountMap.get(d.parentDeviceId) ?? 0) + 1
              );
            }
          }

          const flags = getDiagramModeLayerFlags(existing, mode);
          const compactMode = !flags.showDeviceNames && !flags.showDeviceIps;

          for (const gId of touchedGroupIds) {
            const grp = await this.database.groups.get(gId);
            if (grp && !grp.collapsed && !grp.hidden) {
              const env = computeExpandedGroupEnvelope({
                groupId: gId,
                devices: allDevs,
                layouts: baseMap,
                degMap,
                childCountMap,
                compactMode,
              });
              if (env) {
                baseMap[gId] = env;
              }
            }
          }
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Modificación de disposición o tamaño en esquema'
        );

        const movedDevIds = new Set(
          updates.filter((u) => u.entityKind === 'device').map((u) => u.entityId)
        );
        const curEdges = { ...getDiagramModeEdgeLayouts(existing, mode) };
        if (movedDevIds.size > 0 && Object.keys(curEdges).length > 0) {
          const allConns = await this.database.connections
            .where('installationId')
            .equals(existing.installationId)
            .toArray();
          const allDevsForRoots = await this.database.devices
            .where('installationId')
            .equals(existing.installationId)
            .toArray();
          const dMap = new Map(allDevsForRoots.map((d) => [d.id, d]));
          for (const c of allConns) {
            const sr = resolveRootHostDeviceId(c.sourceDeviceId, dMap);
            const tr = resolveRootHostDeviceId(c.targetDeviceId, dMap);
            if (movedDevIds.has(sr) || movedDevIds.has(tr)) {
              delete curEdges[c.id];
            }
          }
        }

        updated = {
          ...existing,
          ...(mode === 'simple'
            ? { nodeLayoutsSimple: baseMap, edgeLayoutsSimple: curEdges }
            : mode === 'without_cabinets'
              ? { nodeLayoutsNoCabinets: baseMap, edgeLayoutsNoCabinets: curEdges }
              : { nodeLayouts: baseMap, edgeLayouts: curEdges }),
          busSegments: nextBuses,
          freeRealisticNodes: nextFreeNodes,
          updatedAt: nowIso(),
        };

        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  /**
   * Actualiza el estilo visual (color, grosor, trazo, animación o posición de etiqueta a lo largo de la línea)
   * afectando EXCLUSIVAMENTE a esa línea y a ese modo de esquema.
   */
  async updateEdgeVisualStyle(
    diagramId: string,
    edgeId: string,
    mode: DiagramCabinetViewMode,
    stylePatch: Partial<EdgeVisualStyleOverride>,
    freeLinkLabelPatch?: string
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);
    if (existing.lockedModes?.[mode]) return existing;

    if (edgeId.startsWith('freelink-')) {
      const nextLinks = (existing.freeRealisticLinks ?? []).map((lk) => {
        if (lk.id !== edgeId) return lk;
        const prevModeStyle = lk.styleByMode?.[mode] ?? {};
        const mergedStyle: EdgeVisualStyleOverride = {
          ...prevModeStyle,
          ...stylePatch,
        };
        return {
          ...lk,
          ...(freeLinkLabelPatch !== undefined
            ? { label: sanitizeText(freeLinkLabelPatch) || undefined }
            : {}),
          styleByMode: {
            ...(lk.styleByMode ?? {}),
            [mode]: mergedStyle,
          },
        };
      });
      const updated: Diagram = {
        ...existing,
        freeRealisticLinks: nextLinks,
        updatedAt: nowIso(),
      };
      await this.database.diagrams.put(updated);
      return updated;
    }

    const currentEdges = { ...getDiagramModeEdgeLayouts(existing, mode) };
    const prevEntry = currentEdges[edgeId] ?? { connectionId: edgeId };
    currentEdges[edgeId] = {
      ...prevEntry,
      styleOverride: {
        ...(prevEntry.styleOverride ?? {}),
        ...stylePatch,
      },
    };

    const updated: Diagram = {
      ...existing,
      ...(mode === 'simple'
        ? { edgeLayoutsSimple: currentEdges }
        : mode === 'without_cabinets'
          ? { edgeLayoutsNoCabinets: currentEdges }
          : { edgeLayouts: currentEdges }),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  /**
   * Restaura el estilo visual automático y la posición predeterminada de las etiquetas de una línea en un modo concreto.
   */
  async resetEdgeVisualStyle(
    diagramId: string,
    edgeId: string,
    mode: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);
    if (existing.lockedModes?.[mode]) return existing;

    if (edgeId.startsWith('freelink-')) {
      const nextLinks = (existing.freeRealisticLinks ?? []).map((lk) => {
        if (lk.id !== edgeId) return lk;
        const nextByMode = { ...(lk.styleByMode ?? {}) };
        delete nextByMode[mode];
        return { ...lk, styleByMode: nextByMode };
      });
      const updated: Diagram = {
        ...existing,
        freeRealisticLinks: nextLinks,
        updatedAt: nowIso(),
      };
      await this.database.diagrams.put(updated);
      return updated;
    }

    const currentEdges = { ...getDiagramModeEdgeLayouts(existing, mode) };
    if (currentEdges[edgeId]) {
      const copy = { ...currentEdges[edgeId] };
      delete copy.styleOverride;
      currentEdges[edgeId] = copy;
    }

    const updated: Diagram = {
      ...existing,
      ...(mode === 'simple'
        ? { edgeLayoutsSimple: currentEdges }
        : mode === 'without_cabinets'
          ? { edgeLayoutsNoCabinets: currentEdges }
          : { edgeLayouts: currentEdges }),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  /**
   * Guarda o restaura el icono realista 3D de un conjunto agrupado (ej. Conjunto Trackers, Conjunto Inversores)
   * afectando EXCLUSIVAMENTE a este parque en el modo Esquema Simple.
   */
  /**
   * Actualiza el estilo visual (color, borde, grosor y relleno) de un recuadro de armario de forma independiente,
   * o lo replica opcionalmente a todos los recuadros de armarios de este mismo esquema/instalación.
   */
  async updateCabinetVisualStyle(
    diagramId: string,
    params: {
      groupId: string;
      style: CabinetVisualStyleOverride | null;
      applyToAllGroupIds?: string[];
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        params.applyToAllGroupIds
          ? 'Aplicar estilo a todos los armarios del esquema'
          : 'Editar estilo de recuadro de armario'
      );
    }
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const nextStyles = { ...(existing.cabinetStyles ?? {}) };
    const targetIds =
      params.applyToAllGroupIds && params.applyToAllGroupIds.length > 0
        ? params.applyToAllGroupIds
        : [params.groupId];

    for (const gid of targetIds) {
      if (!params.style) {
        delete nextStyles[gid];
      } else {
        const hasAny =
          Boolean(params.style.colorHex) ||
          Boolean(params.style.borderStyle) ||
          params.style.borderWidth !== undefined ||
          params.style.fillOpacityPercent !== undefined;
        if (hasAny) {
          nextStyles[gid] = { ...params.style };
        } else {
          delete nextStyles[gid];
        }
      }
    }

    const updated: Diagram = {
      ...existing,
      cabinetStyles: nextStyles,
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async updateClusterRealisticIcon(
    diagramId: string,
    clusterKey: string,
    iconSpec?: string
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const nextClusterIcons = { ...(existing.clusterRealisticIcons ?? {}) };
    if (iconSpec && iconSpec.trim()) {
      nextClusterIcons[clusterKey] = iconSpec.trim();
    } else {
      delete nextClusterIcons[clusterKey];
    }

    const updated: Diagram = {
      ...existing,
      clusterRealisticIcons: nextClusterIcons,
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async saveEdgeManualHandles(
    diagramId: string,
    connectionId: string,
    patch: { manualSourceHandle?: string; manualTargetHandle?: string },
    targetMode?: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);
    const mode = targetMode ?? existing.viewMode ?? 'with_cabinets';
    if (existing.lockedModes?.[mode]) return existing;

    const currentEdges = { ...getDiagramModeEdgeLayouts(existing, mode) };
    const prev = currentEdges[connectionId] ?? { connectionId };
    currentEdges[connectionId] = {
      ...prev,
      ...patch,
    };

    const updated: Diagram = {
      ...existing,
      ...(mode === 'simple'
        ? { edgeLayoutsSimple: currentEdges }
        : mode === 'without_cabinets'
          ? { edgeLayoutsNoCabinets: currentEdges }
          : { edgeLayouts: currentEdges }),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  private async buildMultiVlanHints(installationId: string): Promise<{
    vlanZoneHints: Map<string, SwitchVlanMembershipHint>;
    switchZoneCounts: Map<string, number>;
  }> {
    const [devices, ips, networks, conns] = await Promise.all([
      this.database.devices
        .where('installationId')
        .equals(installationId)
        .toArray(),
      this.database.ipAddresses
        .where('installationId')
        .equals(installationId)
        .toArray(),
      this.database.networks
        .where('installationId')
        .equals(installationId)
        .toArray(),
      this.database.connections
        .where('installationId')
        .equals(installationId)
        .toArray(),
    ]);

    const visDevs = devices.filter((d) => !d.isHidden);
    const devMap = new Map(visDevs.map((d) => [d.id, d]));
    const netMap = new Map(networks.map((n) => [n.id, n]));

    const subnetsByDev = new Map<string, string[]>();
    for (const ip of ips) {
      const assoc = ip.networkId ? netMap.get(ip.networkId) : undefined;
      const ipInt = parseIpv4ToInt(ip.address);
      const cidr =
        assoc?.cidr ??
        (ipInt !== null
          ? computeNetworkFromIpAndPrefix(ipInt, ip.prefixLength).canonicalCidr
          : ip.address);
      const arr = subnetsByDev.get(ip.deviceId) ?? [];
      if (!arr.includes(cidr)) {
        arr.push(cidr);
        subnetsByDev.set(ip.deviceId, arr);
      }
    }

    const switchZoneCounts = new Map<string, number>();
    const switchSubnetsMap = new Map<string, string[]>();

    for (const d of visDevs) {
      if (d.role === 'switch') {
        const subs = sortByCorporateTechnicalIpv4Priority(
          subnetsByDev.get(d.id) ?? [],
          (cidr) => cidr
        ).slice(0, 3);
        if (subs.length >= 2) {
          switchZoneCounts.set(d.id, subs.length);
          switchSubnetsMap.set(d.id, subs);
        }
      }
    }

    const vlanZoneHints = new Map<string, SwitchVlanMembershipHint>();
    for (const c of conns) {
      const sRoot = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
      const tRoot = resolveRootHostDeviceId(c.targetDeviceId, devMap);
      if (sRoot === tRoot) continue;

      const checkPair = (swRoot: string, peerDevId: string, peerRoot: string) => {
        const swSubs = switchSubnetsMap.get(swRoot);
        if (!swSubs) return;
        const peerSubs = [
          ...(subnetsByDev.get(peerDevId) ?? []),
          ...(peerRoot !== peerDevId ? subnetsByDev.get(peerRoot) ?? [] : []),
        ];
        for (const ps of peerSubs) {
          const zIdx = swSubs.indexOf(ps);
          if (zIdx >= 0) {
            vlanZoneHints.set(peerRoot, {
              switchId: swRoot,
              zoneIndex: zIdx,
              totalZones: swSubs.length,
            });
            return;
          }
        }
      };

      checkPair(sRoot, c.targetDeviceId, tRoot);
      checkPair(tRoot, c.sourceDeviceId, sRoot);
    }

    return { vlanZoneHints, switchZoneCounts };
  }

  async runAutoLayout(
    diagramId: string,
    options?: {
      viewMode?: DiagramCabinetViewMode;
      preserveManualHandles?: boolean;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const rawExisting = await this.database.diagrams.get(diagramId);
        if (!rawExisting) throw new Error('Esquema no encontrado.');
        const existing = this.normalizeDiagram(rawExisting);

        const mode = options?.viewMode ?? existing.viewMode ?? 'with_cabinets';
        if (existing.lockedModes?.[mode]) {
          updated = existing;
          return;
        }

        const preserveHandles = options?.preserveManualHandles ?? false;

        const currentMap = getDiagramModeNodeLayouts(existing, mode);
        const modeFlags = getDiagramModeLayerFlags(existing, mode);
        const compactSimpleNodes =
          mode === 'simple' ||
          (!modeFlags.showDeviceNames && !modeFlags.showDeviceIps);

        let fineAligned: Record<string, NodeLayoutEntry>;
        if (
          existing.isSharedDiagram &&
          existing.sharedInstallationIds &&
          existing.sharedInstallationIds.length > 0
        ) {
          fineAligned = await this.computeSharedMultiPlantAutoLayout(
            existing.sharedInstallationIds,
            mode,
            currentMap,
            compactSimpleNodes
          );
        } else {
          const [devices, groups, connections, hints] = await Promise.all([
            this.database.devices
              .where('installationId')
              .equals(existing.installationId)
              .toArray(),
            this.database.groups
              .where('installationId')
              .equals(existing.installationId)
              .toArray(),
            this.database.connections
              .where('installationId')
              .equals(existing.installationId)
              .toArray(),
            this.buildMultiVlanHints(existing.installationId),
          ]);

          const intraConns = connections.filter(
            (c) =>
              !c.isInterPlantLink &&
              (!c.targetInstallationId ||
                c.targetInstallationId === existing.installationId)
          );

          const rawComputed = computeDeterministicAutoLayout({
            devices,
            groups,
            connections: intraConns,
            existingLayouts: currentMap,
            options: {
              viewMode: mode,
              compactSimpleNodes,
              vlanZoneHints:
                mode === 'simple' ? new Map() : hints.vlanZoneHints,
              switchZoneCounts:
                mode === 'simple' ? new Map() : hints.switchZoneCounts,
            },
          });
          fineAligned =
            mode === 'simple'
              ? rawComputed.nodeLayouts
              : computeSnapAlignAdjustment({
                  devices,
                  groups,
                  connections: intraConns,
                  currentLayouts: rawComputed.nodeLayouts,
                  viewMode: mode,
                  adjustCabinetsToo: mode === 'with_cabinets',
                  compactSimpleNodes,
                });
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Auto-ordenación de esquema'
        );

        const currentEdgeMap = getDiagramModeEdgeLayouts(existing, mode);
        const nextEdgeMap = preserveHandles ? currentEdgeMap : {};

        updated = {
          ...existing,
          ...(mode === 'simple'
            ? {
                nodeLayoutsSimple: fineAligned,
                edgeLayoutsSimple: nextEdgeMap,
              }
            : mode === 'without_cabinets'
              ? {
                  nodeLayoutsNoCabinets: fineAligned,
                  edgeLayoutsNoCabinets: nextEdgeMap,
                }
              : {
                  nodeLayouts: fineAligned,
                  edgeLayouts: nextEdgeMap,
                }),
          updatedAt: nowIso(),
        };

        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  async optimizeConnectionsKeepingPositions(
    diagramId: string,
    targetViewMode?: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        'Optimización de puntos de unión respetando posiciones actuales'
      );
    }
    let updated!: Diagram;
    await this.database.transaction(
      'rw',
      this.database.diagrams,
      async () => {
        const rawExisting = await this.database.diagrams.get(diagramId);
        if (!rawExisting) throw new Error('Esquema no encontrado.');
        const existing = this.normalizeDiagram(rawExisting);
        const mode = targetViewMode ?? existing.viewMode ?? 'with_cabinets';
        if (existing.lockedModes?.[mode]) {
          updated = existing;
          return;
        }

        updated = {
          ...existing,
          ...(mode === 'simple'
            ? { edgeLayoutsSimple: {} }
            : mode === 'without_cabinets'
              ? { edgeLayoutsNoCabinets: {} }
              : { edgeLayouts: {} }),
          updatedAt: nowIso(),
        };
        await this.database.diagrams.put(updated);
      }
    );
    return updated;
  }

  async runSnapAlignAdjustment(
    diagramId: string,
    targetViewMode?: DiagramCabinetViewMode,
    adjustCabinetsToo = true
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const rawExisting = await this.database.diagrams.get(diagramId);
        if (!rawExisting) throw new Error('Esquema no encontrado.');
        const existing = this.normalizeDiagram(rawExisting);

        const mode = targetViewMode ?? existing.viewMode ?? 'with_cabinets';
        if (existing.lockedModes?.[mode]) {
          updated = existing;
          return;
        }

        const currentMap = getDiagramModeNodeLayouts(existing, mode);
        const modeFlags = getDiagramModeLayerFlags(existing, mode);
        const compactSimpleNodes =
          mode === 'simple' ||
          (!modeFlags.showDeviceNames && !modeFlags.showDeviceIps);

        let alignedMap: Record<string, NodeLayoutEntry>;
        if (
          existing.isSharedDiagram &&
          existing.sharedInstallationIds &&
          existing.sharedInstallationIds.length > 0
        ) {
          alignedMap = { ...currentMap };
          for (const instId of existing.sharedInstallationIds) {
            const [pDevs, pGrps, pConns, hints] = await Promise.all([
              this.database.devices
                .where('installationId')
                .equals(instId)
                .toArray(),
              this.database.groups
                .where('installationId')
                .equals(instId)
                .toArray(),
              this.database.connections
                .where('installationId')
                .equals(instId)
                .toArray(),
              this.buildMultiVlanHints(instId),
            ]);
            const intraConns = pConns.filter(
              (c) =>
                !c.isInterPlantLink &&
                (!c.targetInstallationId || c.targetInstallationId === instId)
            );
            const plantEntityIds = new Set<string>([
              ...pDevs.map((d) => d.id),
              ...pGrps.map((g) => g.id),
            ]);
            const scopedLayouts: Record<string, NodeLayoutEntry> = {};
            for (const eid of plantEntityIds) {
              if (alignedMap[eid]) scopedLayouts[eid] = { ...alignedMap[eid] };
            }
            const plantAligned = computeSnapAlignAdjustment({
              devices: pDevs,
              groups: pGrps,
              connections: intraConns,
              currentLayouts: scopedLayouts,
              viewMode: mode,
              adjustCabinetsToo,
              compactSimpleNodes,
            });
            this.decollideSinglePlantLayoutsInSharedView({
              devices: pDevs,
              groups: pGrps,
              connections: intraConns,
              layouts: plantAligned,
              mode,
              compactSimpleNodes,
              switchZoneCounts: hints.switchZoneCounts,
            });
            for (const eid of plantEntityIds) {
              if (plantAligned[eid]) {
                alignedMap[eid] = plantAligned[eid];
              }
            }
          }
          await this.enforceSharedPlantContainmentAndNonOverlap({
            sharedInstallationIds: existing.sharedInstallationIds,
            layouts: alignedMap,
            mode,
            compactSimpleNodes,
            tightenPlantFrameIds: adjustCabinetsToo
              ? new Set(existing.sharedInstallationIds)
              : undefined,
          });
        } else {
          const [devices, groups, connections] = await Promise.all([
            this.database.devices
              .where('installationId')
              .equals(existing.installationId)
              .toArray(),
            this.database.groups
              .where('installationId')
              .equals(existing.installationId)
              .toArray(),
            this.database.connections
              .where('installationId')
              .equals(existing.installationId)
              .toArray(),
          ]);

          alignedMap = computeSnapAlignAdjustment({
            devices,
            groups,
            connections,
            currentLayouts: currentMap,
            viewMode: mode,
            adjustCabinetsToo,
            compactSimpleNodes,
          });
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Ajuste fino de alineación en esquema'
        );

        // Conservar los puntos manuales válidos del usuario (el motor descartará automáticamente sólo si alguno violaba otra VLAN!)
        updated = {
          ...existing,
          ...(mode === 'simple'
            ? { nodeLayoutsSimple: alignedMap }
            : mode === 'without_cabinets'
              ? { nodeLayoutsNoCabinets: alignedMap }
              : { nodeLayouts: alignedMap }),
          updatedAt: nowIso(),
        };

        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  async compactSingleCabinet(
    diagramId: string,
    groupId: string
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction('Ceñir y centrar armario en esquema');
    }
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);
    if (existing.lockedModes?.with_cabinets) {
      return existing;
    }

    const targetGroupObj = existing.isSharedDiagram
      ? await this.database.groups.get(groupId)
      : undefined;
    const lookupInstId =
      existing.isSharedDiagram && targetGroupObj
        ? targetGroupObj.installationId
        : existing.installationId;

    const [devices, connections] = await Promise.all([
      this.database.devices
        .where('installationId')
        .equals(lookupInstId)
        .toArray(),
      this.database.connections
        .where('installationId')
        .equals(lookupInstId)
        .toArray(),
    ]);

    const visDevs = devices.filter((d) => !d.isHidden);
    const devMap = new Map(visDevs.map((d) => [d.id, d]));
    const rootMembers = visDevs.filter(
      (d) =>
        d.groupId === groupId &&
        resolveRootHostDeviceId(d.id, devMap) === d.id
    );

    const childCountMap = new Map<string, number>();
    for (const d of visDevs) {
      if (d.parentDeviceId && devMap.has(d.parentDeviceId)) {
        const rId = resolveRootHostDeviceId(d.id, devMap);
        if (rId !== d.id) {
          childCountMap.set(rId, (childCountMap.get(rId) ?? 0) + 1);
        }
      }
    }

    const degMap = new Map<string, number>();
    for (const c of connections) {
      const s = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
      const t = resolveRootHostDeviceId(c.targetDeviceId, devMap);
      if (s === t) continue;
      degMap.set(s, (degMap.get(s) ?? 0) + 1);
      degMap.set(t, (degMap.get(t) ?? 0) + 1);
    }

    const nextLayouts = { ...(existing.nodeLayouts ?? {}) };

    const getWidth = (d: Device) => {
      const l = nextLayouts[d.id];
      const isSw = d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2;
      if (l?.width) return l.width;
      return isSw ? 520 : 245;
    };
    const getHeight = (d: Device) => {
      const l = nextLayouts[d.id];
      const isSw = d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2;
      if (l?.height) return l.height;
      return isSw ? 88 : 138 + (childCountMap.get(d.id) ?? 0) * 72;
    };

    compactAndCenterMembersInsideCabinet({
      groupId,
      members: rootMembers,
      layouts: nextLayouts,
      getWidth,
      getHeight,
    });

    if (
      existing.isSharedDiagram &&
      existing.sharedInstallationIds &&
      existing.sharedInstallationIds.length > 0
    ) {
      await this.enforceSharedPlantContainmentAndNonOverlap({
        sharedInstallationIds: existing.sharedInstallationIds,
        layouts: nextLayouts,
        mode: 'with_cabinets',
        compactSimpleNodes: false,
      });
    }

    const updated: Diagram = {
      ...existing,
      nodeLayouts: nextLayouts,
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async addBusSegment(
    diagramId: string,
    input: {
      networkId?: string;
      customLabel?: string;
      x?: number;
      y?: number;
      width?: number;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const settings = await this.database.appSettings.get('global');
    const rules = settings?.subnetColorRules ?? [];

    let label = sanitizeText(input.customLabel) || 'Segmento LAN';
    let color = '#10b981';

    if (input.networkId) {
      const net = await this.database.networks.get(input.networkId);
      if (net) {
        label = `${net.vlanId ? `VLAN ${net.vlanId} · ` : ''}${net.name} (${net.cidr})`;
        color = resolveNetworkColor(net.cidr, rules, net.colorOverride);
      }
    }

    const nextBus: BusSegmentVisual = {
      id: `bus-${generateId()}`,
      networkId: input.networkId,
      label,
      color,
      x: input.x ?? 260,
      y: input.y ?? 260 + existing.busSegments.length * 140,
      width: input.width ?? 560,
    };

    const updated: Diagram = {
      ...existing,
      busSegments: [...existing.busSegments, nextBus],
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async addFreeRealisticNode(
    diagramId: string,
    input: {
      label: string;
      showLabel: boolean;
      iconSpec: string;
      visibleInModes: Partial<Record<DiagramCabinetViewMode, boolean>>;
      x?: number;
      y?: number;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        `Añadir icono libre «${input.label}» en esquema`
      );
    }
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const count = (existing.freeRealisticNodes ?? []).length;
    const defaultPos = {
      x: input.x ?? 180 + (count % 4) * 190,
      y: input.y ?? 90 + Math.floor(count / 4) * 140,
    };

    const nextNode: FreeRealisticNodeVisual = {
      id: `free-${generateId()}`,
      label: sanitizeText(input.label) || 'Nube WAN / Operador',
      showLabel: input.showLabel,
      iconSpec: input.iconSpec || 'real_cloud_wan',
      visibleInModes: input.visibleInModes,
      positionsByMode: {
        with_cabinets: { ...defaultPos },
        without_cabinets: { ...defaultPos },
        simple: { ...defaultPos },
      },
    };

    const updated: Diagram = {
      ...existing,
      freeRealisticNodes: [...(existing.freeRealisticNodes ?? []), nextNode],
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async updateFreeRealisticNode(
    diagramId: string,
    freeNodeId: string,
    patch: Partial<
      Pick<
        FreeRealisticNodeVisual,
        'label' | 'showLabel' | 'iconSpec' | 'visibleInModes'
      >
    >
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const updated: Diagram = {
      ...existing,
      freeRealisticNodes: (existing.freeRealisticNodes ?? []).map((fn) =>
        fn.id === freeNodeId
          ? {
              ...fn,
              ...(patch.label !== undefined
                ? { label: sanitizeText(patch.label) || fn.label }
                : {}),
              ...(patch.showLabel !== undefined
                ? { showLabel: patch.showLabel }
                : {}),
              ...(patch.iconSpec !== undefined
                ? { iconSpec: patch.iconSpec }
                : {}),
              ...(patch.visibleInModes !== undefined
                ? { visibleInModes: patch.visibleInModes }
                : {}),
            }
          : fn
      ),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async removeFreeRealisticNode(
    diagramId: string,
    freeNodeId: string
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        'Eliminar icono realista libre del esquema'
      );
    }
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const updated: Diagram = {
      ...existing,
      freeRealisticNodes: (existing.freeRealisticNodes ?? []).filter(
        (fn) => fn.id !== freeNodeId
      ),
      freeRealisticLinks: (existing.freeRealisticLinks ?? []).filter(
        (lk) => lk.sourceId !== freeNodeId && lk.targetId !== freeNodeId
      ),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async addFreeRealisticLink(
    diagramId: string,
    input: {
      sourceId: string;
      targetId: string;
      sourceHandle?: string;
      targetHandle?: string;
      mediumType?: ConnectionMediumType;
      label?: string;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    if (this.database === db) {
      await appActionUndoService.captureBeforeAction(
        'Unir icono realista libre en esquema'
      );
    }
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const nextLink: FreeRealisticLinkVisual = {
      id: `freelink-${generateId()}`,
      sourceId: input.sourceId,
      targetId: input.targetId,
      sourceHandle: input.sourceHandle,
      targetHandle: input.targetHandle,
      mediumType: input.mediumType ?? 'ethernet',
      label: input.label ? sanitizeText(input.label) : undefined,
    };

    const updated: Diagram = {
      ...existing,
      freeRealisticLinks: [...(existing.freeRealisticLinks ?? []), nextLink],
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async reconnectFreeRealisticLink(
    diagramId: string,
    linkId: string,
    patch: {
      sourceId: string;
      targetId: string;
      sourceHandle?: string;
      targetHandle?: string;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const updated: Diagram = {
      ...existing,
      freeRealisticLinks: (existing.freeRealisticLinks ?? []).map((lk) =>
        lk.id === linkId ? { ...lk, ...patch } : lk
      ),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async removeFreeRealisticLink(
    diagramId: string,
    linkId: string
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const updated: Diagram = {
      ...existing,
      freeRealisticLinks: (existing.freeRealisticLinks ?? []).filter(
        (lk) => lk.id !== linkId
      ),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async removeBusSegment(diagramId: string, busId: string): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const updated: Diagram = {
      ...existing,
      busSegments: existing.busSegments.filter((b) => b.id !== busId),
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async applyLayoutStateSnapshot(
    diagramId: string,
    state: {
      nodeLayouts: Record<string, NodeLayoutEntry>;
      nodeLayoutsNoCabinets?: Record<string, NodeLayoutEntry>;
      nodeLayoutsSimple?: Record<string, NodeLayoutEntry>;
      edgeLayouts: Record<string, EdgeLayoutEntry>;
      edgeLayoutsNoCabinets?: Record<string, EdgeLayoutEntry>;
      edgeLayoutsSimple?: Record<string, EdgeLayoutEntry>;
      busSegments: BusSegmentVisual[];
      freeRealisticNodes?: FreeRealisticNodeVisual[];
      freeRealisticLinks?: FreeRealisticLinkVisual[];
      clusterRealisticIcons?: Record<string, string>;
      cabinetStyles?: Record<string, CabinetVisualStyleOverride>;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    const rawExisting = await this.database.diagrams.get(diagramId);
    if (!rawExisting) throw new Error('Esquema no encontrado.');
    const existing = this.normalizeDiagram(rawExisting);

    const updated: Diagram = {
      ...existing,
      nodeLayouts: state.nodeLayouts,
      nodeLayoutsNoCabinets:
        state.nodeLayoutsNoCabinets ?? existing.nodeLayoutsNoCabinets ?? {},
      nodeLayoutsSimple:
        state.nodeLayoutsSimple ?? existing.nodeLayoutsSimple ?? {},
      edgeLayouts: state.edgeLayouts,
      edgeLayoutsNoCabinets:
        state.edgeLayoutsNoCabinets ?? existing.edgeLayoutsNoCabinets ?? {},
      edgeLayoutsSimple:
        state.edgeLayoutsSimple ?? existing.edgeLayoutsSimple ?? {},
      busSegments: state.busSegments,
      freeRealisticNodes:
        state.freeRealisticNodes ?? existing.freeRealisticNodes ?? [],
      freeRealisticLinks:
        state.freeRealisticLinks ?? existing.freeRealisticLinks ?? [],
      clusterRealisticIcons:
        state.clusterRealisticIcons ?? existing.clusterRealisticIcons ?? {},
      cabinetStyles:
        state.cabinetStyles ?? existing.cabinetStyles ?? {},
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async pasteDevicesToDiagram(
    diagramId: string,
    clipboard: DiagramClipboardPayload,
    offsetDelta = { dx: 60, dy: 60 }
  ): Promise<Device[]> {
    this.database.assertWritable();
    if (clipboard.items.length === 0) return [];

    const createdDevices: Device[] = [];

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const rawDiag = await this.database.diagrams.get(diagramId);
        if (!rawDiag) throw new Error('Esquema destino no encontrado.');
        const targetDiagram = this.normalizeDiagram(rawDiag);
        const mode = targetDiagram.viewMode ?? 'with_cabinets';
        if (targetDiagram.lockedModes?.[mode]) {
          throw new Error(
            'Este modo de esquema está validado y bloqueado. Desbloquéalo antes de pegar elementos.'
          );
        }

        await markPendingReviewIfValidated(
          this.database,
          targetDiagram.installationId,
          `Pegado de ${clipboard.items.length} dispositivo(s) en esquema`
        );

        const now = nowIso();
        const nextLayouts = { ...getDiagramModeNodeLayouts(targetDiagram, mode) };

        for (const item of clipboard.items) {
          const sourceDev = await this.database.devices.get(item.sourceDeviceId);
          if (!sourceDev) continue;

          const sameInstallation =
            sourceDev.installationId === targetDiagram.installationId;
          const newId = generateId();

          const newDev: Device = {
            ...sourceDev,
            id: newId,
            installationId: targetDiagram.installationId,
            groupId: sameInstallation ? sourceDev.groupId : undefined,
            parentDeviceId: undefined,
            clusterParentId: undefined,
            natFirewallDeviceId: undefined,
            name: sourceDev.name,
            serialNumber: undefined,
            isHidden: false,
            customFields: { ...sourceDev.customFields },
            createdAt: now,
            updatedAt: now,
          };

          await this.database.devices.add(newDev);
          createdDevices.push(newDev);

          const srcIfaces = await this.database.interfaces
            .where('deviceId')
            .equals(sourceDev.id)
            .toArray();
          for (const iface of srcIfaces) {
            await this.database.interfaces.add({
              ...iface,
              id: generateId(),
              installationId: targetDiagram.installationId,
              deviceId: newId,
              createdAt: now,
              updatedAt: now,
            });
          }

          const baseLayout = nextLayouts[sourceDev.id];
          const baseX = baseLayout?.x ?? 200 + item.offsetX;
          const baseY = baseLayout?.y ?? 180 + item.offsetY;

          nextLayouts[newId] = {
            entityId: newId,
            entityKind: 'device',
            x: Math.round(baseX + offsetDelta.dx),
            y: Math.round(baseY + offsetDelta.dy),
            hidden: false,
          };
        }

        await this.database.diagrams.put({
          ...targetDiagram,
          ...(mode === 'simple'
            ? { nodeLayoutsSimple: nextLayouts }
            : mode === 'without_cabinets'
              ? { nodeLayoutsNoCabinets: nextLayouts }
              : { nodeLayouts: nextLayouts }),
          updatedAt: now,
        });

        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: now,
          installationId: targetDiagram.installationId,
          operation: 'create',
          entityType: 'device',
          entityId: targetDiagram.id,
          summary: `Pegados ${createdDevices.length} dispositivo(s) en esquema e inventario.`,
        });
      }
    );

    return createdDevices;
  }
}

export const diagramRepository = new DiagramRepository(db);
