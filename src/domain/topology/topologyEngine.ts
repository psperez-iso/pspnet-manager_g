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
 * Ordenación Horizontal Apaisada («estilo bien.pdf»):
 * - En `without_cabinets`: coloca el Switch Barra principal centrado horizontalmente como espina dorsal;
 *   distribuye sus vecinos directos mitad en la fila SUPERIOR (Firewall, Router, NPort…) y mitad en la
 *   fila INFERIOR (UCS, Inversores, Hyper-V…), coloca los satélites de 2º salto (ej. Servidor OPC unido a Firewall)
 *   justo al lado horizontal de su equipo padre, y envía los equipos SIN CONEXIÓN a una fila inferior separada.
 * - En `with_cabinets`: dispone los armarios en formato horizontal apaisado centrando el armario principal
 *   y ordenando su interior con la misma espina horizontal para aprovechar al máximo el PDF A4 horizontal.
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
  const colSpacing = options.horizontalGap ?? 320;
  const grpPadX = options.groupPaddingX ?? 52;
  const grpPadY = options.groupPaddingY ?? 68;

  const visibleDevices = devices.filter((d) => !d.isHidden);
  const devMap = new Map(visibleDevices.map((d) => [d.id, d]));

  // Nodos raíz visibles (excluye VMs/iRMC integrados en Hyper-V y equipos metidos en un cuadro Trackers)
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

  // Grafo de adyacencia entre nodos raíz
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

  /**
   * Función auxiliar que organiza un subconjunto de dispositivos en formato HORIZONTAL APAISADO
   * alrededor de su Switch/Hub principal dentro de un origen `(originX, originY)`.
   */
  const layoutHorizontalCluster = (
    subset: Device[],
    centerX: number,
    centerY: number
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
      const w =
        prev?.width ??
        (isSwBus ? Math.max(480, Math.min(760, deg * 135)) : 245);
      const h =
        prev?.height ??
        (isSwBus ? 86 : 132 + (childCountMap.get(d.id) ?? 0) * 56);
      return { w, h };
    };

    if (connected.length > 0) {
      // Elegir el Hub principal (priorizando Switch con mayor grado, o el nodo más conectado)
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

      // Vecinos directos del Hub dentro de este subconjunto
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
        // Routers, Firewalls y conversores WAN/NPort tienden a ir arriba si hay hueco equilibrado (como en bien.pdf)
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

      // Colocar fila SUPERIOR centrada horizontalmente sobre el Switch Barra
      if (topRow.length > 0) {
        const spanTop = (topRow.length - 1) * colSpacing;
        topRow.forEach((dev, idx) => {
          const sz = estSize(dev, degreeOf(dev.id));
          const cx =
            topRow.length === 1
              ? centerX
              : centerX - spanTop / 2 + idx * colSpacing;
          posMap.set(dev.id, {
            x: Math.round(cx - sz.w / 2),
            y: Math.round(centerY - hubSize.h / 2 - 165 - sz.h),
            width: sz.w,
            height: sz.h,
          });
        });
      }

      // Colocar fila INFERIOR centrada horizontalmente bajo el Switch Barra
      if (bottomRow.length > 0) {
        const spanBot = (bottomRow.length - 1) * colSpacing;
        bottomRow.forEach((dev, idx) => {
          const sz = estSize(dev, degreeOf(dev.id));
          const cx =
            bottomRow.length === 1
              ? centerX
              : centerX - spanBot / 2 + idx * colSpacing;
          posMap.set(dev.id, {
            x: Math.round(cx - sz.w / 2),
            y: Math.round(centerY + hubSize.h / 2 + 155),
            width: sz.w,
            height: sz.h,
          });
        });
      }

      // Colocar satélites de 2º salto (ej. Servidor OPC conectado al Firewall, o Contador conectado a NPort)
      // justo al lado horizontal exterior de su nodo padre para lograr líneas cortas y rectas!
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
          const sx = placeOnLeft
            ? anchorBox.x - 135 - sz.w
            : anchorBox.x + anchorBox.width + 135;
          const sy = anchorBox.y + idxSat * (sz.h + 40);

          posMap.set(sat.id, {
            x: Math.round(sx),
            y: Math.round(sy),
            width: sz.w,
            height: sz.h,
          });
        } else {
          // Subgrafo secundario conectado entre sí pero no al Hub principal
          const idxRem = placed.size;
          posMap.set(sat.id, {
            x: Math.round(centerX - 450 + (idxRem % 4) * colSpacing),
            y: Math.round(centerY + 360 + Math.floor(idxRem / 4) * 190),
            width: sz.w,
            height: sz.h,
          });
        }
        placed.add(sat.id);
      }
    }

    // Equipos SIN CONEXIÓN (`isolated`): siempre debajo del esquema para no interferir ni cruzar líneas
    let maxConnectedY = centerY + 120;
    for (const box of posMap.values()) {
      if (box.y + box.height > maxConnectedY) {
        maxConnectedY = box.y + box.height;
      }
    }

    if (isolated.length > 0) {
      const isoRowY = connected.length > 0 ? maxConnectedY + 130 : centerY - 60;
      const cols = Math.min(5, isolated.length);
      isolated.forEach((dev, idx) => {
        const sz = estSize(dev, 0);
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const rowCount = Math.min(cols, isolated.length - r * cols);
        const span = (rowCount - 1) * 290;
        const cx =
          rowCount === 1 ? centerX : centerX - span / 2 + c * 290;

        posMap.set(dev.id, {
          x: Math.round(cx - sz.w / 2),
          y: Math.round(isoRowY + r * 170),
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
      minX = centerX - 160;
      maxX = centerX + 160;
      minY = centerY - 90;
      maxY = centerY + 90;
    }

    return {
      positions: posMap,
      bounds: { minX, minY, maxX, maxY },
    };
  };

  // MODO SIN ARMARIOS: distribución horizontal apaisada global estilo `bien.pdf`
  if (
    viewMode === 'without_cabinets' ||
    groups.filter((g) => !g.hidden).length === 0
  ) {
    const { positions } = layoutHorizontalCluster(rootDevices, 860, 440);
    for (const [devId, box] of positions.entries()) {
      const prev = existingLayouts[devId];
      nextLayouts[devId] = {
        entityId: devId,
        entityKind: 'device',
        x: box.x,
        y: box.y,
        width: prev?.width ?? box.width,
        height: prev?.height,
        hidden: prev?.hidden ?? false,
      };
    }
    return { nodeLayouts: nextLayouts };
  }

  // MODO CON ARMARIOS: distribución horizontal apaisada (armario principal en el centro, satélites a izquierda y derecha prioritariamente para formato 16:9 A4 horizontal)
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
        width: grp.collapsed ? 290 : 340,
        height: grp.collapsed ? 92 : 210,
        localOffsets: new Map(),
      };
    }

    const cluster = layoutHorizontalCluster(members, 0, 0);
    const innerW = cluster.bounds.maxX - cluster.bounds.minX;
    const innerH = cluster.bounds.maxY - cluster.bounds.minY;
    const boxW = Math.max(360, innerW + grpPadX * 2);
    const boxH = Math.max(220, innerH + grpPadY + 42);

    const offsets = new Map<string, { dx: number; dy: number; width: number }>();
    for (const [dId, b] of cluster.positions.entries()) {
      offsets.set(dId, {
        dx: Math.round(b.x - cluster.bounds.minX + grpPadX),
        dy: Math.round(b.y - cluster.bounds.minY + grpPadY),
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

  const hubCenterX = 980;
  const hubCenterY = 480;
  const cabGapX = 155;
  const cabGapY = 125;

  const commitCab = (cab: PreparedHorizontalCab, gx: number, gy: number) => {
    const prevGrp = existingLayouts[cab.group.id];
    const finalW = cab.group.collapsed
      ? 290
      : Math.max(cab.width, prevGrp?.width ?? 0);
    const finalH = cab.group.collapsed
      ? 92
      : Math.max(cab.height, prevGrp?.height ?? 0);

    nextLayouts[cab.group.id] = {
      entityId: cab.group.id,
      entityKind: 'group',
      x: Math.round(gx),
      y: Math.round(gy),
      width: finalW,
      height: finalH,
      hidden: false,
    };

    for (const [dId, off] of cab.localOffsets.entries()) {
      const prevDev = existingLayouts[dId];
      nextLayouts[dId] = {
        entityId: dId,
        entityKind: 'device',
        x: Math.round(gx + off.dx),
        y: Math.round(gy + off.dy),
        width: prevDev?.width ?? off.width,
        height: prevDev?.height,
        hidden: prevDev?.hidden ?? false,
      };
    }
  };

  let overallMaxY = hubCenterY + 250;

  if (preparedCabs.length > 0) {
    const mainCab = preparedCabs[0];
    const mainX = hubCenterX - mainCab.width / 2;
    const mainY = hubCenterY - mainCab.height / 2;
    commitCab(mainCab, mainX, mainY);
    overallMaxY = Math.max(overallMaxY, mainY + mainCab.height);

    // Priorizar alas IZQUIERDA y DERECHA para mantener proporción horizontal 16:9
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

  // Equipos sueltos conectados y debajo los equipos sin conexión
  const tailDevices = [...ungroupedConnected, ...ungroupedIsolated];
  if (tailDevices.length > 0) {
    const cols = Math.min(6, tailDevices.length);
    tailDevices.forEach((dev, idx) => {
      const prev = existingLayouts[dev.id];
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const rowCount = Math.min(cols, tailDevices.length - r * cols);
      const span = (rowCount - 1) * 290;
      const cx = rowCount === 1 ? hubCenterX : hubCenterX - span / 2 + c * 290;
      nextLayouts[dev.id] = {
        entityId: dev.id,
        entityKind: 'device',
        x: Math.round(cx - 122),
        y: Math.round(overallMaxY + 120 + r * 170),
        width: prev?.width,
        height: prev?.height,
        hidden: prev?.hidden ?? false,
      };
    });
  }

  return { nodeLayouts: nextLayouts };
}

/**
 * Función del nuevo botón «Ajustar»:
 * Respeta la estructura general donde el usuario colocó cada elemento, pero:
 * 1. Alinea coordenadas casi colineales (dentro de ±85 px) entre equipos unidos para enderezar líneas torcidas (ej. Firewall sobre Switch).
 * 2. Ajusta automáticamente el tamaño envolvente de los armarios para que todos sus equipos internos queden bien enmarcados dentro.
 */
export function computeSnapAlignAdjustment(params: {
  devices: Device[];
  groups: Group[];
  connections: Connection[];
  currentLayouts: Record<string, NodeLayoutEntry>;
  viewMode: DiagramCabinetViewMode;
}): Record<string, NodeLayoutEntry> {
  const { devices, groups, connections, currentLayouts, viewMode } = params;
  const next: Record<string, NodeLayoutEntry> = {};
  for (const [k, v] of Object.entries(currentLayouts)) {
    next[k] = { ...v };
  }

  const visibleDevices = devices.filter((d) => !d.isHidden);
  const devMap = new Map(visibleDevices.map((d) => [d.id, d]));
  const rootDevices = visibleDevices.filter(
    (d) => resolveRootHostDeviceId(d.id, devMap) === d.id
  );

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
    return d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2 ? 86 : 140;
  };

  // Ordenar de mayor grado a menor grado, y a igual grado anclar primero Switches/Firewalls/Routers para que las hojas se alineen hacia el Switch y no al revés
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

    for (const c of connections) {
      const sRoot = resolveRootHostDeviceId(c.sourceDeviceId, devMap);
      const tRoot = resolveRootHostDeviceId(c.targetDeviceId, devMap);
      const peerId = sRoot === hub.id ? tRoot : tRoot === hub.id ? sRoot : null;
      if (!peerId || anchored.has(peerId)) continue;

      const peerDev = devMap.get(peerId);
      const peerLayout = next[peerId];
      if (!peerDev || !peerLayout) continue;

      const peerW = getWidth(peerDev);
      const peerH = getHeight(peerDev);
      const peerCx = peerLayout.x + peerW / 2;
      const peerCy = peerLayout.y + peerH / 2;

      // Si está casi alineado en X (ej. encima o debajo del centro o dentro de una ranura del Switch), cuadrar a rejilla limpia
      if (Math.abs(peerCx - hubCx) <= 90) {
        peerLayout.x = Math.round(hubCx - peerW / 2);
      } else {
        peerLayout.x = Math.round(peerLayout.x / 20) * 20;
      }

      // Si está casi a la misma altura Y (uno al lado del otro como Servidor OPC y Firewall), igualar centros Y para línea 100% recta!
      if (Math.abs(peerCy - hubCy) <= 85) {
        peerLayout.y = Math.round(hubCy - peerH / 2);
      } else {
        peerLayout.y = Math.round(peerLayout.y / 20) * 20;
      }
    }
  }

  // En vista con armarios, reajustar cada armario para que envuelva limpiamente a sus dispositivos
  if (viewMode === 'with_cabinets') {
    for (const grp of groups.filter((g) => !g.hidden && !g.collapsed)) {
      const env = computeExpandedGroupEnvelope({
        groupId: grp.id,
        devices: rootDevices,
        layouts: next,
        degMap,
      });
      if (env) {
        next[grp.id] = env;
      }
    }
  }

  return next;
}

/**
 * Recalcula la envolvente de un armario (`group`) cuando uno de sus dispositivos internos
 * se mueve manualmente para garantizar que el dispositivo siga permaneciendo dentro del armario.
 */
export function computeExpandedGroupEnvelope(params: {
  groupId: string;
  devices: Device[];
  layouts: Record<string, NodeLayoutEntry>;
  degMap?: Map<string, number>;
}): NodeLayoutEntry | null {
  const { groupId, devices, layouts, degMap } = params;
  const members = devices.filter(
    (d) => d.groupId === groupId && !d.isHidden && layouts[d.id]
  );
  if (members.length === 0) return layouts[groupId] ?? null;

  const padX = 38;
  const padTop = 64;
  const padBottom = 36;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const m of members) {
    const l = layouts[m.id];
    const isSw = m.role === 'switch' && (degMap?.get(m.id) ?? 0) >= 2;
    const w = l.width ?? (isSw ? 480 : 255);
    const h = l.height ?? (isSw ? 90 : 175);
    if (l.x < minX) minX = l.x;
    if (l.y < minY) minY = l.y;
    if (l.x + w > maxX) maxX = l.x + w;
    if (l.y + h > maxY) maxY = l.y + h;
  }

  const prevGrp = layouts[groupId];
  const targetX = Math.min(prevGrp?.x ?? minX - padX, minX - padX);
  const targetY = Math.min(prevGrp?.y ?? minY - padTop, minY - padTop);
  const targetRight = Math.max(
    (prevGrp?.x ?? targetX) + (prevGrp?.width ?? 320),
    maxX + padX
  );
  const targetBottom = Math.max(
    (prevGrp?.y ?? targetY) + (prevGrp?.height ?? 220),
    maxY + padBottom
  );

  return {
    entityId: groupId,
    entityKind: 'group',
    x: Math.round(targetX),
    y: Math.round(targetY),
    width: Math.round(targetRight - targetX),
    height: Math.round(targetBottom - targetY),
    hidden: prevGrp?.hidden ?? false,
  };
}

export const PERIMETER_SLOTS = [0, 1, 2, 3, 4] as const;
export type PerimeterSide = 'top' | 'bottom' | 'left' | 'right';

const SLOT_RATIOS = [0.16, 0.33, 0.5, 0.67, 0.84];

function findClosestHorizontalSlot(
  boxX: number,
  boxWidth: number,
  targetX: number,
  usedSlots: Set<number>
): number {
  let bestSlot = 2;
  let bestDist = Infinity;
  for (const slot of PERIMETER_SLOTS) {
    if (usedSlots.has(slot)) continue;
    const handleX = boxX + boxWidth * SLOT_RATIOS[slot];
    const dist = Math.abs(handleX - targetX);
    if (dist < bestDist) {
      bestDist = dist;
      bestSlot = slot;
    }
  }
  return bestSlot;
}

/**
 * Selección inteligente de puntos de unión:
 * - Prioriza ARRIBA / ABAJO siempre que haya separación vertical suficiente, reservando IZQUIERDA / DERECHA
 *   únicamente cuando dos dispositivos están claramente uno al lado del otro (`|dx| > |dy| * 1.85`) o por saturación (>5 enlaces en ese lado).
 * - Elige la ranura (`0..4`) geométricamente más próxima y alineada con el otro dispositivo para lograr líneas rectas sin escalones innecesarios!
 */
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

  const sideCount = new Map<string, number>();
  const usedSlotsByNodeSide = new Map<string, Set<number>>();

  const getBox = (id: string) => {
    const raw = nodePositions.get(id) ?? { x: 0, y: 0 };
    const w = raw.width ?? (raw.isSwitchBus ? 480 : 245);
    const h = raw.height ?? (raw.isSwitchBus ? 86 : 135);
    return { x: raw.x, y: raw.y, w, h, cx: raw.x + w / 2, cy: raw.y + h / 2, isSw: Boolean(raw.isSwitchBus) };
  };

  // Ordenar las aristas procesando primero las más cortas/directas para que reserven la ranura recta ideal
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

  sortedEdges.forEach((edge, idx) => {
    const sBox = getBox(edge.sourceId);
    const tBox = getBox(edge.targetId);
    const dx = tBox.cx - sBox.cx;
    const dy = tBox.cy - sBox.cy;

    // Preferir TOP / BOTTOM salvo que estén claramente uno al lado del otro (|dy| < 85 y |dx| grande, o |dx| > |dy| * 1.95)
    const clearlySideBySide =
      (Math.abs(dy) < 90 && Math.abs(dx) > 140) ||
      Math.abs(dx) > Math.abs(dy) * 2.1;

    let srcSide: PerimeterSide;
    let tgtSide: PerimeterSide;

    if (clearlySideBySide) {
      srcSide = dx >= 0 ? 'right' : 'left';
      tgtSide = dx >= 0 ? 'left' : 'right';
    } else {
      srcSide = dy >= 0 ? 'bottom' : 'top';
      tgtSide = dy >= 0 ? 'top' : 'bottom';
    }

    // Desbordamiento lateral si un nodo normal ya tiene sus 5 ranuras ocupadas arriba/abajo
    const srcKey = `${edge.sourceId}::${srcSide}`;
    if (!edge.fixedSourceHandle && (sideCount.get(srcKey) ?? 0) >= 5) {
      srcSide = dx >= 0 ? 'right' : 'left';
    }
    const tgtKey = `${edge.targetId}::${tgtSide}`;
    if (!edge.fixedTargetHandle && (sideCount.get(tgtKey) ?? 0) >= 5) {
      tgtSide = dx >= 0 ? 'left' : 'right';
    }

    let sourceHandle = edge.fixedSourceHandle;
    if (!sourceHandle) {
      const k = `${edge.sourceId}::${srcSide}`;
      sideCount.set(k, (sideCount.get(k) ?? 0) + 1);
      const used = usedSlotsByNodeSide.get(k) ?? new Set<number>();
      let slot = 2;
      if (srcSide === 'top' || srcSide === 'bottom') {
        slot = findClosestHorizontalSlot(sBox.x, sBox.w, tBox.cx, used);
      } else {
        slot = findClosestHorizontalSlot(sBox.y, sBox.h, tBox.cy, used);
      }
      used.add(slot);
      usedSlotsByNodeSide.set(k, used);
      sourceHandle = `perim-out-${srcSide}-${slot}`;
    }

    let targetHandle = edge.fixedTargetHandle;
    if (!targetHandle) {
      const k = `${edge.targetId}::${tgtSide}`;
      sideCount.set(k, (sideCount.get(k) ?? 0) + 1);
      const used = usedSlotsByNodeSide.get(k) ?? new Set<number>();
      let slot = 2;
      // Si el origen es un Switch Barra ancho y el destino es un nodo debajo/encima, tratar de usar la ranura del destino que cae exactamente vertical bajo el slot elegido en el Switch!
      const srcSlotMatch = /-(\d)$/.exec(sourceHandle);
      const chosenSrcX =
        srcSlotMatch && (srcSide === 'top' || srcSide === 'bottom')
          ? sBox.x + sBox.w * SLOT_RATIOS[Number(srcSlotMatch[1])]
          : sBox.cx;

      if (tgtSide === 'top' || tgtSide === 'bottom') {
        slot = findClosestHorizontalSlot(tBox.x, tBox.w, chosenSrcX, used);
      } else {
        slot = findClosestHorizontalSlot(tBox.y, tBox.h, sBox.cy, used);
      }
      used.add(slot);
      usedSlotsByNodeSide.set(k, used);
      targetHandle = `perim-in-${tgtSide}-${slot}`;
    }

    const routeLaneOffset = ((idx % 7) - 3) * 14;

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

/**
 * Enrutador ortogonal v4:
 * - Si dos puntos están casi alineados (`|dx| <= 26` en vertical o `|dy| <= 26` en horizontal) y no hay obstáculo en medio,
 *   traza una LÍNEA RECTA ORTOGONAL PERFECTA (evitando la línea diagonal torcida entre Firewall y Switch!).
 * - Si un extremo es un módulo integrado lateral (como `iRMC` dentro de `Hyper-V`), sale hacia afuera del chasis anfitrión
 *   para no cruzar jamás por detrás del propio servidor `Hyper-V`!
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

  // Alineación vertical casi directa (<= 4 px): recta pura sin inclinación visual
  if (
    ((sourceSide === 'bottom' && targetSide === 'top' && targetY > sourceY) ||
      (sourceSide === 'top' && targetSide === 'bottom' && targetY < sourceY)) &&
    Math.abs(sourceX - targetX) <= 4 &&
    !segmentHitsObstacle(sourceX, sourceY, targetX, targetY, obstacles)
  ) {
    return {
      svgPath: `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`,
      centerX: (sourceX + targetX) / 2,
      centerY: (sourceY + targetY) / 2,
      sourcePortPill: { x: sourceX, y: sourceY + sv.dy * pillDist },
      targetPortPill: { x: targetX, y: targetY + tv.dy * pillDist },
    };
  }

  // Alineación horizontal casi directa (<= 4 px): recta horizontal pura
  if (
    ((sourceSide === 'right' && targetSide === 'left' && targetX > sourceX) ||
      (sourceSide === 'left' && targetSide === 'right' && targetX < sourceX)) &&
    Math.abs(sourceY - targetY) <= 4 &&
    !segmentHitsObstacle(sourceX, sourceY, targetX, targetY, obstacles)
  ) {
    return {
      svgPath: `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`,
      centerX: (sourceX + targetX) / 2,
      centerY: (sourceY + targetY) / 2,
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

  // 1) 1 sola curva en L (ideal para Switch arriba/abajo <-> iRMC lateral exterior sin cruzar Hyper-V!)
  if (srcVertical && !tgtVertical) {
    // Verificar que el codo respeta la dirección exterior del puerto lateral (ej. si target es 'left', sourceX debe quedar a la izquierda de targetX!)
    const respectsTargetOutward =
      (targetSide === 'left' && sourceX <= targetX - 18) ||
      (targetSide === 'right' && sourceX >= targetX + 18);
    if (respectsTargetOutward) {
      candidates.push([pStart, { x: sourceX, y: targetY }, pEnd]);
    }
    // Si no, salir primero hacia afuera (`tOut.x`) y subir/bajar en limpio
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
