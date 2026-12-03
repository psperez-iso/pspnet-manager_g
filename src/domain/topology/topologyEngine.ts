import type { DeviceRole } from '../models/catalogs';
import type {
  Connection,
  Device,
  DiagramCabinetViewMode,
  Group,
  NodeLayoutEntry,
} from '../models/entities';

export function getRoleHierarchyRank(role: DeviceRole | string): number {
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
    case 'ucs':
    case 'rtu':
    case 'plc':
    case 'plc_rtu_ucs':
    case 'pc':
      return 3;
    case 'nport_gateway':
    case 'device_cluster':
      return 4;
    case 'inverter':
    case 'tracker':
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
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    const parentId = cursor.clusterParentId ?? cursor.parentDeviceId;
    if (!parentId) break;
    const parent = deviceMap.get(parentId);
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
 * 7 ranuras perimetrales por cara (`0..6`) bien espaciadas para soportar Switches con muchas líneas
 * sin que jamás dos cables tengan que compartir el mismo punto de conexión.
 */
export const PERIMETER_SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;
export type PerimeterSide = 'top' | 'bottom' | 'left' | 'right';
export const SLOT_RATIOS = [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88];

export function parseHandleSideAndSlot(
  handleId?: string
): { side: PerimeterSide; slot: number } | null {
  if (!handleId) return null;
  const m = /^perim-(?:in|out)-(top|bottom|left|right)-(\d+)$/.exec(handleId);
  if (!m) return null;
  return { side: m[1] as PerimeterSide, slot: Number(m[2]) };
}

/**
 * Calcula el recuadro AJUSTADO (ceñido y sin espacio sobrante gigante) de un armario alrededor de sus dispositivos:
 * - Si el usuario NO le ha fijado tamaño manual (`manualSize !== true`), ajusta exactamente el ancho/alto a los miembros (`padX = 24`, `padTop = 52`, `padBottom = 22`), encogiendo si hace falta para que nunca quede gigante.
 * - Si el usuario SÍ cambió manualmente la forma/tamaño del armario (`manualSize === true`), RESPETA ese tamaño manual salvo que un dispositivo se salga físicamente fuera de uno de los bordes, ajustando únicamente lo mínimo indispensable para mantenerlo dentro.
 */
export function computeExpandedGroupEnvelope(params: {
  groupId: string;
  devices: Device[];
  layouts: Record<string, NodeLayoutEntry>;
  degMap?: Map<string, number>;
  childCountMap?: Map<string, number>;
  forceTighten?: boolean;
  compactMode?: boolean;
}): NodeLayoutEntry | null {
  const {
    groupId,
    devices,
    layouts,
    degMap,
    childCountMap,
    forceTighten = false,
    compactMode = false,
  } = params;
  const members = devices.filter(
    (d) =>
      d.groupId === groupId &&
      !d.isHidden &&
      !d.parentDeviceId &&
      !d.clusterParentId &&
      Boolean(layouts[d.id])
  );
  const prevGrp = layouts[groupId];
  if (members.length === 0) return prevGrp ?? null;

  // Márgenes holgados bajo la cabecera del armario (76px) y en la base inferior (38px, especialmente para Hyper-V con hijos)
  const padX = 32;
  const padTop = 76;
  const padBottom = 38;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const m of members) {
    const l = layouts[m.id];
    const isSw = m.role === 'switch' && (degMap?.get(m.id) ?? 0) >= 2;
    const kids = childCountMap?.get(m.id) ?? 0;
    const w = compactMode ? (isSw ? 280 : 68) : l.width ?? (isSw ? 480 : 245);
    const h = compactMode
      ? 68
      : l.height ?? (isSw ? 88 : 144 + kids * 74);
    if (l.x < minX) minX = l.x;
    if (l.y < minY) minY = l.y;
    if (l.x + w > maxX) maxX = l.x + w;
    if (l.y + h > maxY) maxY = l.y + h;
  }

  const tightX = Math.round(minX - padX);
  const tightY = Math.round(minY - padTop);
  const tightRight = Math.round(maxX + padX);
  const tightBottom = Math.round(maxY + padBottom);

  // Si el usuario redimensionó manualmente el armario, respetar su forma/tamaño manual siempre que los miembros quepan dentro
  if (!forceTighten && prevGrp?.manualSize && prevGrp.width && prevGrp.height) {
    const curLeft = prevGrp.x;
    const curTop = prevGrp.y;
    const curRight = prevGrp.x + prevGrp.width;
    const curBottom = prevGrp.y + prevGrp.height;

    const finalLeft = Math.min(curLeft, tightX);
    const finalTop = Math.min(curTop, tightY);
    const finalRight = Math.max(curRight, tightRight);
    const finalBottom = Math.max(curBottom, tightBottom);

    return {
      entityId: groupId,
      entityKind: 'group',
      x: Math.round(finalLeft),
      y: Math.round(finalTop),
      width: Math.round(finalRight - finalLeft),
      height: Math.round(finalBottom - finalTop),
      manualSize: true,
      hidden: prevGrp.hidden ?? false,
    };
  }

  // Envolvente ceñida ajustada exactamente al contenido real (ni gigante ni desbordada)
  return {
    entityId: groupId,
    entityKind: 'group',
    x: tightX,
    y: tightY,
    width: Math.max(280, tightRight - tightX),
    height: Math.max(175, tightBottom - tightY),
    manualSize: false,
    hidden: prevGrp?.hidden ?? false,
  };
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

  const viewMode: DiagramCabinetViewMode = options.viewMode ?? 'with_cabinets';
  const colSpacing = options.horizontalGap ?? 310;
  const grpPadX = options.groupPaddingX ?? 32;
  const grpPadTop = options.groupPaddingY ?? 76;

  const visibleDevices = devices.filter((d) => !d.isHidden);
  const devMap = new Map(visibleDevices.map((d) => [d.id, d]));

  const rootDevices = visibleDevices.filter(
    (d) => resolveRootHostDeviceId(d.id, devMap) === d.id
  );

  const childCountMap = new Map<string, number>();
  for (const dev of visibleDevices) {
    if (dev.parentDeviceId && devMap.has(dev.parentDeviceId)) {
      const rId = resolveRootHostDeviceId(dev.id, devMap);
      if (rId !== dev.id) {
        childCountMap.set(rId, (childCountMap.get(rId) ?? 0) + 1);
      }
    }
  }

  const adj = new Map<string, Set<string>>();
  for (const d of rootDevices) {
    adj.set(d.id, new Set<string>());
  }
  for (const conn of connections) {
    const sRoot = resolveRootHostDeviceId(conn.sourceDeviceId, devMap);
    const tRoot = resolveRootHostDeviceId(conn.targetDeviceId, devMap);
    if (sRoot === tRoot) continue;
    if (adj.has(sRoot) && adj.has(tRoot)) {
      adj.get(sRoot)!.add(tRoot);
      adj.get(tRoot)!.add(sRoot);
    }
  }

  const degreeOf = (id: string) => adj.get(id)?.size ?? 0;
  const nextLayouts: Record<string, NodeLayoutEntry> = { ...existingLayouts };

  const layoutHorizontalCluster = (
    subset: Device[],
    centerX: number,
    centerY: number,
    compactInsideCabinet = false
  ): {
    positions: Map<string, { x: number; y: number; width: number; height: number }>;
    bounds: { minX: number; minY: number; maxX: number; maxY: number };
  } => {
    const posMap = new Map<
      string,
      { x: number; y: number; width: number; height: number }
    >();
    const subsetIds = new Set(subset.map((d) => d.id));

    const connected = subset.filter((d) => degreeOf(d.id) > 0);
    const isolated = subset.filter((d) => degreeOf(d.id) === 0);

    const estSize = (d: Device, deg: number) => {
      const prev = existingLayouts[d.id];
      const isSwBus = d.role === 'switch' && deg >= 2;
      const defaultW = isSwBus
        ? Math.max(440, Math.min(680, deg * 125))
        : 245;
      const w = prev?.manualSize && prev.width ? prev.width : defaultW;
      const h =
        prev?.manualSize && prev.height
          ? prev.height
          : isSwBus
            ? 88
            : 144 + (childCountMap.get(d.id) ?? 0) * 74;
      return { w, h };
    };

    const rowGapY = compactInsideCabinet ? 115 : 148;
    const itemGapX = compactInsideCabinet ? 280 : colSpacing;

    if (connected.length > 0) {
      const sortedByHub = [...connected].sort((a, b) => {
        const aSw = a.role === 'switch' ? 1 : 0;
        const bSw = b.role === 'switch' ? 1 : 0;
        if (aSw !== bSw && degreeOf(a.id) >= 2 && degreeOf(b.id) >= 2) {
          return bSw - aSw;
        }
        const dDiff = degreeOf(b.id) - degreeOf(a.id);
        if (dDiff !== 0) return dDiff;
        return getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role);
      });

      const mainHub = sortedByHub[0];
      const hubSize = estSize(mainHub, degreeOf(mainHub.id));
      const placed = new Set<string>([mainHub.id]);

      posMap.set(mainHub.id, {
        x: Math.round(centerX - hubSize.w / 2),
        y: Math.round(centerY - hubSize.h / 2),
        width: hubSize.w,
        height: hubSize.h,
      });

      const directNeighbors = connected
        .filter((d) => !placed.has(d.id) && adj.get(mainHub.id)?.has(d.id))
        .sort(
          (a, b) =>
            getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role) ||
            a.name.localeCompare(b.name, 'es')
        );

      const topRow: Device[] = [];
      const bottomRow: Device[] = [];

      directNeighbors.forEach((dev) => {
        placed.add(dev.id);
        if (
          (dev.role === 'firewall' || dev.role === 'router' || dev.role === 'vsat_modem') &&
          topRow.length <= Math.ceil(directNeighbors.length / 2)
        ) {
          topRow.push(dev);
        } else if (
          dev.role === 'server' ||
          dev.role === 'hypervisor' ||
          (childCountMap.get(dev.id) ?? 0) > 0
        ) {
          bottomRow.push(dev);
        } else if (topRow.length <= bottomRow.length) {
          topRow.push(dev);
        } else {
          bottomRow.push(dev);
        }
      });

      if (topRow.length > 0) {
        const spanTop = (topRow.length - 1) * itemGapX;
        topRow.forEach((dev, idx) => {
          const sz = estSize(dev, degreeOf(dev.id));
          const cx =
            topRow.length === 1
              ? centerX
              : centerX - spanTop / 2 + idx * itemGapX;
          posMap.set(dev.id, {
            x: Math.round(cx - sz.w / 2),
            y: Math.round(centerY - hubSize.h / 2 - rowGapY - sz.h),
            width: sz.w,
            height: sz.h,
          });
        });
      }

      if (bottomRow.length > 0) {
        const spanBot = (bottomRow.length - 1) * itemGapX;
        bottomRow.forEach((dev, idx) => {
          const sz = estSize(dev, degreeOf(dev.id));
          const cx =
            bottomRow.length === 1
              ? centerX
              : centerX - spanBot / 2 + idx * itemGapX;
          posMap.set(dev.id, {
            x: Math.round(cx - sz.w / 2),
            y: Math.round(centerY + hubSize.h / 2 + rowGapY),
            width: sz.w,
            height: sz.h,
          });
        });
      }

      const remainingConnected = connected.filter((d) => !placed.has(d.id));
      const satelliteOffsetCount = new Map<string, number>();

      for (const sat of remainingConnected) {
        const sz = estSize(sat, degreeOf(sat.id));
        const neighborsPlaced = Array.from(adj.get(sat.id) ?? []).filter(
          (nId) => subsetIds.has(nId) && placed.has(nId)
        );
        const anchorId = neighborsPlaced[0];
        if (anchorId && posMap.has(anchorId)) {
          const anchorBox = posMap.get(anchorId)!;
          const idxSat = satelliteOffsetCount.get(anchorId) ?? 0;
          satelliteOffsetCount.set(anchorId, idxSat + 1);

          const anchorCenter = anchorBox.x + anchorBox.width / 2;
          const placeOnLeft = anchorCenter <= centerX;
          const sideGap = compactInsideCabinet ? 90 : 130;
          const sx = placeOnLeft
            ? anchorBox.x - sideGap - sz.w
            : anchorBox.x + anchorBox.width + sideGap;
          const sy =
            anchorBox.y +
            (anchorBox.height - sz.h) / 2 +
            idxSat * (sz.h + 28);

          posMap.set(sat.id, {
            x: Math.round(sx),
            y: Math.round(sy),
            width: sz.w,
            height: sz.h,
          });
        } else {
          const idxRem = placed.size;
          posMap.set(sat.id, {
            x: Math.round(centerX - 300 + (idxRem % 3) * itemGapX),
            y: Math.round(centerY + 260 + Math.floor(idxRem / 3) * 165),
            width: sz.w,
            height: sz.h,
          });
        }
        placed.add(sat.id);
      }
    }

    let maxConnectedY = centerY + 60;
    for (const box of posMap.values()) {
      if (box.y + box.height > maxConnectedY) {
        maxConnectedY = box.y + box.height;
      }
    }

    if (isolated.length > 0) {
      const isoRowY =
        connected.length > 0
          ? maxConnectedY + (compactInsideCabinet ? 45 : 125)
          : centerY - 60;
      const cols = compactInsideCabinet
        ? Math.min(2, isolated.length)
        : Math.min(5, isolated.length);
      isolated.forEach((dev, idx) => {
        const sz = estSize(dev, 0);
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const rowCount = Math.min(cols, isolated.length - r * cols);
        const span = (rowCount - 1) * 275;
        const cx =
          rowCount === 1 ? centerX : centerX - span / 2 + c * 275;

        posMap.set(dev.id, {
          x: Math.round(cx - sz.w / 2),
          y: Math.round(isoRowY + r * 152),
          width: sz.w,
          height: sz.h,
        });
      });
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of posMap.values()) {
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.width > maxX) maxX = b.x + b.width;
      if (b.y + b.height > maxY) maxY = b.y + b.height;
    }
    if (!Number.isFinite(minX)) {
      minX = centerX - 130;
      maxX = centerX + 130;
      minY = centerY - 75;
      maxY = centerY + 75;
    }

    return {
      positions: posMap,
      bounds: { minX, minY, maxX, maxY },
    };
  };

  if (
    viewMode === 'without_cabinets' ||
    groups.filter((g) => !g.hidden).length === 0
  ) {
    const { positions } = layoutHorizontalCluster(rootDevices, 860, 440, false);
    for (const [devId, box] of positions.entries()) {
      const prev = existingLayouts[devId];
      nextLayouts[devId] = {
        entityId: devId,
        entityKind: 'device',
        x: box.x,
        y: box.y,
        width: prev?.manualSize ? prev.width : box.width,
        height: prev?.manualSize ? prev.height : undefined,
        manualSize: prev?.manualSize ?? false,
        hidden: prev?.hidden ?? false,
      };
    }
    return { nodeLayouts: nextLayouts };
  }

  // MODO CON ARMARIOS: Armarios ceñidos y compactos sin espacio vacío sobrante
  const visibleGroups = groups.filter((g) => !g.hidden);
  const visibleGroupMap = new Map(visibleGroups.map((g) => [g.id, g]));

  const devicesByGroup = new Map<string, Device[]>();
  const ungroupedConnected: Device[] = [];
  const ungroupedIsolated: Device[] = [];

  for (const dev of rootDevices) {
    if (dev.groupId && visibleGroupMap.has(dev.groupId)) {
      const list = devicesByGroup.get(dev.groupId) ?? [];
      list.push(dev);
      devicesByGroup.set(dev.groupId, list);
    } else if (degreeOf(dev.id) > 0) {
      ungroupedConnected.push(dev);
    } else {
      ungroupedIsolated.push(dev);
    }
  }

  interface PreparedHorizontalCab {
    group: Group;
    score: number;
    width: number;
    height: number;
    localOffsets: Map<string, { dx: number; dy: number; width: number }>;
  }

  const preparedCabs: PreparedHorizontalCab[] = visibleGroups.map((grp) => {
    const members = devicesByGroup.get(grp.id) ?? [];
    const score = members.reduce(
      (acc, d) => acc + degreeOf(d.id) * 4 + 1,
      0
    );

    if (grp.collapsed || members.length === 0) {
      return {
        group: grp,
        score,
        width: grp.collapsed ? 280 : 295,
        height: grp.collapsed ? 82 : 175,
        localOffsets: new Map(),
      };
    }

    const cluster = layoutHorizontalCluster(members, 0, 0, true);
    const innerW = cluster.bounds.maxX - cluster.bounds.minX;
    const innerH = cluster.bounds.maxY - cluster.bounds.minY;

    const prevGrp = existingLayouts[grp.id];
    const snugW = Math.max(300, innerW + grpPadX * 2);
    const snugH = Math.max(200, innerH + grpPadTop + 38);

    const boxW =
      prevGrp?.manualSize && prevGrp.width
        ? Math.max(snugW, prevGrp.width)
        : snugW;
    const boxH =
      prevGrp?.manualSize && prevGrp.height
        ? Math.max(snugH, prevGrp.height)
        : snugH;

    const offsets = new Map<string, { dx: number; dy: number; width: number }>();
    for (const [dId, b] of cluster.positions.entries()) {
      offsets.set(dId, {
        dx: Math.round(b.x - cluster.bounds.minX + grpPadX),
        dy: Math.round(b.y - cluster.bounds.minY + grpPadTop),
        width: b.width,
      });
    }

    return {
      group: grp,
      score,
      width: boxW,
      height: boxH,
      localOffsets: offsets,
    };
  });

  preparedCabs.sort(
    (a, b) =>
      b.score - a.score ||
      a.group.sortOrder - b.group.sortOrder ||
      a.group.name.localeCompare(b.group.name, 'es')
  );

  const hubCenterX = 960;
  const hubCenterY = 460;
  const cabGapX = 140;
  const cabGapY = 90;

  const commitCab = (cab: PreparedHorizontalCab, gx: number, gy: number) => {
    const prevGrp = existingLayouts[cab.group.id];
    nextLayouts[cab.group.id] = {
      entityId: cab.group.id,
      entityKind: 'group',
      x: Math.round(gx),
      y: Math.round(gy),
      width: cab.group.collapsed ? 280 : cab.width,
      height: cab.group.collapsed ? 82 : cab.height,
      manualSize: prevGrp?.manualSize ?? false,
      hidden: false,
    };

    for (const [dId, off] of cab.localOffsets.entries()) {
      const prevDev = existingLayouts[dId];
      nextLayouts[dId] = {
        entityId: dId,
        entityKind: 'device',
        x: Math.round(gx + off.dx),
        y: Math.round(gy + off.dy),
        width: prevDev?.manualSize ? prevDev.width : off.width,
        height: prevDev?.manualSize ? prevDev.height : undefined,
        manualSize: prevDev?.manualSize ?? false,
        hidden: prevDev?.hidden ?? false,
      };
    }
  };

  let overallMaxY = hubCenterY + 220;

  if (preparedCabs.length > 0) {
    const mainCab = preparedCabs[0];
    const mainX = hubCenterX - mainCab.width / 2;
    const mainY = hubCenterY - mainCab.height / 2;
    commitCab(mainCab, mainX, mainY);
    overallMaxY = Math.max(overallMaxY, mainY + mainCab.height);

    const leftWing: PreparedHorizontalCab[] = [];
    const rightWing: PreparedHorizontalCab[] = [];

    preparedCabs.slice(1).forEach((sat, idx) => {
      if (idx % 2 === 0) rightWing.push(sat);
      else leftWing.push(sat);
    });

    if (rightWing.length > 0) {
      const totalH =
        rightWing.reduce((s, c) => s + c.height, 0) +
        (rightWing.length - 1) * cabGapY;
      let ry = hubCenterY - totalH / 2;
      const rx = mainX + mainCab.width + cabGapX;
      for (const sat of rightWing) {
        commitCab(sat, rx, ry);
        overallMaxY = Math.max(overallMaxY, ry + sat.height);
        ry += sat.height + cabGapY;
      }
    }

    if (leftWing.length > 0) {
      const totalH =
        leftWing.reduce((s, c) => s + c.height, 0) +
        (leftWing.length - 1) * cabGapY;
      let ly = hubCenterY - totalH / 2;
      for (const sat of leftWing) {
        const lx = mainX - cabGapX - sat.width;
        commitCab(sat, lx, ly);
        overallMaxY = Math.max(overallMaxY, ly + sat.height);
        ly += sat.height + cabGapY;
      }
    }
  }

  const tailDevices = [...ungroupedConnected, ...ungroupedIsolated];
  if (tailDevices.length > 0) {
    const cols = Math.min(6, tailDevices.length);
    tailDevices.forEach((dev, idx) => {
      const prev = existingLayouts[dev.id];
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const rowCount = Math.min(cols, tailDevices.length - r * cols);
      const span = (rowCount - 1) * 285;
      const cx = rowCount === 1 ? hubCenterX : hubCenterX - span / 2 + c * 285;
      nextLayouts[dev.id] = {
        entityId: dev.id,
        entityKind: 'device',
        x: Math.round(cx - 122),
        y: Math.round(overallMaxY + 100 + r * 165),
        width: prev?.width,
        height: prev?.height,
        manualSize: prev?.manualSize ?? false,
        hidden: prev?.hidden ?? false,
      };
    });
  }

  return { nodeLayouts: nextLayouts };
}

/**
 * Ajuste fino al píxel («Ajustar»):
 * 1. Cuadra nodos hojas conectados a Switches/Firewalls/Routers de forma que la coordenada exacta
 *    del punto de unión (ranura X o ranura Y) quede 100% alineada sin micro-escalones (corrige el caso NPort!).
 * 2. Recalcula envolventes ceñidas de los armarios respetando cualquier tamaño manual (`manualSize`).
 */
export function computeSnapAlignAdjustment(params: {
  devices: Device[];
  groups: Group[];
  connections: Connection[];
  currentLayouts: Record<string, NodeLayoutEntry>;
  viewMode: DiagramCabinetViewMode;
  adjustCabinetsToo?: boolean;
}): Record<string, NodeLayoutEntry> {
  const {
    devices,
    groups,
    connections,
    currentLayouts,
    viewMode,
    adjustCabinetsToo = true,
  } = params;
  const next: Record<string, NodeLayoutEntry> = {};
  for (const [k, v] of Object.entries(currentLayouts)) {
    next[k] = { ...v };
  }

  const visibleDevices = devices.filter((d) => !d.isHidden);
  const devMap = new Map(visibleDevices.map((d) => [d.id, d]));
  const rootDevices = visibleDevices.filter(
    (d) => resolveRootHostDeviceId(d.id, devMap) === d.id
  );

  const childCountMap = new Map<string, number>();
  for (const dev of visibleDevices) {
    if (dev.parentDeviceId && devMap.has(dev.parentDeviceId)) {
      const rId = resolveRootHostDeviceId(dev.id, devMap);
      if (rId !== dev.id) {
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

  const getWidth = (d: Device) => {
    const l = next[d.id];
    if (l?.width) return l.width;
    return d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2 ? 480 : 245;
  };
  const getHeight = (d: Device) => {
    const l = next[d.id];
    if (l?.height) return l.height;
    return d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2
      ? 84
      : 126 + (childCountMap.get(d.id) ?? 0) * 56;
  };

  // Paso 1: pre-asignar ranuras sobre las coordenadas actuales para conocer exactamente qué slot usará cada conexión
  const nodePosMap = new Map<
    string,
    { x: number; y: number; width: number; height: number; isSwitchBus: boolean }
  >();
  for (const d of rootDevices) {
    const l = next[d.id];
    if (!l) continue;
    nodePosMap.set(d.id, {
      x: l.x,
      y: l.y,
      width: getWidth(d),
      height: getHeight(d),
      isSwitchBus: d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2,
    });
  }

  const edgeInputs = connections
    .map((c) => ({
      id: c.id,
      sourceId: resolveRootHostDeviceId(c.sourceDeviceId, devMap),
      targetId: resolveRootHostDeviceId(c.targetDeviceId, devMap),
    }))
    .filter(
      (e) =>
        e.sourceId !== e.targetId &&
        nodePosMap.has(e.sourceId) &&
        nodePosMap.has(e.targetId)
    );

  const tentativeHandles = chooseDistributedHandlesForEdges({
    edges: edgeInputs,
    nodePositions: nodePosMap,
  });

  // Paso 2: anclar primero Hubs y alinear al píxel exacto los nodos conectados (si tienen 1 enlace al Hub y están cerca en X o en Y)
  const byDegreeDesc = [...rootDevices].sort((a, b) => {
    const degDiff = (degMap.get(b.id) ?? 0) - (degMap.get(a.id) ?? 0);
    if (degDiff !== 0) return degDiff;
    return getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role);
  });
  const anchored = new Set<string>();

  for (const hub of byDegreeDesc) {
    const hubLayout = next[hub.id];
    if (!hubLayout) continue;
    anchored.add(hub.id);

    const hubW = getWidth(hub);
    const hubH = getHeight(hub);
    const hubCx = hubLayout.x + hubW / 2;
    const hubCy = hubLayout.y + hubH / 2;

    for (const e of edgeInputs) {
      const hubIsSrc = e.sourceId === hub.id;
      const peerId = hubIsSrc ? e.targetId : e.targetId === hub.id ? e.sourceId : null;
      if (!peerId || anchored.has(peerId)) continue;

      const peerDev = devMap.get(peerId);
      const peerLayout = next[peerId];
      if (!peerDev || !peerLayout) continue;

      const peerW = getWidth(peerDev);
      const peerH = getHeight(peerDev);
      const peerCx = peerLayout.x + peerW / 2;
      const peerCy = peerLayout.y + peerH / 2;

      const assigned = tentativeHandles.get(e.id);
      const hubParsed = parseHandleSideAndSlot(
        hubIsSrc ? assigned?.sourceHandle : assigned?.targetHandle
      );
      const peerParsed = parseHandleSideAndSlot(
        hubIsSrc ? assigned?.targetHandle : assigned?.sourceHandle
      );

      // Si se unen horizontalmente (left/right, como Switch ↔ NPort o Firewall ↔ Servidor OPC) y están a altura similar (±110px),
      // igualar exactamente la coordenada Y de las dos ranuras conectadas para que salga una RECTA HORIZONTAL PERFECTA!
      if (
        hubParsed &&
        peerParsed &&
        (hubParsed.side === 'left' || hubParsed.side === 'right') &&
        (peerParsed.side === 'left' || peerParsed.side === 'right') &&
        Math.abs(peerCy - hubCy) <= 115
      ) {
        const hubHandleY = hubLayout.y + hubH * SLOT_RATIOS[hubParsed.slot];
        const peerOffsetY = peerH * SLOT_RATIOS[peerParsed.slot];
        peerLayout.y = Math.round(hubHandleY - peerOffsetY);
      } else if (
        hubParsed &&
        peerParsed &&
        (hubParsed.side === 'top' || hubParsed.side === 'bottom') &&
        (peerParsed.side === 'top' || peerParsed.side === 'bottom') &&
        Math.abs(peerCx - hubCx) <= 105
      ) {
        // Si están encima/debajo cercanos al centro, alinear exactamente las ranuras X para una RECTA VERTICAL PERFECTA!
        const hubHandleX = hubLayout.x + hubW * SLOT_RATIOS[hubParsed.slot];
        const peerOffsetX = peerW * SLOT_RATIOS[peerParsed.slot];
        peerLayout.x = Math.round(hubHandleX - peerOffsetX);
      }
    }
  }

  // Si el usuario eligió ajustar también los armarios, ceñirlos limpiamente alrededor de sus dispositivos según su posición
  if (viewMode === 'with_cabinets' && adjustCabinetsToo) {
    for (const grp of groups.filter((g) => !g.hidden && !g.collapsed)) {
      const env = computeExpandedGroupEnvelope({
        groupId: grp.id,
        devices: rootDevices,
        layouts: next,
        degMap,
        childCountMap,
        forceTighten: true,
      });
      if (env) {
        next[grp.id] = env;
      }
    }
  }

  return next;
}

function findClosestFreeSlot(
  boxStart: number,
  boxSize: number,
  targetCoord: number,
  usedSlots: Set<number>,
  preferredRange?: [number, number]
): number | null {
  // 1) Intentar primero dentro del tramo de VLAN correspondiente del Switch si se indicó
  if (preferredRange) {
    let bestInZone: number | null = null;
    let bestZoneDist = Infinity;
    for (const slot of PERIMETER_SLOTS) {
      if (slot < preferredRange[0] || slot > preferredRange[1]) continue;
      if (usedSlots.has(slot)) continue;
      const coord = boxStart + boxSize * SLOT_RATIOS[slot];
      const dist = Math.abs(coord - targetCoord);
      if (dist < bestZoneDist) {
        bestZoneDist = dist;
        bestInZone = slot;
      }
    }
    if (bestInZone !== null) return bestInZone;
  }

  // 2) Si no hay tramo restringido o estaba lleno, elegir la ranura libre más próxima
  let bestSlot: number | null = null;
  let bestDist = Infinity;
  for (const slot of PERIMETER_SLOTS) {
    if (usedSlots.has(slot)) continue;
    const coord = boxStart + boxSize * SLOT_RATIOS[slot];
    const dist = Math.abs(coord - targetCoord);
    if (dist < bestDist) {
      bestDist = dist;
      bestSlot = slot;
    }
  }
  return bestSlot;
}

/**
 * Asignación de puntos de unión v5 SIN COLISIONES:
 * 1. Primero registra todos los `fixedSourceHandle` / `fixedTargetHandle` en `usedSlotsByNodeSide`
 *    para que NINGÚN otro dispositivo pueda volver a usar una ranura ya ocupada (corrige el solape Trackers + iRMC!).
 * 2. Si todas las 7 ranuras de una cara (arriba/abajo) estuvieran llenas, pasa limpiamente a una ranura libre de la cara lateral más cercana.
 */
export function chooseDistributedHandlesForEdges(params: {
  edges: Array<{
    id: string;
    sourceId: string;
    targetId: string;
    fixedSourceHandle?: string;
    fixedTargetHandle?: string;
    preferredSourceSlotRange?: [number, number];
    preferredTargetSlotRange?: [number, number];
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

  const usedSlotsByNodeSide = new Map<string, Set<number>>();

  const markUsed = (nodeId: string, side: PerimeterSide, slot: number) => {
    const k = `${nodeId}::${side}`;
    const set = usedSlotsByNodeSide.get(k) ?? new Set<number>();
    set.add(slot);
    usedSlotsByNodeSide.set(k, set);
  };

  const getUsed = (nodeId: string, side: PerimeterSide): Set<number> => {
    return usedSlotsByNodeSide.get(`${nodeId}::${side}`) ?? new Set<number>();
  };

  // PASO 1: Reservar de antemano cualquier ranura fija/manual para prohibir que otro enlace la pise!
  const effectiveFixedSrc = new Map<string, string>();
  const effectiveFixedTgt = new Map<string, string>();

  for (const edge of edges) {
    if (edge.fixedSourceHandle) {
      const parsed = parseHandleSideAndSlot(edge.fixedSourceHandle);
      if (parsed) {
        const alreadyTaken = getUsed(edge.sourceId, parsed.side).has(parsed.slot);
        if (!alreadyTaken) {
          markUsed(edge.sourceId, parsed.side, parsed.slot);
          effectiveFixedSrc.set(edge.id, edge.fixedSourceHandle);
        }
        // Si ya estaba ocupada por otra línea, NO se reutiliza y pasa a buscar la ranura libre más próxima!
      } else {
        effectiveFixedSrc.set(edge.id, edge.fixedSourceHandle);
      }
    }

    if (edge.fixedTargetHandle) {
      const parsed = parseHandleSideAndSlot(edge.fixedTargetHandle);
      if (parsed) {
        const alreadyTaken = getUsed(edge.targetId, parsed.side).has(parsed.slot);
        if (!alreadyTaken) {
          markUsed(edge.targetId, parsed.side, parsed.slot);
          effectiveFixedTgt.set(edge.id, edge.fixedTargetHandle);
        }
      } else {
        effectiveFixedTgt.set(edge.id, edge.fixedTargetHandle);
      }
    }
  }

  const getBox = (id: string) => {
    const raw = nodePositions.get(id) ?? { x: 0, y: 0 };
    const w = raw.width ?? (raw.isSwitchBus ? 480 : 245);
    const h = raw.height ?? (raw.isSwitchBus ? 84 : 135);
    return {
      x: raw.x,
      y: raw.y,
      w,
      h,
      cx: raw.x + w / 2,
      cy: raw.y + h / 2,
    };
  };

  // Ordenar de enlaces más cortos/directos a más largos
  const sortedEdges = [...edges].sort((a, b) => {
    const sa = getBox(a.sourceId);
    const ta = getBox(a.targetId);
    const sb = getBox(b.sourceId);
    const tb = getBox(b.targetId);
    return (
      Math.hypot(ta.cx - sa.cx, ta.cy - sa.cy) -
      Math.hypot(tb.cx - sb.cx, tb.cy - sb.cy)
    );
  });

  const allocateUniqueHandle = (
    nodeId: string,
    dirPrefix: 'in' | 'out',
    preferredSide: PerimeterSide,
    fallbackSides: PerimeterSide[],
    box: ReturnType<typeof getBox>,
    peerCoordX: number,
    peerCoordY: number,
    preferredSlotRange?: [number, number]
  ): { handle: string; side: PerimeterSide; slot: number } => {
    const sideOrder = [preferredSide, ...fallbackSides];
    for (const side of sideOrder) {
      const used = getUsed(nodeId, side);
      const freeSlot =
        side === 'top' || side === 'bottom'
          ? findClosestFreeSlot(box.x, box.w, peerCoordX, used, preferredSlotRange)
          : findClosestFreeSlot(box.y, box.h, peerCoordY, used);
      if (freeSlot !== null) {
        markUsed(nodeId, side, freeSlot);
        return {
          handle: `perim-${dirPrefix}-${side}-${freeSlot}`,
          side,
          slot: freeSlot,
        };
      }
    }
    // Último recurso extremo (>28 cables en un mismo equipo pequeño)
    return {
      handle: `perim-${dirPrefix}-${preferredSide}-3`,
      side: preferredSide,
      slot: 3,
    };
  };

  sortedEdges.forEach((edge, idx) => {
    const sBox = getBox(edge.sourceId);
    const tBox = getBox(edge.targetId);
    const dx = tBox.cx - sBox.cx;
    const dy = tBox.cy - sBox.cy;

    const clearlySideBySide =
      (Math.abs(dy) < 95 && Math.abs(dx) > 135) ||
      Math.abs(dx) > Math.abs(dy) * 2.05;

    const prefSrcSide: PerimeterSide = clearlySideBySide
      ? dx >= 0
        ? 'right'
        : 'left'
      : dy >= 0
        ? 'bottom'
        : 'top';

    const prefTgtSide: PerimeterSide = clearlySideBySide
      ? dx >= 0
        ? 'left'
        : 'right'
      : dy >= 0
        ? 'top'
        : 'bottom';

    let sourceHandle = effectiveFixedSrc.get(edge.id);
    let chosenSrcSide: PerimeterSide = prefSrcSide;
    let chosenSrcSlot = 3;

    if (sourceHandle) {
      const p = parseHandleSideAndSlot(sourceHandle);
      if (p) {
        chosenSrcSide = p.side;
        chosenSrcSlot = p.slot;
      }
    } else {
      const fallbacks: PerimeterSide[] =
        prefSrcSide === 'top' || prefSrcSide === 'bottom'
          ? [dx >= 0 ? 'right' : 'left', dx >= 0 ? 'left' : 'right']
          : [dy >= 0 ? 'bottom' : 'top', dy >= 0 ? 'top' : 'bottom'];
      const alloc = allocateUniqueHandle(
        edge.sourceId,
        'out',
        prefSrcSide,
        fallbacks,
        sBox,
        tBox.cx,
        tBox.cy,
        edge.preferredSourceSlotRange
      );
      sourceHandle = alloc.handle;
      chosenSrcSide = alloc.side;
      chosenSrcSlot = alloc.slot;
    }

    let targetHandle = effectiveFixedTgt.get(edge.id);
    if (!targetHandle) {
      const srcExitX =
        chosenSrcSide === 'top' || chosenSrcSide === 'bottom'
          ? sBox.x + sBox.w * SLOT_RATIOS[chosenSrcSlot]
          : sBox.cx;
      const srcExitY =
        chosenSrcSide === 'left' || chosenSrcSide === 'right'
          ? sBox.y + sBox.h * SLOT_RATIOS[chosenSrcSlot]
          : sBox.cy;

      const fallbacks: PerimeterSide[] =
        prefTgtSide === 'top' || prefTgtSide === 'bottom'
          ? [dx >= 0 ? 'left' : 'right', dx >= 0 ? 'right' : 'left']
          : [dy >= 0 ? 'top' : 'bottom', dy >= 0 ? 'bottom' : 'top'];

      const allocTgt = allocateUniqueHandle(
        edge.targetId,
        'in',
        prefTgtSide,
        fallbacks,
        tBox,
        srcExitX,
        srcExitY,
        edge.preferredTargetSlotRange
      );
      targetHandle = allocTgt.handle;
    }

    // Separación determinista de carriles intermedios para que tramos paralelos tampoco se solapen
    const routeLaneOffset = ((idx % 9) - 4) * 14;

    result.set(edge.id, {
      sourceHandle,
      targetHandle,
      routeLaneOffset,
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

  const stub = 28;
  const dirVec = (side: PerimeterSide) => {
    if (side === 'top') return { dx: 0, dy: -1 };
    if (side === 'bottom') return { dx: 0, dy: 1 };
    if (side === 'left') return { dx: -1, dy: 0 };
    return { dx: 1, dy: 0 };
  };

  const sv = dirVec(sourceSide);
  const tv = dirVec(targetSide);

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

  if (
    ((sourceSide === 'bottom' && targetSide === 'top' && targetY > sourceY) ||
      (sourceSide === 'top' && targetSide === 'bottom' && targetY < sourceY)) &&
    Math.abs(sourceX - targetX) <= 6 &&
    !segmentHitsObstacle(sourceX, sourceY, sourceX, targetY, obstacles)
  ) {
    return {
      svgPath: `M ${sourceX} ${sourceY} L ${sourceX} ${targetY}`,
      centerX: sourceX,
      centerY: (sourceY + targetY) / 2,
      sourcePortPill: { x: sourceX, y: sourceY + sv.dy * pillDist },
      targetPortPill: { x: sourceX, y: targetY + tv.dy * pillDist },
    };
  }

  if (
    ((sourceSide === 'right' && targetSide === 'left' && targetX > sourceX) ||
      (sourceSide === 'left' && targetSide === 'right' && targetX < sourceX)) &&
    Math.abs(sourceY - targetY) <= 6 &&
    !segmentHitsObstacle(sourceX, sourceY, targetX, sourceY, obstacles)
  ) {
    return {
      svgPath: `M ${sourceX} ${sourceY} L ${targetX} ${sourceY}`,
      centerX: (sourceX + targetX) / 2,
      centerY: sourceY,
      sourcePortPill: { x: sourceX + sv.dx * pillDist, y: sourceY },
      targetPortPill: { x: targetX + tv.dx * pillDist, y: sourceY },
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

  const candidates: Array<Array<{ x: number; y: number }>> = [];
  const srcVertical = sourceSide === 'top' || sourceSide === 'bottom';
  const tgtVertical = targetSide === 'top' || targetSide === 'bottom';

  if (srcVertical && !tgtVertical) {
    const respectsTargetOutward =
      (targetSide === 'left' && sourceX <= targetX - 18) ||
      (targetSide === 'right' && sourceX >= targetX + 18);
    if (respectsTargetOutward) {
      candidates.push([pStart, { x: sourceX, y: targetY }, pEnd]);
    }
    candidates.push([
      pStart,
      { x: sourceX, y: sOut.y },
      { x: tOut.x, y: sOut.y },
      { x: tOut.x, y: targetY },
      pEnd,
    ]);
  } else if (!srcVertical && tgtVertical) {
    const respectsSourceOutward =
      (sourceSide === 'left' && targetX <= sourceX - 18) ||
      (sourceSide === 'right' && targetX >= sourceX + 18);
    if (respectsSourceOutward) {
      candidates.push([pStart, { x: targetX, y: sourceY }, pEnd]);
    }
    candidates.push([
      pStart,
      { x: sOut.x, y: sourceY },
      { x: sOut.x, y: tOut.y },
      { x: targetX, y: tOut.y },
      pEnd,
    ]);
  } else if (srcVertical && tgtVertical) {
    const baseMidY = (sOut.y + tOut.y) / 2 + laneOffset;
    const candidateYs = [
      baseMidY,
      baseMidY - 50,
      baseMidY + 50,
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
  } else {
    const baseMidX = (sOut.x + tOut.x) / 2 + laneOffset;
    const candidateXs = [
      baseMidX,
      baseMidX - 55,
      baseMidX + 55,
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
  }

  const chosen =
    candidates.find((pts) => isPathClear(pts)) ?? candidates[0] ?? [pStart, pEnd];
  const cleanChosen = simplifyCollinearPoints(chosen);

  let bestSegIdx = 0;
  let bestSegLen = -1;
  for (let i = 0; i < cleanChosen.length - 1; i += 1) {
    const len = Math.hypot(
      cleanChosen[i + 1].x - cleanChosen[i].x,
      cleanChosen[i + 1].y - cleanChosen[i].y
    );
    if (len > bestSegLen) {
      bestSegLen = len;
      bestSegIdx = i;
    }
  }
  const centerX =
    (cleanChosen[bestSegIdx].x + cleanChosen[bestSegIdx + 1].x) / 2;
  const centerY =
    (cleanChosen[bestSegIdx].y + cleanChosen[bestSegIdx + 1].y) / 2;

  return {
    svgPath: polylineToRoundedSvgPath(cleanChosen, 9),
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
      x: groupLayout.x + 28 + col * 265,
      y: groupLayout.y + 54 + row * 155,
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
