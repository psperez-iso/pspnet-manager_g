import type { DeviceRole } from '../models/catalogs';
import type {
  Connection,
  Device,
  Group,
  NodeLayoutEntry,
} from '../models/entities';

export function getRoleHierarchyRank(role: DeviceRole): number {
  switch (role) {
    case 'vsat_modem':
    case 'router':
      return 0;
    case 'firewall':
      return 1;
    case 'switch':
      return 2;
    case 'server':
    case 'hypervisor':
    case 'vm':
    case 'scada':
    case 'hmi':
    case 'ppc':
    case 'technologist':
    case 'bmc_irmc':
    case 'pc':
      return 3;
    case 'plc_rtu_ucs':
    case 'nport_gateway':
      return 4;
    case 'inverter':
    case 'meter':
    case 'weather_station':
    case 'ups':
    case 'reserve':
    case 'other':
    default:
      return 5;
  }
}

export function resolveRootHostDeviceId(
  deviceId: string,
  deviceMap: Map<string, Device>
): string {
  let cursor = deviceMap.get(deviceId);
  const visited = new Set<string>();
  while (cursor?.parentDeviceId && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    const parent = deviceMap.get(cursor.parentDeviceId);
    if (!parent || parent.isHidden) break;
    cursor = parent;
  }
  return cursor ? cursor.id : deviceId;
}

export interface AutoLayoutOptions {
  horizontalGap?: number;
  verticalGap?: number;
  maxRowWidthNodes?: number;
  groupPaddingX?: number;
  groupPaddingY?: number;
}

export interface ComputedAutoLayout {
  nodeLayouts: Record<string, NodeLayoutEntry>;
}

export function computeDeterministicAutoLayout(params: {
  devices: Device[];
  groups: Group[];
  connections: Connection[];
  existingLayouts?: Record<string, NodeLayoutEntry>;
  options?: AutoLayoutOptions;
}): ComputedAutoLayout {
  const {
    devices,
    groups,
    connections,
    existingLayouts = {},
    options = {},
  } = params;

  const hGap = options.horizontalGap ?? 310;
  const vGap = options.verticalGap ?? 215;
  const maxCols = options.maxRowWidthNodes ?? 5;
  const grpPadX = options.groupPaddingX ?? 48;
  const grpPadY = options.groupPaddingY ?? 72;

  const visibleGroups = groups.filter((g) => !g.hidden);
  const visibleGroupMap = new Map(visibleGroups.map((g) => [g.id, g]));
  const visibleDevices = devices.filter((d) => !d.isHidden);
  const devMap = new Map(visibleDevices.map((d) => [d.id, d]));

  const rootDevices = visibleDevices.filter(
    (d) => !d.parentDeviceId || !devMap.has(d.parentDeviceId)
  );

  const childCountMap = new Map<string, number>();
  for (const dev of visibleDevices) {
    const rootId = resolveRootHostDeviceId(dev.id, devMap);
    if (rootId !== dev.id) {
      childCountMap.set(rootId, (childCountMap.get(rootId) ?? 0) + 1);
    }
  }

  const degreeMap = new Map<string, number>();
  for (const conn of connections) {
    const srcRoot = resolveRootHostDeviceId(conn.sourceDeviceId, devMap);
    const tgtRoot = resolveRootHostDeviceId(conn.targetDeviceId, devMap);
    if (srcRoot === tgtRoot) continue;
    degreeMap.set(srcRoot, (degreeMap.get(srcRoot) ?? 0) + 1);
    degreeMap.set(tgtRoot, (degreeMap.get(tgtRoot) ?? 0) + 1);
  }

  const nextLayouts: Record<string, NodeLayoutEntry> = { ...existingLayouts };

  const devicesByGroup = new Map<string, Device[]>();
  const ungroupedDevices: Device[] = [];

  for (const dev of rootDevices) {
    if (dev.groupId && visibleGroupMap.has(dev.groupId)) {
      const list = devicesByGroup.get(dev.groupId) ?? [];
      list.push(dev);
      devicesByGroup.set(dev.groupId, list);
    } else {
      ungroupedDevices.push(dev);
    }
  }

  const arrangeRowCenteringHubs = (list: Device[]): Device[] => {
    const sorted = [...list].sort((a, b) => {
      const degDiff = (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0);
      if (degDiff !== 0) return degDiff;
      return a.name.localeCompare(b.name, 'es');
    });
    const centered: Device[] = [];
    sorted.forEach((item, idx) => {
      if (idx % 2 === 0) {
        centered.push(item);
      } else {
        centered.unshift(item);
      }
    });
    return centered;
  };

  let currentGlobalY = 70;

  const groupConnectivityScore = (grpId: string): number => {
    const members = devicesByGroup.get(grpId) ?? [];
    return members.reduce((acc, d) => acc + (degreeMap.get(d.id) ?? 0), 0);
  };

  const sortedGroups = [...visibleGroups].sort((a, b) => {
    const scoreDiff = groupConnectivityScore(b.id) - groupConnectivityScore(a.id);
    if (scoreDiff !== 0) return scoreDiff;
    return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es');
  });

  if (sortedGroups.length > 0) {
    let groupCursorX = 80;
    let groupRowMaxHeight = 0;
    const maxCanvasRowWidth = 1850;

    for (const grp of sortedGroups) {
      const members = devicesByGroup.get(grp.id) ?? [];
      const byTier = new Map<number, Device[]>();
      for (const dev of members) {
        const tier = getRoleHierarchyRank(dev.role);
        const b = byTier.get(tier) ?? [];
        b.push(dev);
        byTier.set(tier, b);
      }
      const tiers = Array.from(byTier.keys()).sort((a, b) => a - b);

      const maxInAnyTier = tiers.reduce(
        (m, t) => Math.max(m, Math.min(3, byTier.get(t)!.length)),
        1
      );

      const hasSwitchBus = members.some(
        (d) => d.role === 'switch' && (degreeMap.get(d.id) ?? 0) >= 2
      );
      const innerWidth = Math.max(
        hasSwitchBus ? 540 : 300,
        maxInAnyTier * 290
      );
      const boxWidth = grp.collapsed ? 290 : innerWidth + grpPadX * 2;

      let internalY = grpPadY;
      if (!grp.collapsed) {
        for (const t of tiers) {
          const tierDevs = arrangeRowCenteringHubs(byTier.get(t)!);
          const subRows = Math.ceil(tierDevs.length / 3);
          for (let sr = 0; sr < subRows; sr += 1) {
            const slice = tierDevs.slice(sr * 3, (sr + 1) * 3);
            const maxChildrenInSlice = slice.reduce(
              (mc, d) => Math.max(mc, childCountMap.get(d.id) ?? 0),
              0
            );
            internalY += 170 + maxChildrenInSlice * 46;
          }
        }
      }

      const boxHeight = grp.collapsed ? 92 : Math.max(195, internalY + 24);

      if (groupCursorX > 80 && groupCursorX + boxWidth > maxCanvasRowWidth) {
        groupCursorX = 80;
        currentGlobalY += groupRowMaxHeight + 95;
        groupRowMaxHeight = 0;
      }

      nextLayouts[grp.id] = {
        entityId: grp.id,
        entityKind: 'group',
        x: groupCursorX,
        y: currentGlobalY,
        width: boxWidth,
        height: boxHeight,
        hidden: false,
      };

      let cursorTierY = currentGlobalY + grpPadY;
      for (const t of tiers) {
        const tierDevs = arrangeRowCenteringHubs(byTier.get(t)!);
        const subRows = Math.ceil(tierDevs.length / 3);
        for (let sr = 0; sr < subRows; sr += 1) {
          const slice = tierDevs.slice(sr * 3, (sr + 1) * 3);
          const sliceSpan = (slice.length - 1) * 290;
          const centerX = groupCursorX + boxWidth / 2;

          slice.forEach((dev, idx) => {
            const isSwBus =
              dev.role === 'switch' && (degreeMap.get(dev.id) ?? 0) >= 2;
            const nodeWidthEst = isSwBus ? 440 : 235;
            const xPos =
              slice.length === 1
                ? Math.round(centerX - nodeWidthEst / 2)
                : Math.round(centerX - sliceSpan / 2 + idx * 290 - nodeWidthEst / 2);

            nextLayouts[dev.id] = {
              entityId: dev.id,
              entityKind: 'device',
              x: xPos,
              y: cursorTierY,
              hidden: existingLayouts[dev.id]?.hidden ?? false,
            };
          });

          const maxChildrenInSlice = slice.reduce(
            (mc, d) => Math.max(mc, childCountMap.get(d.id) ?? 0),
            0
          );
          cursorTierY += 170 + maxChildrenInSlice * 46;
        }
      }

      groupCursorX += boxWidth + 100;
      if (boxHeight > groupRowMaxHeight) {
        groupRowMaxHeight = boxHeight;
      }
    }

    currentGlobalY += groupRowMaxHeight + 100;
  }

  if (ungroupedDevices.length > 0) {
    const byRank = new Map<number, Device[]>();
    for (const dev of ungroupedDevices) {
      const rank = getRoleHierarchyRank(dev.role);
      const bucket = byRank.get(rank) ?? [];
      bucket.push(dev);
      byRank.set(rank, bucket);
    }

    const sortedRanks = Array.from(byRank.keys()).sort((a, b) => a - b);
    for (const rank of sortedRanks) {
      const rowDevs = arrangeRowCenteringHubs(byRank.get(rank)!);
      const totalRowsForRank = Math.ceil(rowDevs.length / maxCols);

      for (let r = 0; r < totalRowsForRank; r += 1) {
        const slice = rowDevs.slice(r * maxCols, (r + 1) * maxCols);
        const rowWidth = (slice.length - 1) * hGap;
        const startX = Math.max(90, 820 - Math.round(rowWidth / 2));

        slice.forEach((dev, idx) => {
          nextLayouts[dev.id] = {
            entityId: dev.id,
            entityKind: 'device',
            x: startX + idx * hGap,
            y: currentGlobalY,
            hidden: existingLayouts[dev.id]?.hidden ?? false,
          };
        });
        const maxChildren = slice.reduce(
          (mc, d) => Math.max(mc, childCountMap.get(d.id) ?? 0),
          0
        );
        currentGlobalY += vGap + maxChildren * 46;
      }
    }
  }

  return { nodeLayouts: nextLayouts };
}

export const PERIMETER_SLOTS = [0, 1, 2, 3, 4] as const;
export type PerimeterSide = 'top' | 'bottom' | 'left' | 'right';

export function chooseDistributedHandlesForEdges(params: {
  edges: Array<{
    id: string;
    sourceId: string;
    targetId: string;
    fixedSourceHandle?: string;
    fixedTargetHandle?: string;
  }>;
  nodePositions: Map<string, { x: number; y: number; isSwitchBus?: boolean }>;
}): Map<string, { sourceHandle: string; targetHandle: string; routeLaneOffset: number }> {
  const { edges, nodePositions } = params;
  const result = new Map<
    string,
    { sourceHandle: string; targetHandle: string; routeLaneOffset: number }
  >();

  interface IncidentEndpoint {
    edgeId: string;
    isSource: boolean;
    peerX: number;
    peerY: number;
  }

  const chosenSides = new Map<
    string,
    { srcSide: PerimeterSide; tgtSide: PerimeterSide }
  >();
  const incidentsByNodeSide = new Map<string, IncidentEndpoint[]>();

  for (const edge of edges) {
    const srcPos = nodePositions.get(edge.sourceId) ?? { x: 0, y: 0 };
    const tgtPos = nodePositions.get(edge.targetId) ?? { x: 200, y: 200 };
    const dx = tgtPos.x - srcPos.x;
    const dy = tgtPos.y - srcPos.y;

    let srcSide: PerimeterSide;
    let tgtSide: PerimeterSide;

    if (srcPos.isSwitchBus) {
      srcSide = dy < -20 ? 'top' : 'bottom';
      tgtSide =
        dy < -20
          ? 'bottom'
          : Math.abs(dx) > Math.abs(dy) * 1.4
            ? dx > 0
              ? 'left'
              : 'right'
            : 'top';
    } else if (tgtPos.isSwitchBus) {
      tgtSide = dy > 20 ? 'top' : 'bottom';
      srcSide =
        dy > 20
          ? 'bottom'
          : Math.abs(dx) > Math.abs(dy) * 1.4
            ? dx > 0
              ? 'right'
              : 'left'
            : 'top';
    } else if (Math.abs(dx) > Math.abs(dy) * 1.25) {
      srcSide = dx >= 0 ? 'right' : 'left';
      tgtSide = dx >= 0 ? 'left' : 'right';
    } else {
      srcSide = dy >= 0 ? 'bottom' : 'top';
      tgtSide = dy >= 0 ? 'top' : 'bottom';
    }

    chosenSides.set(edge.id, { srcSide, tgtSide });

    if (!edge.fixedSourceHandle) {
      const kSrc = `${edge.sourceId}::${srcSide}`;
      const listS = incidentsByNodeSide.get(kSrc) ?? [];
      listS.push({
        edgeId: edge.id,
        isSource: true,
        peerX: tgtPos.x,
        peerY: tgtPos.y,
      });
      incidentsByNodeSide.set(kSrc, listS);
    }

    if (!edge.fixedTargetHandle) {
      const kTgt = `${edge.targetId}::${tgtSide}`;
      const listT = incidentsByNodeSide.get(kTgt) ?? [];
      listT.push({
        edgeId: edge.id,
        isSource: false,
        peerX: srcPos.x,
        peerY: srcPos.y,
      });
      incidentsByNodeSide.set(kTgt, listT);
    }
  }

  const assignedSlot = new Map<string, number>();

  for (const [key, list] of incidentsByNodeSide.entries()) {
    const side = key.split('::')[1] as PerimeterSide;
    list.sort((a, b) =>
      side === 'top' || side === 'bottom'
        ? a.peerX - b.peerX
        : a.peerY - b.peerY
    );

    const n = list.length;
    list.forEach((item, idx) => {
      let slot = 2;
      if (n === 2) {
        slot = idx === 0 ? 1 : 3;
      } else if (n === 3) {
        slot = idx === 0 ? 1 : idx === 1 ? 2 : 3;
      } else if (n >= 4) {
        slot = Math.min(4, Math.round((idx * 4) / (n - 1)));
      }
      assignedSlot.set(
        `${item.edgeId}::${item.isSource ? 'src' : 'tgt'}`,
        slot
      );
    });
  }

  edges.forEach((edge, idx) => {
    const sides = chosenSides.get(edge.id)!;
    const srcSlot = assignedSlot.get(`${edge.id}::src`) ?? 2;
    const tgtSlot = assignedSlot.get(`${edge.id}::tgt`) ?? 2;

    const sourceHandle =
      edge.fixedSourceHandle ?? `perim-out-${sides.srcSide}-${srcSlot}`;
    const targetHandle =
      edge.fixedTargetHandle ?? `perim-in-${sides.tgtSide}-${tgtSlot}`;
    const routeLaneOffset = ((idx % 5) - 2) * 16;

    result.set(edge.id, {
      sourceHandle,
      targetHandle,
      routeLaneOffset,
    });
  });

  return result;
}

export function computeFallbackNodePosition(
  index: number,
  groupLayout?: NodeLayoutEntry
): { x: number; y: number } {
  if (groupLayout) {
    const col = index % 2;
    const row = Math.floor(index / 2);
    return {
      x: groupLayout.x + 42 + col * 265,
      y: groupLayout.y + 66 + row * 155,
    };
  }
  const col = index % 5;
  const row = Math.floor(index / 5);
  return {
    x: 100 + col * 290,
    y: 90 + row * 185,
  };
}

export interface UndoRedoState<T> {
  past: T[];
  present: T;
  future: T[];
}

export function createUndoRedoState<T>(initial: T): UndoRedoState<T> {
  return { past: [], present: initial, future: [] };
}

export function pushUndoSnapshot<T>(
  state: UndoRedoState<T>,
  nextPresent: T,
  maxDepth = 35
): UndoRedoState<T> {
  const nextPast = [...state.past, state.present];
  if (nextPast.length > maxDepth) {
    nextPast.shift();
  }
  return { past: nextPast, present: nextPresent, future: [] };
}

export function stepUndo<T>(state: UndoRedoState<T>): UndoRedoState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function stepRedo<T>(state: UndoRedoState<T>): UndoRedoState<T> {
  if (state.future.length === 0) return state;
  const [next, ...restFuture] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: restFuture,
  };
}
