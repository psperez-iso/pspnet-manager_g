import type { DeviceRole } from '../models/catalogs';
import type {
  Connection,
  Device,
  DiagramCabinetViewMode,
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
  viewMode?: DiagramCabinetViewMode;
  horizontalGap?: number;
  verticalGap?: number;
  groupPaddingX?: number;
  groupPaddingY?: number;
}

export interface ComputedAutoLayout {
  nodeLayouts: Record<string, NodeLayoutEntry>;
}

/**
 * Coloca el elemento con más conexiones en el centro exacto de la fila (patrón Hub-Center).
 */
function arrangeRowCenteringHubs(
  list: Device[],
  degreeMap: Map<string, number>
): Device[] {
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
}

/**
 * Motor de Auto-Ordenación v3 con soporte dual:
 * - `with_cabinets`: sitúa el Armario predominante en el CENTRO del plano A4 horizontal y distribuye los
 *   armarios satélite alrededor (Izquierda, Derecha, Arriba, Abajo) con pasillos despejados de 160 px
 *   para que ningún armario tape el paso hacia el Switch/Firewall central.
 * - `without_cabinets`: ordena los dispositivos directamente centrados alrededor del Switch/Firewall predominante
 *   en capas limpias simétricas ideales para exportar en una página horizontal.
 */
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

  const viewMode: DiagramCabinetViewMode = options.viewMode ?? 'with_cabinets';
  const hGap = options.horizontalGap ?? 320;
  const vGap = options.verticalGap ?? 210;
  const grpPadX = options.groupPaddingX ?? 54;
  const grpPadY = options.groupPaddingY ?? 74;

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

  // MODO 2: ESQUEMA SIN ARMARIOS (radial/jerárquico limpio centrado en el Switch/Firewall principal)
  if (viewMode === 'without_cabinets' || groups.filter((g) => !g.hidden).length === 0) {
    const canvasCenterX = 860;
    const byRank = new Map<number, Device[]>();
    for (const dev of rootDevices) {
      const r = getRoleHierarchyRank(dev.role);
      const b = byRank.get(r) ?? [];
      b.push(dev);
      byRank.set(r, b);
    }

    const sortedRanks = Array.from(byRank.keys()).sort((a, b) => a - b);
    let cursorY = 80;
    const maxCols = 5;

    for (const rank of sortedRanks) {
      const ordered = arrangeRowCenteringHubs(byRank.get(rank)!, degreeMap);
      const totalSubRows = Math.ceil(ordered.length / maxCols);

      for (let sr = 0; sr < totalSubRows; sr += 1) {
        const slice = ordered.slice(sr * maxCols, (sr + 1) * maxCols);
        const span = (slice.length - 1) * hGap;

        slice.forEach((dev, idx) => {
          const prev = existingLayouts[dev.id];
          const isSwBus =
            dev.role === 'switch' && (degreeMap.get(dev.id) ?? 0) >= 2;
          const nodeW = prev?.width ?? (isSwBus ? 460 : 240);
          const xCenter =
            slice.length === 1
              ? canvasCenterX
              : canvasCenterX - span / 2 + idx * hGap;

          nextLayouts[dev.id] = {
            entityId: dev.id,
            entityKind: 'device',
            x: Math.round(xCenter - nodeW / 2),
            y: cursorY,
            width: prev?.width,
            height: prev?.height,
            hidden: prev?.hidden ?? false,
          };
        });

        const maxKids = slice.reduce(
          (mc, d) => Math.max(mc, childCountMap.get(d.id) ?? 0),
          0
        );
        cursorY += vGap + maxKids * 52;
      }
    }

    return { nodeLayouts: nextLayouts };
  }

  // MODO 1: ESQUEMA CON ARMARIOS — Centrado radial del Armario predominante
  const visibleGroups = groups.filter((g) => !g.hidden);
  const visibleGroupMap = new Map(visibleGroups.map((g) => [g.id, g]));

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

  // Calcular tamaño interno necesario de cada armario
  interface PreparedCabinet {
    group: Group;
    score: number;
    width: number;
    height: number;
    tiers: Array<{ rank: number; devices: Device[] }>;
  }

  const preparedCabinets: PreparedCabinet[] = visibleGroups.map((grp) => {
    const members = devicesByGroup.get(grp.id) ?? [];
    const score = members.reduce(
      (acc, d) => acc + (degreeMap.get(d.id) ?? 0) * 3 + 1,
      0
    );

    const byTier = new Map<number, Device[]>();
    for (const dev of members) {
      const t = getRoleHierarchyRank(dev.role);
      const b = byTier.get(t) ?? [];
      b.push(dev);
      byTier.set(t, b);
    }
    const sortedTiers = Array.from(byTier.keys())
      .sort((a, b) => a - b)
      .map((rk) => ({
        rank: rk,
        devices: arrangeRowCenteringHubs(byTier.get(rk)!, degreeMap),
      }));

    const maxColsInCab = sortedTiers.reduce(
      (m, t) => Math.max(m, Math.min(3, t.devices.length)),
      1
    );
    const hasSwBus = members.some(
      (d) => d.role === 'switch' && (degreeMap.get(d.id) ?? 0) >= 2
    );

    let calcInnerH = grpPadY;
    if (!grp.collapsed) {
      for (const tier of sortedTiers) {
        const subRows = Math.ceil(tier.devices.length / 3);
        for (let sr = 0; sr < subRows; sr += 1) {
          const slice = tier.devices.slice(sr * 3, (sr + 1) * 3);
          const maxKids = slice.reduce(
            (mc, d) => Math.max(mc, childCountMap.get(d.id) ?? 0),
            0
          );
          calcInnerH += 175 + maxKids * 54;
        }
      }
    }

    const autoW = grp.collapsed
      ? 290
      : Math.max(hasSwBus ? 560 : 320, maxColsInCab * 295) + grpPadX * 2;
    const autoH = grp.collapsed ? 92 : Math.max(200, calcInnerH + 30);

    const prevGrp = existingLayouts[grp.id];
    const finalW = grp.collapsed ? 290 : Math.max(autoW, prevGrp?.width ?? 0);
    const finalH = grp.collapsed ? 92 : Math.max(autoH, prevGrp?.height ?? 0);

    return {
      group: grp,
      score,
      width: finalW,
      height: finalH,
      tiers: sortedTiers,
    };
  });

  preparedCabinets.sort(
    (a, b) =>
      b.score - a.score ||
      a.group.sortOrder - b.group.sortOrder ||
      a.group.name.localeCompare(b.group.name, 'es')
  );

  // El armario con mayor peso de conexiones se sitúa en el CENTRO y los demás en satélites cardinales sin taparse
  const corridorGapX = 165;
  const corridorGapY = 150;
  const hubCenterX = 960;
  const hubCenterY = 540;

  const placeCabinetAndMembers = (cab: PreparedCabinet, boxX: number, boxY: number) => {
    const prevGrp = existingLayouts[cab.group.id];
    nextLayouts[cab.group.id] = {
      entityId: cab.group.id,
      entityKind: 'group',
      x: Math.round(boxX),
      y: Math.round(boxY),
      width: prevGrp?.width ?? cab.width,
      height: prevGrp?.height ?? cab.height,
      hidden: false,
    };

    let cursorY = Math.round(boxY) + grpPadY;
    const effectiveBoxW = prevGrp?.width ?? cab.width;
    const boxCenterX = Math.round(boxX) + effectiveBoxW / 2;

    for (const tier of cab.tiers) {
      const subRows = Math.ceil(tier.devices.length / 3);
      for (let sr = 0; sr < subRows; sr += 1) {
        const slice = tier.devices.slice(sr * 3, (sr + 1) * 3);
        const span = (slice.length - 1) * 290;

        slice.forEach((dev, idx) => {
          const prevDev = existingLayouts[dev.id];
          const isSwBus =
            dev.role === 'switch' && (degreeMap.get(dev.id) ?? 0) >= 2;
          const estW = prevDev?.width ?? (isSwBus ? 460 : 240);
          const cx =
            slice.length === 1
              ? boxCenterX
              : boxCenterX - span / 2 + idx * 290;

          nextLayouts[dev.id] = {
            entityId: dev.id,
            entityKind: 'device',
            x: Math.round(cx - estW / 2),
            y: cursorY,
            width: prevDev?.width,
            height: prevDev?.height,
            hidden: prevDev?.hidden ?? false,
          };
        });

        const maxKids = slice.reduce(
          (mc, d) => Math.max(mc, childCountMap.get(d.id) ?? 0),
          0
        );
        cursorY += 175 + maxKids * 54;
      }
    }
  };

  if (preparedCabinets.length > 0) {
    const mainCab = preparedCabinets[0];
    const mainX = hubCenterX - mainCab.width / 2;
    const mainY = hubCenterY - mainCab.height / 2;
    placeCabinetAndMembers(mainCab, mainX, mainY);

    const satellites = preparedCabinets.slice(1);
    const rightWing: PreparedCabinet[] = [];
    const leftWing: PreparedCabinet[] = [];
    const bottomWing: PreparedCabinet[] = [];
    const topWing: PreparedCabinet[] = [];

    satellites.forEach((sat, idx) => {
      const mod = idx % 4;
      if (mod === 0) rightWing.push(sat);
      else if (mod === 1) leftWing.push(sat);
      else if (mod === 2) bottomWing.push(sat);
      else topWing.push(sat);
    });

    // Derecha del armario central (apilados verticalmente centrados respecto a hubCenterY)
    if (rightWing.length > 0) {
      const totalH =
        rightWing.reduce((s, c) => s + c.height, 0) +
        (rightWing.length - 1) * corridorGapY;
      let ry = hubCenterY - totalH / 2;
      const rx = mainX + mainCab.width + corridorGapX;
      for (const sat of rightWing) {
        placeCabinetAndMembers(sat, rx, ry);
        ry += sat.height + corridorGapY;
      }
    }

    // Izquierda del armario central
    if (leftWing.length > 0) {
      const totalH =
        leftWing.reduce((s, c) => s + c.height, 0) +
        (leftWing.length - 1) * corridorGapY;
      let ly = hubCenterY - totalH / 2;
      for (const sat of leftWing) {
        const lx = mainX - corridorGapX - sat.width;
        placeCabinetAndMembers(sat, lx, ly);
        ly += sat.height + corridorGapY;
      }
    }

    // Debajo del armario central
    if (bottomWing.length > 0) {
      const totalW =
        bottomWing.reduce((s, c) => s + c.width, 0) +
        (bottomWing.length - 1) * corridorGapX;
      let bx = hubCenterX - totalW / 2;
      const by = mainY + mainCab.height + corridorGapY;
      for (const sat of bottomWing) {
        placeCabinetAndMembers(sat, bx, by);
        bx += sat.width + corridorGapX;
      }
    }

    // Encima del armario central
    if (topWing.length > 0) {
      const totalW =
        topWing.reduce((s, c) => s + c.width, 0) +
        (topWing.length - 1) * corridorGapX;
      let tx = hubCenterX - totalW / 2;
      for (const sat of topWing) {
        const ty = mainY - corridorGapY - sat.height;
        placeCabinetAndMembers(sat, tx, ty);
        tx += sat.width + corridorGapX;
      }
    }
  }

  // Equipos sueltos sin armario debajo del conjunto
  if (ungroupedDevices.length > 0) {
    const orderedUngrouped = arrangeRowCenteringHubs(ungroupedDevices, degreeMap);
    const span = (orderedUngrouped.length - 1) * hGap;
    const baseUngroupedY = hubCenterY + 520;
    orderedUngrouped.forEach((dev, idx) => {
      const prev = existingLayouts[dev.id];
      nextLayouts[dev.id] = {
        entityId: dev.id,
        entityKind: 'device',
        x: Math.round(hubCenterX - span / 2 + idx * hGap - 120),
        y: baseUngroupedY,
        width: prev?.width,
        height: prev?.height,
        hidden: prev?.hidden ?? false,
      };
    });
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
  nodePositions: Map<
    string,
    { x: number; y: number; width?: number; height?: number; isSwitchBus?: boolean }
  >;
}): Map<
  string,
  { sourceHandle: string; targetHandle: string; routeLaneOffset: number }
> {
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
    const sBox = nodePositions.get(edge.sourceId) ?? { x: 0, y: 0 };
    const tBox = nodePositions.get(edge.targetId) ?? { x: 200, y: 200 };
    const sCx = sBox.x + (sBox.width ?? (sBox.isSwitchBus ? 460 : 240)) / 2;
    const sCy = sBox.y + (sBox.height ?? (sBox.isSwitchBus ? 88 : 130)) / 2;
    const tCx = tBox.x + (tBox.width ?? (tBox.isSwitchBus ? 460 : 240)) / 2;
    const tCy = tBox.y + (tBox.height ?? (tBox.isSwitchBus ? 88 : 130)) / 2;

    const dx = tCx - sCx;
    const dy = tCy - sCy;

    let srcSide: PerimeterSide;
    let tgtSide: PerimeterSide;

    if (sBox.isSwitchBus) {
      if (Math.abs(dx) > Math.abs(dy) * 1.65) {
        srcSide = dx >= 0 ? 'right' : 'left';
        tgtSide = dx >= 0 ? 'left' : 'right';
      } else {
        srcSide = dy < 0 ? 'top' : 'bottom';
        tgtSide = dy < 0 ? 'bottom' : 'top';
      }
    } else if (tBox.isSwitchBus) {
      if (Math.abs(dx) > Math.abs(dy) * 1.65) {
        srcSide = dx >= 0 ? 'right' : 'left';
        tgtSide = dx >= 0 ? 'left' : 'right';
      } else {
        tgtSide = dy > 0 ? 'top' : 'bottom';
        srcSide = dy > 0 ? 'bottom' : 'top';
      }
    } else if (Math.abs(dx) > Math.abs(dy) * 1.15) {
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
      listS.push({ edgeId: edge.id, isSource: true, peerX: tCx, peerY: tCy });
      incidentsByNodeSide.set(kSrc, listS);
    }

    if (!edge.fixedTargetHandle) {
      const kTgt = `${edge.targetId}::${tgtSide}`;
      const listT = incidentsByNodeSide.get(kTgt) ?? [];
      listT.push({ edgeId: edge.id, isSource: false, peerX: sCx, peerY: sCy });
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
      if (n === 2) slot = idx === 0 ? 1 : 3;
      else if (n === 3) slot = idx === 0 ? 1 : idx === 1 ? 2 : 3;
      else if (n === 4) slot = idx === 0 ? 0 : idx === 1 ? 1 : idx === 2 ? 3 : 4;
      else if (n >= 5) slot = Math.min(4, Math.round((idx * 4) / (n - 1)));
      assignedSlot.set(
        `${item.edgeId}::${item.isSource ? 'src' : 'tgt'}`,
        slot
      );
    });
  }

  // Asignar carriles (lanes) separados por par de direcciones para que cables paralelos jamás se pisen
  edges.forEach((edge, idx) => {
    const sides = chosenSides.get(edge.id)!;
    const srcSlot = assignedSlot.get(`${edge.id}::src`) ?? 2;
    const tgtSlot = assignedSlot.get(`${edge.id}::tgt`) ?? 2;

    const sourceHandle =
      edge.fixedSourceHandle ?? `perim-out-${sides.srcSide}-${srcSlot}`;
    const targetHandle =
      edge.fixedTargetHandle ?? `perim-in-${sides.tgtSide}-${tgtSlot}`;

    const slotBias = (srcSlot - 2) * 12 + ((idx % 5) - 2) * 9;

    result.set(edge.id, {
      sourceHandle,
      targetHandle,
      routeLaneOffset: slotBias,
    });
  });

  return result;
}

export interface ObstacleBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function segmentHitsObstacle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  obstacles: ObstacleBox[],
  margin = 10
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);

  for (const ob of obstacles) {
    const ox1 = ob.x - margin;
    const oy1 = ob.y - margin;
    const ox2 = ob.x + ob.width + margin;
    const oy2 = ob.y + ob.height + margin;

    if (maxX > ox1 && minX < ox2 && maxY > oy1 && minY < oy2) {
      return true;
    }
  }
  return false;
}

function simplifyCollinearPoints(
  pts: Array<{ x: number; y: number }>
): Array<{ x: number; y: number }> {
  if (pts.length <= 2) return pts;
  const dedup: Array<{ x: number; y: number }> = [pts[0]];
  for (let i = 1; i < pts.length; i += 1) {
    const prev = dedup[dedup.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) >= 0.5) {
      dedup.push(pts[i]);
    }
  }
  if (dedup.length <= 2) return dedup;

  const result: Array<{ x: number; y: number }> = [dedup[0]];
  for (let i = 1; i < dedup.length - 1; i += 1) {
    const a = result[result.length - 1];
    const b = dedup[i];
    const c = dedup[i + 1];
    const collinearX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const collinearY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!collinearX && !collinearY) {
      result.push(b);
    }
  }
  result.push(dedup[dedup.length - 1]);
  return result;
}

function polylineToRoundedSvgPath(
  rawPoints: Array<{ x: number; y: number }>,
  radius = 8
): string {
  const points = simplifyCollinearPoints(rawPoints);
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 2 || len2 < 2) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`;
  }

  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * Enrutador ortogonal de mínimas curvas con evasión de cajas intermedias:
 * - 0 curvas si los puntos están prácticamente alineados y sin obstáculo en medio.
 * - 1 curva (L) si la esquina simple está despejada.
 * - 2 curvas (Z o U por pasillo exterior) buscando el carril libre que NO atraviesa otros equipos ni armarios ajenos.
 * Devuelve además las coordenadas exactas sobre la línea a ~28 px de cada extremo para incrustar `eth 1`, `com 1`.
 */
export function computeLowBendObstacleFreePath(params: {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourceSide: PerimeterSide;
  targetSide: PerimeterSide;
  laneOffset?: number;
  obstacles?: ObstacleBox[];
}): {
  svgPath: string;
  centerX: number;
  centerY: number;
  sourcePortPill: { x: number; y: number };
  targetPortPill: { x: number; y: number };
} {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourceSide,
    targetSide,
    laneOffset = 0,
    obstacles = [],
  } = params;

  const stub = 26;
  const dirVec = (side: PerimeterSide) => {
    if (side === 'top') return { dx: 0, dy: -1 };
    if (side === 'bottom') return { dx: 0, dy: 1 };
    if (side === 'left') return { dx: -1, dy: 0 };
    return { dx: 1, dy: 0 };
  };

  const sv = dirVec(sourceSide);
  const tv = dirVec(targetSide);

  // Posición de las cápsulas de puerto (`eth 1`) sobre el propio tramo inicial/final de la línea, pegadas al equipo
  const pillDist = 22;
  const sourcePortPill = {
    x: sourceX + sv.dx * pillDist,
    y: sourceY + sv.dy * pillDist,
  };
  const targetPortPill = {
    x: targetX + tv.dx * pillDist,
    y: targetY + tv.dy * pillDist,
  };

  const pStart = { x: sourceX, y: sourceY };
  const pEnd = { x: targetX, y: targetY };

  // Caso 0 curvas: alineación directa horizontal o vertical sin obstáculos
  if (
    ((sourceSide === 'bottom' && targetSide === 'top' && targetY > sourceY) ||
      (sourceSide === 'top' && targetSide === 'bottom' && targetY < sourceY)) &&
    Math.abs(sourceX - targetX) <= 8 &&
    !segmentHitsObstacle(sourceX, sourceY, sourceX, targetY, obstacles)
  ) {
    const midX = (sourceX + targetX) / 2;
    const midY = (sourceY + targetY) / 2;
    return {
      svgPath: `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`,
      centerX: midX,
      centerY: midY,
      sourcePortPill: { x: sourceX, y: sourceY + sv.dy * pillDist },
      targetPortPill: { x: targetX, y: targetY + tv.dy * pillDist },
    };
  }

  if (
    ((sourceSide === 'right' && targetSide === 'left' && targetX > sourceX) ||
      (sourceSide === 'left' && targetSide === 'right' && targetX < sourceX)) &&
    Math.abs(sourceY - targetY) <= 8 &&
    !segmentHitsObstacle(sourceX, sourceY, targetX, sourceY, obstacles)
  ) {
    const midX = (sourceX + targetX) / 2;
    const midY = (sourceY + targetY) / 2;
    return {
      svgPath: `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`,
      centerX: midX,
      centerY: midY,
      sourcePortPill: { x: sourceX + sv.dx * pillDist, y: sourceY },
      targetPortPill: { x: targetX + tv.dx * pillDist, y: targetY },
    };
  }

  const sOut = {
    x: sourceX + sv.dx * stub,
    y: sourceY + sv.dy * stub,
  };
  const tOut = {
    x: targetX + tv.dx * stub,
    y: targetY + tv.dy * stub,
  };

  const isPathClear = (rawPts: Array<{ x: number; y: number }>): boolean => {
    const pts = simplifyCollinearPoints(rawPts);
    // Comprobar TODOS los segmentos de la polilínea frente a obstáculos ajenos
    for (let i = 0; i < pts.length - 1; i += 1) {
      if (
        segmentHitsObstacle(
          pts[i].x,
          pts[i].y,
          pts[i + 1].x,
          pts[i + 1].y,
          obstacles
        )
      ) {
        return false;
      }
    }
    return true;
  };

  // Candidatos ordenados de MENOS curvas (1 codo L) a pasillos limpios (2 codos Z / U exterior)
  const candidates: Array<Array<{ x: number; y: number }>> = [];

  const srcVertical = sourceSide === 'top' || sourceSide === 'bottom';
  const tgtVertical = targetSide === 'top' || targetSide === 'bottom';

  // 1) 1 sola curva (L) cuando un lado sale vertical y el otro entra horizontal (o viceversa)
  if (srcVertical && !tgtVertical) {
    candidates.push([pStart, { x: sourceX, y: targetY }, pEnd]);
  } else if (!srcVertical && tgtVertical) {
    candidates.push([pStart, { x: targetX, y: sourceY }, pEnd]);
  }

  // 2) 2 curvas limpias por punto medio + laneOffset (evita solaparse con cables vecinos)
  if (srcVertical && tgtVertical) {
    const baseMidY = (sOut.y + tOut.y) / 2 + laneOffset;
    const candidateYs = [
      baseMidY,
      baseMidY - 55,
      baseMidY + 55,
      Math.min(sOut.y, tOut.y) - 65 + laneOffset,
      Math.max(sOut.y, tOut.y) + 65 + laneOffset,
    ];
    for (const my of candidateYs) {
      candidates.push([
        pStart,
        { x: sourceX, y: my },
        { x: targetX, y: my },
        pEnd,
      ]);
    }
    // Pasillos laterales exteriores (útil cuando hay una caja como Hyper-V justo entre UCS y Switch!)
    const leftDetourX = Math.min(sourceX, targetX) - 165 + laneOffset;
    const rightDetourX = Math.max(sourceX, targetX) + 165 + laneOffset;
    candidates.push([
      pStart,
      sOut,
      { x: leftDetourX, y: sOut.y },
      { x: leftDetourX, y: tOut.y },
      tOut,
      pEnd,
    ]);
    candidates.push([
      pStart,
      sOut,
      { x: rightDetourX, y: sOut.y },
      { x: rightDetourX, y: tOut.y },
      tOut,
      pEnd,
    ]);
  } else if (!srcVertical && !tgtVertical) {
    const baseMidX = (sOut.x + tOut.x) / 2 + laneOffset;
    const candidateXs = [
      baseMidX,
      baseMidX - 60,
      baseMidX + 60,
      Math.min(sOut.x, tOut.x) - 70 + laneOffset,
      Math.max(sOut.x, tOut.x) + 70 + laneOffset,
    ];
    for (const mx of candidateXs) {
      candidates.push([
        pStart,
        { x: mx, y: sourceY },
        { x: mx, y: targetY },
        pEnd,
      ]);
    }
    // Pasillos superior / inferior para esquivar armarios intermedios (ej. Servidor OPC esquivando Armario Teleco!)
    const topDetourY = Math.min(sourceY, targetY) - 150 + laneOffset;
    const botDetourY = Math.max(sourceY, targetY) + 150 + laneOffset;
    candidates.push([
      pStart,
      sOut,
      { x: sOut.x, y: topDetourY },
      { x: tOut.x, y: topDetourY },
      tOut,
      pEnd,
    ]);
    candidates.push([
      pStart,
      sOut,
      { x: sOut.x, y: botDetourY },
      { x: tOut.x, y: botDetourY },
      tOut,
      pEnd,
    ]);
  } else {
    // Mixto con obstáculos en la L directa: probar Z corta
    candidates.push([
      pStart,
      sOut,
      { x: sOut.x, y: tOut.y },
      tOut,
      pEnd,
    ]);
    candidates.push([
      pStart,
      sOut,
      { x: tOut.x, y: sOut.y },
      tOut,
      pEnd,
    ]);
  }

  const chosen =
    candidates.find((pts) => isPathClear(pts)) ?? candidates[0] ?? [pStart, pEnd];

  // Punto central del tramo más largo para situar la cápsula central (`NAT`, `DLMS`, `Sugerido`)
  let bestSegIdx = 0;
  let bestSegLen = -1;
  for (let i = 0; i < chosen.length - 1; i += 1) {
    const len = Math.hypot(
      chosen[i + 1].x - chosen[i].x,
      chosen[i + 1].y - chosen[i].y
    );
    if (len > bestSegLen) {
      bestSegLen = len;
      bestSegIdx = i;
    }
  }
  const centerX = (chosen[bestSegIdx].x + chosen[bestSegIdx + 1].x) / 2;
  const centerY = (chosen[bestSegIdx].y + chosen[bestSegIdx + 1].y) / 2;

  return {
    svgPath: polylineToRoundedSvgPath(chosen, 9),
    centerX,
    centerY,
    sourcePortPill,
    targetPortPill,
  };
}

export function computeFallbackNodePosition(
  index: number,
  groupLayout?: NodeLayoutEntry
): { x: number; y: number } {
  if (groupLayout) {
    const col = index % 2;
    const row = Math.floor(index / 2);
    return {
      x: groupLayout.x + 48 + col * 270,
      y: groupLayout.y + 72 + row * 165,
    };
  }
  const col = index % 5;
  const row = Math.floor(index / 5);
  return {
    x: 120 + col * 300,
    y: 100 + row * 195,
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
