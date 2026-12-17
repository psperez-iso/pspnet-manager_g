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

/**
 * 8 ranuras simétricas (`0..7`) diseñadas para que NINGÚN punto caiga jamás en la frontera del 50%
 * (entre 0.42 y 0.58 hay un margen limpio del 16% alrededor de la divisoria bicolor de un Switch Multi-VLAN).
 * - Tramo izquierdo (VLAN 1 de 2): ranuras [0, 3] -> 9%, 20%, 31%, 42%
 * - Tramo derecho  (VLAN 2 de 2): ranuras [4, 7] -> 58%, 69%, 80%, 91%
 */
export const PERIMETER_SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;
export type PerimeterSide = 'top' | 'bottom' | 'left' | 'right';
export const SLOT_RATIOS = [0.12, 0.25, 0.38, 0.5, 0.62, 0.75, 0.88];

/**
 * 8 ranuras simétricas exclusivas para Switches Multi-VLAN (`4` a cada lado en bicolores, CERO puntos en el 50% divisorio):
 * - Mitad izquierda (VLAN 0): ranuras [0, 3] -> 9%, 20%, 31%, 42%
 * - Mitad derecha  (VLAN 1): ranuras [4, 7] -> 58%, 69%, 80%, 91%
 */
export const MULTI_VLAN_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
export const MULTI_VLAN_SLOT_RATIOS = [0.09, 0.2, 0.31, 0.42, 0.58, 0.69, 0.8, 0.91];

export function getSlotRangeForVlanZone(
  zoneIndex: number,
  totalZones: number
): [number, number] {
  if (totalZones <= 1) return [0, 6];
  if (totalZones === 2) {
    return zoneIndex === 0 ? [0, 3] : [4, 7];
  }
  if (zoneIndex === 0) return [0, 1];
  if (zoneIndex === 1) return [3, 4];
  return [6, 7];
}

export function parseHandleSideAndSlot(
  handleId?: string
): { side: PerimeterSide; slot: number } | null {
  if (!handleId) return null;
  const m = /^perim-(?:in|out)-(top|bottom|left|right)-(\d+)$/.exec(handleId);
  if (!m) return null;
  const slotNum = Number(m[2]);
  if (slotNum < 0 || slotNum >= MULTI_VLAN_SLOT_RATIOS.length) return null;
  return { side: m[1] as PerimeterSide, slot: slotNum };
}

export interface SwitchVlanMembershipHint {
  switchId: string;
  zoneIndex: number;
  totalZones: number;
}

export interface AutoLayoutOptions {
  viewMode?: DiagramCabinetViewMode;
  compactSimpleNodes?: boolean;
  horizontalGap?: number;
  verticalGap?: number;
  groupPaddingX?: number;
  groupPaddingY?: number;
  /** Mapa opcional rootDeviceId -> zona VLAN de su Switch para ordenar cada equipo en el lado de su VLAN */
  vlanZoneHints?: Map<string, SwitchVlanMembershipHint>;
  /** Número de VLANs por Switch para dimensionar el ancho del Switch proporcionalmente */
  switchZoneCounts?: Map<string, number>;
}

export interface ComputedAutoLayout {
  nodeLayouts: Record<string, NodeLayoutEntry>;
}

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

  // Márgenes homogéneos en las 4 direcciones (descontando los ~54px de la cabecera superior del armario cuando se ciñe)
  const padX = forceTighten ? 44 : 42;
  const padTop = forceTighten ? 98 : 78;
  const padBottom = forceTighten ? 44 : 40;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const m of members) {
    const l = layouts[m.id];
    const isSw = m.role === 'switch' && (degMap?.get(m.id) ?? 0) >= 2;
    const kids = childCountMap?.get(m.id) ?? 0;
    const w = compactMode ? (isSw ? 280 : 68) : l.width ?? (isSw ? 520 : 245);
    const h = compactMode
      ? 68
      : l.height ?? (isSw ? 88 : 138 + kids * 72);
    if (l.x < minX) minX = l.x;
    if (l.y < minY) minY = l.y;
    if (l.x + w > maxX) maxX = l.x + w;
    if (l.y + h > maxY) maxY = l.y + h;
  }

  const tightX = Math.round(minX - padX);
  const tightY = Math.round(minY - padTop);
  const tightRight = Math.round(maxX + padX);
  const tightBottom = Math.round(maxY + padBottom);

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

  return {
    entityId: groupId,
    entityKind: 'group',
    x: tightX,
    y: tightY,
    width: Math.max(275, tightRight - tightX),
    height: Math.max(175, tightBottom - tightY),
    manualSize: false,
    hidden: prevGrp?.hidden ?? false,
  };
}

/**
 * Evita cualquier solapamiento horizontal entre tarjetas de una misma fila garantizando una separación mínima `minGap`.
 */
function resolveHorizontalRowCollisions(
  items: Array<{ id: string; desiredCx: number; width: number; y: number; height: number }>,
  minGap = 36
): Map<string, { x: number; y: number; width: number; height: number }> {
  const out = new Map<string, { x: number; y: number; width: number; height: number }>();
  if (items.length === 0) return out;

  const sorted = [...items].sort((a, b) => a.desiredCx - b.desiredCx);
  const xs = sorted.map((it) => it.desiredCx - it.width / 2);

  // Barrido izquierda -> derecha para separar solapes
  for (let i = 1; i < sorted.length; i += 1) {
    const prevRight = xs[i - 1] + sorted[i - 1].width;
    if (xs[i] < prevRight + minGap) {
      xs[i] = prevRight + minGap;
    }
  }

  // recentrar suavemente alrededor del centro medio deseado
  const desiredMid =
    (sorted[0].desiredCx + sorted[sorted.length - 1].desiredCx) / 2;
  const actualMid =
    (xs[0] + (xs[sorted.length - 1] + sorted[sorted.length - 1].width)) / 2;
  const shift = desiredMid - actualMid;

  sorted.forEach((it, idx) => {
    out.set(it.id, {
      x: Math.round(xs[idx] + shift),
      y: Math.round(it.y),
      width: it.width,
      height: it.height,
    });
  });

  return out;
}

export function computeDeterministicAutoLayout(params: {
  devices: Device[];
  groups: Group[];
  connections: Connection[];
  existingLayouts?: Record<string, NodeLayoutEntry>;
  lockedUnconfiguredIds?: Set<string>;
  options?: AutoLayoutOptions;
}): ComputedAutoLayout {
  const {
    devices,
    groups,
    connections,
    existingLayouts = {},
    lockedUnconfiguredIds = new Set<string>(),
    options = {},
  } = params;

  const viewMode: DiagramCabinetViewMode = options.viewMode ?? 'with_cabinets';
  const compactSimple = Boolean(options.compactSimpleNodes);
  const colSpacing = compactSimple ? 165 : options.horizontalGap ?? 300;
  const grpPadX = options.groupPaddingX ?? 44;
  const grpPadTop = options.groupPaddingY ?? 98;
  const vlanHints = options.vlanZoneHints ?? new Map<string, SwitchVlanMembershipHint>();
  const switchZoneCounts = options.switchZoneCounts ?? new Map<string, number>();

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
    if (lockedUnconfiguredIds.has(sRoot) || lockedUnconfiguredIds.has(tRoot)) {
      continue;
    }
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
      if (compactSimple) {
        return { w: 84, h: 84 };
      }
      const prev = existingLayouts[d.id];
      const zCnt = switchZoneCounts.get(d.id) ?? 1;
      const isSwBus = d.role === 'switch' && (deg >= 2 || zCnt >= 2);

      const defaultW = isSwBus
        ? Math.max(zCnt >= 2 ? 620 : 480, Math.min(860, deg * 140))
        : 245;
      const w = prev?.manualSize && prev.width ? prev.width : defaultW;
      const h =
        prev?.manualSize && prev.height
          ? prev.height
          : isSwBus
            ? 88
            : 138 + (childCountMap.get(d.id) ?? 0) * 72;
      return { w, h };
    };

    const rowGapY = compactSimple ? 120 : compactInsideCabinet ? 92 : 156;
    const itemGapX = compactSimple ? 155 : compactInsideCabinet ? 275 : colSpacing;

    if (connected.length > 0 && compactSimple) {
      const sortedByDegree = [...connected].sort((a, b) => {
        const dDiff = degreeOf(b.id) - degreeOf(a.id);
        if (dDiff !== 0) return dDiff;
        const aSw = a.role === 'switch' ? 1 : 0;
        const bSw = b.role === 'switch' ? 1 : 0;
        if (aSw !== bSw) return bSw - aSw;
        return getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role);
      });

      const mainHub = sortedByDegree[0];
      const mainSz = estSize(mainHub, degreeOf(mainHub.id));
      const placed = new Set<string>([mainHub.id]);
      const anchoredHubs = new Set<string>([mainHub.id]);

      posMap.set(mainHub.id, {
        x: Math.round(centerX - mainSz.w / 2),
        y: Math.round(centerY - mainSz.h / 2),
        width: mainSz.w,
        height: mainSz.h,
      });

      const secondaryHubs = sortedByDegree.slice(1).filter((cand) => {
        if (degreeOf(cand.id) < 2) return false;
        const exclusivePeers = Array.from(adj.get(cand.id) ?? []).filter(
          (pId) => subsetIds.has(pId) && pId !== mainHub.id
        );
        return exclusivePeers.length >= 1;
      });

      const claimedBySecHub = new Map<string, Device[]>();
      const claimedIds = new Set<string>(secondaryHubs.map((h) => h.id));

      for (const secHub of secondaryHubs) {
        const leaves: Device[] = [];
        for (const peerId of adj.get(secHub.id) ?? []) {
          if (
            peerId === mainHub.id ||
            claimedIds.has(peerId) ||
            !subsetIds.has(peerId)
          ) {
            continue;
          }
          if (!adj.get(mainHub.id)?.has(peerId)) {
            const devObj = subset.find((d) => d.id === peerId);
            if (devObj) {
              leaves.push(devObj);
              claimedIds.add(peerId);
            }
          }
        }
        claimedBySecHub.set(secHub.id, leaves);
      }

      const mainDirectLeaves = connected
        .filter(
          (d) =>
            !placed.has(d.id) &&
            !claimedIds.has(d.id) &&
            adj.get(mainHub.id)?.has(d.id)
        )
        .sort(
          (a, b) =>
            getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role) ||
            a.name.localeCompare(b.name, 'es')
        );

      const ring1Cap = 10;
      mainDirectLeaves.forEach((leaf, idx) => {
        const ringIdx = idx < ring1Cap ? 0 : 1 + Math.floor((idx - ring1Cap) / 14);
        const countInRing =
          ringIdx === 0
            ? Math.min(ring1Cap, mainDirectLeaves.length)
            : Math.min(
                14,
                mainDirectLeaves.length - ring1Cap - (ringIdx - 1) * 14
              );
        const posInRing = ringIdx === 0 ? idx : (idx - ring1Cap) % 14;
        const radius = 195 + ringIdx * 145;
        const angle =
          -Math.PI / 2 +
          (2 * Math.PI * posInRing) / Math.max(1, countInRing) +
          (ringIdx % 2 === 1 ? Math.PI / Math.max(2, countInRing) : 0);
        const sz = estSize(leaf, degreeOf(leaf.id));
        posMap.set(leaf.id, {
          x: Math.round(centerX + Math.cos(angle) * radius - sz.w / 2),
          y: Math.round(centerY + Math.sin(angle) * radius - sz.h / 2),
          width: sz.w,
          height: sz.h,
        });
        placed.add(leaf.id);
      });

      const outerHubRadius =
        mainDirectLeaves.length > ring1Cap
          ? 540
          : mainDirectLeaves.length > 0
            ? 430
            : 320;

      secondaryHubs.forEach((secHub, hIdx) => {
        const hubAngle =
          (2 * Math.PI * hIdx) / Math.max(1, secondaryHubs.length);
        const subCx = centerX + Math.cos(hubAngle) * outerHubRadius;
        const subCy = centerY + Math.sin(hubAngle) * outerHubRadius;
        const hSz = estSize(secHub, degreeOf(secHub.id));

        posMap.set(secHub.id, {
          x: Math.round(subCx - hSz.w / 2),
          y: Math.round(subCy - hSz.h / 2),
          width: hSz.w,
          height: hSz.h,
        });
        placed.add(secHub.id);
        anchoredHubs.add(secHub.id);

        const leaves = claimedBySecHub.get(secHub.id) ?? [];
        const leafRadius = Math.max(155, 120 + leaves.length * 14);
        const fanSpread = Math.min(
          Math.PI * 1.45,
          Math.max(Math.PI * 0.55, leaves.length * 0.42)
        );
        leaves.forEach((leaf, lIdx) => {
          const offsetAngle =
            leaves.length <= 1
              ? 0
              : -fanSpread / 2 + (fanSpread * lIdx) / (leaves.length - 1);
          const a = hubAngle + offsetAngle;
          const lSz = estSize(leaf, degreeOf(leaf.id));
          posMap.set(leaf.id, {
            x: Math.round(subCx + Math.cos(a) * leafRadius - lSz.w / 2),
            y: Math.round(subCy + Math.sin(a) * leafRadius - lSz.h / 2),
            width: lSz.w,
            height: lSz.h,
          });
          placed.add(leaf.id);
        });
      });

      const leftoverConnected = connected.filter((d) => !placed.has(d.id));
      leftoverConnected.forEach((rem, rIdx) => {
        const sz = estSize(rem, degreeOf(rem.id));
        const anchorPeer = Array.from(adj.get(rem.id) ?? []).find((p) =>
          posMap.has(p)
        );
        if (anchorPeer) {
          const ab = posMap.get(anchorPeer)!;
          const acx = ab.x + ab.width / 2;
          const acy = ab.y + ab.height / 2;
          const outAngle =
            Math.atan2(acy - centerY, acx - centerX) +
            (rIdx % 2 === 0 ? 0.25 : -0.25);
          posMap.set(rem.id, {
            x: Math.round(acx + Math.cos(outAngle) * 145 - sz.w / 2),
            y: Math.round(acy + Math.sin(outAngle) * 145 - sz.h / 2),
            width: sz.w,
            height: sz.h,
          });
        } else {
          posMap.set(rem.id, {
            x: Math.round(centerX - 300 + (rIdx % 5) * 155),
            y: Math.round(
              centerY + outerHubRadius + 210 + Math.floor(rIdx / 5) * 145
            ),
            width: sz.w,
            height: sz.h,
          });
        }
        placed.add(rem.id);
      });

      const idsList = Array.from(posMap.keys());
      const minPad = 42;
      for (let iter = 0; iter < 18; iter += 1) {
        let moved = false;
        for (let i = 0; i < idsList.length; i += 1) {
          for (let j = i + 1; j < idsList.length; j += 1) {
            const idA = idsList[i];
            const idB = idsList[j];
            const bA = posMap.get(idA)!;
            const bB = posMap.get(idB)!;
            const overlapX =
              Math.min(bA.x + bA.width + minPad, bB.x + bB.width + minPad) -
              Math.max(bA.x, bB.x);
            const overlapY =
              Math.min(bA.y + bA.height + minPad, bB.y + bB.height + minPad) -
              Math.max(bA.y, bB.y);
            if (overlapX > 0 && overlapY > 0) {
              const cxA = bA.x + bA.width / 2;
              const cyA = bA.y + bA.height / 2;
              const cxB = bB.x + bB.width / 2;
              const cyB = bB.y + bB.height / 2;
              let vx = cxB - cxA;
              let vy = cyB - cyA;
              if (Math.abs(vx) < 1 && Math.abs(vy) < 1) {
                vx = 1;
                vy = 0.5;
              }
              const norm = Math.hypot(vx, vy) || 1;
              const push = Math.min(overlapX, overlapY) * 0.6 + 6;
              const lockA = anchoredHubs.has(idA);
              const lockB = anchoredHubs.has(idB);
              if (!lockA && !lockB) {
                bA.x = Math.round(bA.x - (vx / norm) * (push / 2));
                bA.y = Math.round(bA.y - (vy / norm) * (push / 2));
                bB.x = Math.round(bB.x + (vx / norm) * (push / 2));
                bB.y = Math.round(bB.y + (vy / norm) * (push / 2));
              } else if (lockA && !lockB) {
                bB.x = Math.round(bB.x + (vx / norm) * push);
                bB.y = Math.round(bB.y + (vy / norm) * push);
              } else if (!lockA && lockB) {
                bA.x = Math.round(bA.x - (vx / norm) * push);
                bA.y = Math.round(bA.y - (vy / norm) * push);
              }
              moved = true;
            }
          }
        }
        if (!moved) break;
      }
    } else if (connected.length > 0) {
      const sortedByHub = [...connected].sort((a, b) => {
        const dDiff = degreeOf(b.id) - degreeOf(a.id);
        if (dDiff !== 0) return dDiff;
        const aSw = a.role === 'switch' ? 1 : 0;
        const bSw = b.role === 'switch' ? 1 : 0;
        if (aSw !== bSw) return bSw - aSw;
        return getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role);
      });

      const mainHub = sortedByHub[0];
      const hubSize = estSize(mainHub, degreeOf(mainHub.id));
      const hubLeft = Math.round(centerX - hubSize.w / 2);
      const hubTop = Math.round(centerY - hubSize.h / 2);
      const placed = new Set<string>([mainHub.id]);

      posMap.set(mainHub.id, {
        x: hubLeft,
        y: hubTop,
        width: hubSize.w,
        height: hubSize.h,
      });

      // Ordenar vecinos directos primero por su zona VLAN en el Switch (`0` izq, `1` dcha) para que cada VLAN quede agrupada en su extremo!
      const directNeighbors = connected
        .filter((d) => !placed.has(d.id) && adj.get(mainHub.id)?.has(d.id))
        .sort((a, b) => {
          const za =
            vlanHints.get(a.id)?.switchId === mainHub.id
              ? vlanHints.get(a.id)!.zoneIndex
              : 0.5;
          const zb =
            vlanHints.get(b.id)?.switchId === mainHub.id
              ? vlanHints.get(b.id)!.zoneIndex
              : 0.5;
          if (za !== zb) return za - zb;
          return (
            getRoleHierarchyRank(a.role) - getRoleHierarchyRank(b.role) ||
            a.name.localeCompare(b.name, 'es')
          );
        });

      const topRow: Device[] = [];
      const bottomRow: Device[] = [];

      // Repartir equilibradamente arriba y abajo DENTRO de cada zona VLAN
      const byZone = new Map<number, Device[]>();
      for (const dev of directNeighbors) {
        placed.add(dev.id);
        const z =
          vlanHints.get(dev.id)?.switchId === mainHub.id
            ? vlanHints.get(dev.id)!.zoneIndex
            : -1;
        const arr = byZone.get(z) ?? [];
        arr.push(dev);
        byZone.set(z, arr);
      }

      for (const [, zoneDevs] of Array.from(byZone.entries()).sort(
        (a, b) => a[0] - b[0]
      )) {
        let localTop = 0;
        let localBot = 0;
        for (const dev of zoneDevs) {
          if (
            (dev.role === 'firewall' ||
              dev.role === 'router' ||
              dev.role === 'vsat_modem') &&
            localTop <= Math.ceil(zoneDevs.length / 2)
          ) {
            topRow.push(dev);
            localTop += 1;
          } else if (
            dev.role === 'server' ||
            dev.role === 'hypervisor' ||
            (childCountMap.get(dev.id) ?? 0) > 0
          ) {
            bottomRow.push(dev);
            localBot += 1;
          } else if (localTop <= localBot) {
            topRow.push(dev);
            localTop += 1;
          } else {
            bottomRow.push(dev);
            localBot += 1;
          }
        }
      }

      // Calcular el centro X deseado de cada vecino apuntando a su tramo de color VLAN del Switch y resolver colisiones
      const placeRowAlignedToSwitchZones = (rowDevs: Device[], isTop: boolean) => {
        if (rowDevs.length === 0) return;
        const specs = rowDevs.map((dev, idx) => {
          const sz = estSize(dev, degreeOf(dev.id));
          const hint = vlanHints.get(dev.id);
          let desiredCx: number;
          if (hint && hint.switchId === mainHub.id && hint.totalZones >= 2) {
            // Apuntar al centro geométrico de ese tramo de VLAN en la barra del Switch
            const zoneW = hubSize.w / hint.totalZones;
            const sameZonePeers = rowDevs.filter(
              (p) => vlanHints.get(p.id)?.zoneIndex === hint.zoneIndex
            );
            const posInZone = sameZonePeers.indexOf(dev);
            const zoneCenter = hubLeft + zoneW * (hint.zoneIndex + 0.5);
            const localSpan = (sameZonePeers.length - 1) * itemGapX;
            desiredCx =
              sameZonePeers.length <= 1
                ? zoneCenter
                : zoneCenter - localSpan / 2 + posInZone * itemGapX;
          } else {
            const span = (rowDevs.length - 1) * itemGapX;
            desiredCx =
              rowDevs.length === 1
                ? centerX
                : centerX - span / 2 + idx * itemGapX;
          }
          const y = isTop
            ? hubTop - rowGapY - sz.h
            : hubTop + hubSize.h + rowGapY;
          return { id: dev.id, desiredCx, width: sz.w, y, height: sz.h };
        });

        const resolved = resolveHorizontalRowCollisions(
          specs,
          compactSimple ? 28 : 36
        );
        for (const [id, box] of resolved.entries()) {
          posMap.set(id, box);
        }
      };

      placeRowAlignedToSwitchZones(topRow, true);
      placeRowAlignedToSwitchZones(bottomRow, false);

      // Satélites de 2º salto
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
          const sideGap = compactSimple ? 75 : compactInsideCabinet ? 64 : 125;
          const sx = placeOnLeft
            ? anchorBox.x - sideGap - sz.w
            : anchorBox.x + anchorBox.width + sideGap;
          const sy =
            anchorBox.y +
            (anchorBox.height - sz.h) / 2 +
            idxSat * (sz.h + 26);

          posMap.set(sat.id, {
            x: Math.round(sx),
            y: Math.round(sy),
            width: sz.w,
            height: sz.h,
          });
        } else {
          const idxRem = placed.size;
          posMap.set(sat.id, {
            x: Math.round(centerX - 280 + (idxRem % 3) * itemGapX),
            y: Math.round(centerY + 250 + Math.floor(idxRem / 3) * 160),
            width: sz.w,
            height: sz.h,
          });
        }
        placed.add(sat.id);
      }
    }

    let maxConnectedY = centerY + 40;
    for (const box of posMap.values()) {
      if (box.y + box.height > maxConnectedY) {
        maxConnectedY = box.y + box.height;
      }
    }

    // Equipos sin conexión (dentro de un armario como Router + NPort en Armario Teleco se colocan compactos con separación proporcional corta!)
    if (isolated.length > 0) {
      const isoGapY = compactInsideCabinet ? 38 : 135;
      const isoRowY =
        connected.length > 0 ? maxConnectedY + isoGapY : centerY - 60;
      const cols = compactInsideCabinet
        ? 1
        : Math.min(5, isolated.length);

      isolated.forEach((dev, idx) => {
        const sz = estSize(dev, 0);
        const c = idx % cols;
        const r = Math.floor(idx / cols);
        const rowCount = Math.min(cols, isolated.length - r * cols);
        const colStep = compactSimple ? 130 : 275;
        const span = (rowCount - 1) * colStep;
        const cx =
          rowCount === 1 ? centerX : centerX - span / 2 + c * colStep;
        const rowStepY = compactInsideCabinet ? sz.h + 36 : 155;

        posMap.set(dev.id, {
          x: Math.round(cx - sz.w / 2),
          y: Math.round(isoRowY + r * rowStepY),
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
      minX = centerX - 125;
      maxX = centerX + 125;
      minY = centerY - 70;
      maxY = centerY + 70;
    }

    return {
      positions: posMap,
      bounds: { minX, minY, maxX, maxY },
    };
  };

  if (
    viewMode === 'without_cabinets' ||
    viewMode === 'simple' ||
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

  // MODO CON ARMARIOS: Armarios proporcionales y conscientes de las zonas Multi-VLAN del Switch principal!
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
    dominantVlanZone: number | null;
    width: number;
    height: number;
    localOffsets: Map<string, { dx: number; dy: number; width: number }>;
  }

  const preparedCabs: PreparedHorizontalCab[] = visibleGroups.map((grp) => {
    const members = devicesByGroup.get(grp.id) ?? [];
    const score = members.reduce(
      (acc, d) => acc + degreeOf(d.id) * 4 + (d.role === 'switch' ? 12 : 1),
      0
    );

    // Detectar si los miembros de este armario satélite pertenecen mayoritariamente a la VLAN izquierda (0) o derecha (>=1)
    let zoneSum = 0;
    let zoneCount = 0;
    for (const m of members) {
      const h = vlanHints.get(m.id);
      if (h && h.totalZones >= 2) {
        zoneSum += h.zoneIndex / Math.max(1, h.totalZones - 1);
        zoneCount += 1;
      }
    }
    const dominantVlanZone = zoneCount > 0 ? zoneSum / zoneCount : null;

    if (grp.collapsed || members.length === 0) {
      return {
        group: grp,
        score,
        dominantVlanZone,
        width: grp.collapsed ? 280 : 290,
        height: grp.collapsed ? 82 : 175,
        localOffsets: new Map(),
      };
    }

    const cluster = layoutHorizontalCluster(members, 0, 0, true);
    const innerW = cluster.bounds.maxX - cluster.bounds.minX;
    const innerH = cluster.bounds.maxY - cluster.bounds.minY;

    const prevGrp = existingLayouts[grp.id];
    const snugW = Math.max(285, innerW + grpPadX * 2);
    const snugH = Math.max(180, innerH + grpPadTop + 32);

    const boxW =
      prevGrp?.manualSize && prevGrp.width
        ? Math.max(snugW, prevGrp.width)
        : snugW;
    const boxH =
      prevGrp?.manualSize && prevGrp.height
        ? Math.max(snugH, prevGrp.height)
        : snugH;

    // Centrar proporcionalmente los equipos en el interior del armario (igual margen a izquierda y derecha!)
    const extraW = Math.max(0, boxW - (innerW + grpPadX * 2));
    const extraH = Math.max(0, boxH - (innerH + grpPadTop + 32));

    const offsets = new Map<string, { dx: number; dy: number; width: number }>();
    for (const [dId, b] of cluster.positions.entries()) {
      offsets.set(dId, {
        dx: Math.round(b.x - cluster.bounds.minX + grpPadX + extraW / 2),
        dy: Math.round(b.y - cluster.bounds.minY + grpPadTop + extraH / 2),
        width: b.width,
      });
    }

    return {
      group: grp,
      score,
      dominantVlanZone,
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
  const cabGapY = 85;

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

    // Si un armario satélite pertenece a la VLAN 0 (izquierda), va al ala izquierda; si pertenece a la VLAN >=1 (derecha), va al ala derecha!
    preparedCabs.slice(1).forEach((sat, idx) => {
      if (sat.dominantVlanZone !== null) {
        if (sat.dominantVlanZone < 0.5) leftWing.push(sat);
        else rightWing.push(sat);
      } else if (idx % 2 === 0) {
        rightWing.push(sat);
      } else {
        leftWing.push(sat);
      }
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
 * Compacta y centra proporcionalmente los dispositivos en el interior de cada armario cuando el usuario
 * pulsa «Ajustar -> Sí, ajustar y ceñir armarios» (resuelve el exceso de hueco en Armario Teleco!).
 */
export function compactAndCenterMembersInsideCabinet(params: {
  groupId: string;
  members: Device[];
  layouts: Record<string, NodeLayoutEntry>;
  getWidth: (d: Device) => number;
  getHeight: (d: Device) => number;
}): void {
  const { groupId, members, layouts, getWidth, getHeight } = params;
  const placedMembers = members.filter((m) => Boolean(layouts[m.id]));
  if (placedMembers.length === 0) return;

  // Calcular centro actual del conjunto para mantener el armario en la misma zona donde el usuario lo tenía
  let sumCx = 0;
  let sumCy = 0;
  for (const m of placedMembers) {
    const l = layouts[m.id];
    sumCx += l.x + getWidth(m) / 2;
    sumCy += l.y + getHeight(m) / 2;
  }
  const anchorCx = sumCx / placedMembers.length;
  const anchorCy = sumCy / placedMembers.length;

  if (placedMembers.length >= 2) {
    // Agrupar por filas aproximadas (si difieren > 95 px en Y son filas distintas, ej. Router arriba y Nport abajo en Armario Teleco)
    const sortedByY = [...placedMembers].sort(
      (a, b) => layouts[a.id].y - layouts[b.id].y
    );
    const rows: Device[][] = [];
    for (const dev of sortedByY) {
      const lastRow = rows[rows.length - 1];
      if (!lastRow) {
        rows.push([dev]);
      } else {
        const refY = layouts[lastRow[0].id].y;
        if (Math.abs(layouts[dev.id].y - refY) <= 95) {
          lastRow.push(dev);
        } else {
          rows.push([dev]);
        }
      }
    }

    const rowGapY = 48; // Separación vertical homogénea entre filas internas del armario
    const colGapX = 48; // Separación horizontal homogénea entre dispositivos del mismo armario

    const rowHeights = rows.map((r) =>
      Math.max(...r.map((d) => getHeight(d)))
    );
    const totalInnerH =
      rowHeights.reduce((s, h) => s + h, 0) + (rows.length - 1) * rowGapY;

    let cursorY = anchorCy - totalInnerH / 2;
    rows.forEach((rowDevs, rIdx) => {
      rowDevs.sort((a, b) => layouts[a.id].x - layouts[b.id].x);
      const totalRowW =
        rowDevs.reduce((s, d) => s + getWidth(d), 0) +
        (rowDevs.length - 1) * colGapX;
      let cursorX = anchorCx - totalRowW / 2;
      const rH = rowHeights[rIdx];

      for (const dev of rowDevs) {
        const w = getWidth(dev);
        const h = getHeight(dev);
        layouts[dev.id] = {
          ...layouts[dev.id],
          x: Math.round(cursorX),
          y: Math.round(cursorY + (rH - h) / 2),
        };
        cursorX += w + colGapX;
      }
      cursorY += rH + rowGapY;
    });
  }

  const padX = 44;
  const padTop = 98;
  const padBottom = 44;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const m of placedMembers) {
    const l = layouts[m.id];
    const w = getWidth(m);
    const h = getHeight(m);
    if (l.x < minX) minX = l.x;
    if (l.y < minY) minY = l.y;
    if (l.x + w > maxX) maxX = l.x + w;
    if (l.y + h > maxY) maxY = l.y + h;
  }

  layouts[groupId] = {
    entityId: groupId,
    entityKind: 'group',
    x: Math.round(minX - padX),
    y: Math.round(minY - padTop),
    width: Math.max(275, Math.round(maxX - minX + padX * 2)),
    height: Math.max(175, Math.round(maxY - minY + padTop + padBottom)),
    manualSize: false,
    hidden: layouts[groupId]?.hidden ?? false,
  };
}

export function computeSnapAlignAdjustment(params: {
  devices: Device[];
  groups: Group[];
  connections: Connection[];
  currentLayouts: Record<string, NodeLayoutEntry>;
  viewMode: DiagramCabinetViewMode;
  adjustCabinetsToo?: boolean;
  compactSimpleNodes?: boolean;
}): Record<string, NodeLayoutEntry> {
  const {
    devices,
    groups,
    connections,
    currentLayouts,
    viewMode,
    adjustCabinetsToo = true,
    compactSimpleNodes = false,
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
    if (compactSimpleNodes) return 84;
    const l = next[d.id];
    const isSw = d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2;
    if (l?.width) return l.width;
    return isSw ? 520 : 245;
  };
  const getHeight = (d: Device) => {
    if (compactSimpleNodes) return 84;
    const l = next[d.id];
    const isSw = d.role === 'switch' && (degMap.get(d.id) ?? 0) >= 2;
    if (l?.height) return l.height;
    return isSw ? 88 : 138 + (childCountMap.get(d.id) ?? 0) * 72;
  };

  // Si estamos en vista Con armarios y el usuario pidió ceñir/ajustar los armarios,
  // primero compactar y centrar simétricamente los dispositivos de los armarios satélite pequeños (ej. Armario Teleco con Router + NPort)
  if (viewMode === 'with_cabinets' && adjustCabinetsToo) {
    for (const grp of groups.filter((g) => !g.hidden && !g.collapsed)) {
      const members = rootDevices.filter((d) => d.groupId === grp.id);
      const hasMainSwitch = members.some(
        (m) => m.role === 'switch' && (degMap.get(m.id) ?? 0) >= 2
      );
      if (!hasMainSwitch && members.length > 0) {
        compactAndCenterMembersInsideCabinet({
          groupId: grp.id,
          members,
          layouts: next,
          getWidth,
          getHeight,
        });
      }
    }
  }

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
        const hubHandleX = hubLayout.x + hubW * SLOT_RATIOS[hubParsed.slot];
        const peerOffsetX = peerW * SLOT_RATIOS[peerParsed.slot];
        peerLayout.x = Math.round(hubHandleX - peerOffsetX);
      }
    }
  }

  // Re-ceñir todos los armarios tras alinear dispositivos si `adjustCabinetsToo === true`
  if (viewMode === 'with_cabinets' && adjustCabinetsToo) {
    for (const grp of groups.filter((g) => !g.hidden && !g.collapsed)) {
      const env = computeExpandedGroupEnvelope({
        groupId: grp.id,
        devices: rootDevices,
        layouts: next,
        degMap,
        childCountMap,
        forceTighten: true,
        compactMode: compactSimpleNodes,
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
  preferredRange?: [number, number],
  useMultiVlan8Slots = false,
  singleCenterSlotOnly = false
): number | null {
  if (singleCenterSlotOnly) {
    return usedSlots.has(3) ? null : 3;
  }
  const slotsArr: readonly number[] =
    useMultiVlan8Slots || Boolean(preferredRange)
      ? MULTI_VLAN_SLOTS
      : PERIMETER_SLOTS;
  const ratiosArr =
    useMultiVlan8Slots || Boolean(preferredRange)
      ? MULTI_VLAN_SLOT_RATIOS
      : SLOT_RATIOS;

  if (preferredRange) {
    let bestInZone: number | null = null;
    let bestZoneDist = Infinity;
    for (const slot of slotsArr) {
      if (slot < preferredRange[0] || slot > preferredRange[1]) continue;
      if (usedSlots.has(slot)) continue;
      const coord = boxStart + boxSize * ratiosArr[slot];
      const dist = Math.abs(coord - targetCoord);
      if (dist < bestZoneDist) {
        bestZoneDist = dist;
        bestInZone = slot;
      }
    }
    if (bestInZone !== null) return bestInZone;
  }

  let bestSlot: number | null = null;
  let bestDist = Infinity;
  for (const slot of slotsArr) {
    if (usedSlots.has(slot)) continue;
    const coord = boxStart + boxSize * ratiosArr[slot];
    const dist = Math.abs(coord - targetCoord);
    if (dist < bestDist) {
      bestDist = dist;
      bestSlot = slot;
    }
  }
  return bestSlot;
}

export function isHandleCompatibleWithVlanSlotRange(
  handleId: string,
  allowedRange?: [number, number]
): boolean {
  if (!allowedRange || (allowedRange[0] === 0 && allowedRange[1] >= 6)) {
    return true;
  }
  const parsed = parseHandleSideAndSlot(handleId);
  if (!parsed) return true;
  if (parsed.side === 'top' || parsed.side === 'bottom') {
    return parsed.slot >= allowedRange[0] && parsed.slot <= allowedRange[1];
  }
  if (parsed.side === 'left') {
    return allowedRange[0] === 0;
  }
  if (parsed.side === 'right') {
    return allowedRange[1] >= 6;
  }
  return true;
}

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
    {
      x: number;
      y: number;
      width?: number;
      height?: number;
      isSwitchBus?: boolean;
      isMultiVlanSwitch?: boolean;
      singleSlotPerSide?: boolean;
      forbiddenSides?: ReadonlySet<PerimeterSide>;
    }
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

  // PASO 1: Validar y reservar handles manuales/fijos (descartando sólo si violan una zona VLAN ajena o pisan un punto ocupado)
  const effectiveFixedSrc = new Map<string, string>();
  const effectiveFixedTgt = new Map<string, string>();

  for (const edge of edges) {
    const srcForbidden = nodePositions.get(edge.sourceId)?.forbiddenSides;
    const tgtForbidden = nodePositions.get(edge.targetId)?.forbiddenSides;

    if (
      edge.fixedSourceHandle &&
      isHandleCompatibleWithVlanSlotRange(
        edge.fixedSourceHandle,
        edge.preferredSourceSlotRange
      )
    ) {
      const parsed = parseHandleSideAndSlot(edge.fixedSourceHandle);
      if (parsed) {
        if (
          !srcForbidden?.has(parsed.side) &&
          !getUsed(edge.sourceId, parsed.side).has(parsed.slot)
        ) {
          markUsed(edge.sourceId, parsed.side, parsed.slot);
          effectiveFixedSrc.set(edge.id, edge.fixedSourceHandle);
        }
      } else {
        effectiveFixedSrc.set(edge.id, edge.fixedSourceHandle);
      }
    }

    if (
      edge.fixedTargetHandle &&
      isHandleCompatibleWithVlanSlotRange(
        edge.fixedTargetHandle,
        edge.preferredTargetSlotRange
      )
    ) {
      const parsed = parseHandleSideAndSlot(edge.fixedTargetHandle);
      if (parsed) {
        if (
          !tgtForbidden?.has(parsed.side) &&
          !getUsed(edge.targetId, parsed.side).has(parsed.slot)
        ) {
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
    const w = raw.width ?? (raw.isSwitchBus ? 520 : 245);
    const h = raw.height ?? (raw.isSwitchBus ? 88 : 138);
    return {
      x: raw.x,
      y: raw.y,
      w,
      h,
      cx: raw.x + w / 2,
      cy: raw.y + h / 2,
      isSw: Boolean(raw.isSwitchBus),
      isMultiVlan: Boolean(raw.isMultiVlanSwitch),
      singleSlot: Boolean(raw.singleSlotPerSide),
      forbiddenSides: raw.forbiddenSides,
    };
  };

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
    // Si tiene restricción de tramo VLAN en un Switch, filtrar los fallback laterales para no cruzar nunca al extremo de otra VLAN!
    const validFallbacks = fallbackSides.filter((side) => {
      if (!preferredSlotRange || (preferredSlotRange[0] === 0 && preferredSlotRange[1] === 6)) {
        return true;
      }
      if (side === 'left') return preferredSlotRange[0] === 0;
      if (side === 'right') return preferredSlotRange[1] >= 6;
      return true;
    });

    const allAllowedSides = (
      ['top', 'bottom', 'left', 'right'] as PerimeterSide[]
    ).filter((s) => !box.forbiddenSides?.has(s));
    const sideOrder = [preferredSide, ...validFallbacks, ...allAllowedSides].filter(
      (side, index, arr) =>
        !box.forbiddenSides?.has(side) && arr.indexOf(side) === index
    );
    for (const side of sideOrder) {
      const used = getUsed(nodeId, side);
      const rangeForSide =
        side === 'top' || side === 'bottom' ? preferredSlotRange : undefined;
      const freeSlot =
        side === 'top' || side === 'bottom'
          ? findClosestFreeSlot(
              box.x,
              box.w,
              peerCoordX,
              used,
              rangeForSide,
              box.isMultiVlan,
              box.singleSlot
            )
          : findClosestFreeSlot(
              box.y,
              box.h,
              peerCoordY,
              used,
              undefined,
              false,
              box.singleSlot
            );
      if (freeSlot !== null) {
        markUsed(nodeId, side, freeSlot);
        return {
          handle: `perim-${dirPrefix}-${side}-${freeSlot}`,
          side,
          slot: freeSlot,
        };
      }
    }
    const safeSide = sideOrder[0] ?? preferredSide;
    const safeDefault = box.singleSlot ? 3 : preferredSlotRange ? preferredSlotRange[0] : 3;
    return {
      handle: `perim-${dirPrefix}-${safeSide}-${safeDefault}`,
      side: safeSide,
      slot: safeDefault,
    };
  };

  sortedEdges.forEach((edge, idx) => {
    const sBox = getBox(edge.sourceId);
    const tBox = getBox(edge.targetId);
    const dx = tBox.cx - sBox.cx;
    const dy = tBox.cy - sBox.cy;

    // Si alguno de los dos es un Switch Multi-VLAN con tramo asignado, priorizar SIEMPRE arriba/abajo sobre ese tramo coloreado (salvo que esté a la misma altura en su propio extremo exterior)
    const hasSrcZone = Boolean(
      edge.preferredSourceSlotRange &&
        !(edge.preferredSourceSlotRange[0] === 0 && edge.preferredSourceSlotRange[1] >= 6)
    );
    const hasTgtZone = Boolean(
      edge.preferredTargetSlotRange &&
        !(edge.preferredTargetSlotRange[0] === 0 && edge.preferredTargetSlotRange[1] >= 6)
    );

    const clearlySideBySide =
      !hasSrcZone &&
      !hasTgtZone &&
      ((Math.abs(dy) < 95 && Math.abs(dx) > 135) ||
        Math.abs(dx) > Math.abs(dy) * 2.05);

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
      const srcRatios =
        sBox.isMultiVlan || hasSrcZone ? MULTI_VLAN_SLOT_RATIOS : SLOT_RATIOS;
      const srcExitX =
        chosenSrcSide === 'top' || chosenSrcSide === 'bottom'
          ? sBox.x + sBox.w * (srcRatios[chosenSrcSlot] ?? 0.5)
          : sBox.cx;
      const srcExitY =
        chosenSrcSide === 'left' || chosenSrcSide === 'right'
          ? sBox.y + sBox.h * (SLOT_RATIOS[chosenSrcSlot] ?? 0.5)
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

    const routeLaneOffset = ((idx % 9) - 4) * 14;

    result.set(edge.id, {
      sourceHandle,
      targetHandle,
      routeLaneOffset,
    });
  });

  // PASO 3: DESCRUCE AUTOMÁTICO DE PUNTOS DE UNIÓN Y ESCALONADO PLANAR DE CARRILES (1.png -> 2.png -> 3.png)
  interface SideGroupMember {
    edgeId: string;
    isSource: boolean;
    isFixed: boolean;
    dirPrefix: 'in' | 'out';
    slot: number;
    peerCoord: number;
    ownExitCoord: number;
    range?: [number, number];
  }

  const byNodeSide = new Map<string, SideGroupMember[]>();
  for (const edge of edges) {
    const cur = result.get(edge.id);
    if (!cur) continue;
    const sBox = getBox(edge.sourceId);
    const tBox = getBox(edge.targetId);

    const pSrc = parseHandleSideAndSlot(cur.sourceHandle);
    if (pSrc) {
      const k = `${edge.sourceId}::${pSrc.side}`;
      const list = byNodeSide.get(k) ?? [];
      const isHorizSide = pSrc.side === 'top' || pSrc.side === 'bottom';
      const ratios = sBox.isMultiVlan ? MULTI_VLAN_SLOT_RATIOS : SLOT_RATIOS;
      list.push({
        edgeId: edge.id,
        isSource: true,
        isFixed: effectiveFixedSrc.has(edge.id),
        dirPrefix: cur.sourceHandle.startsWith('perim-in-') ? 'in' : 'out',
        slot: pSrc.slot,
        peerCoord: isHorizSide ? tBox.cx : tBox.cy,
        ownExitCoord: isHorizSide
          ? sBox.x + sBox.w * (ratios[pSrc.slot] ?? 0.5)
          : sBox.y + sBox.h * (SLOT_RATIOS[pSrc.slot] ?? 0.5),
        range: edge.preferredSourceSlotRange,
      });
      byNodeSide.set(k, list);
    }

    const pTgt = parseHandleSideAndSlot(cur.targetHandle);
    if (pTgt) {
      const k = `${edge.targetId}::${pTgt.side}`;
      const list = byNodeSide.get(k) ?? [];
      const isHorizSide = pTgt.side === 'top' || pTgt.side === 'bottom';
      const ratios = tBox.isMultiVlan ? MULTI_VLAN_SLOT_RATIOS : SLOT_RATIOS;
      list.push({
        edgeId: edge.id,
        isSource: false,
        isFixed: effectiveFixedTgt.has(edge.id),
        dirPrefix: cur.targetHandle.startsWith('perim-out-') ? 'out' : 'in',
        slot: pTgt.slot,
        peerCoord: isHorizSide ? sBox.cx : sBox.cy,
        ownExitCoord: isHorizSide
          ? tBox.x + tBox.w * (ratios[pTgt.slot] ?? 0.5)
          : tBox.y + tBox.h * (SLOT_RATIOS[pTgt.slot] ?? 0.5),
        range: edge.preferredTargetSlotRange,
      });
      byNodeSide.set(k, list);
    }
  }

  for (const [nodeSideKey, members] of byNodeSide.entries()) {
    if (members.length < 2) continue;
    const [nodeId, sideStr] = nodeSideKey.split('::') as [string, PerimeterSide];
    const box = getBox(nodeId);
    if (box.singleSlot) continue;

    const byRangeKey = new Map<string, SideGroupMember[]>();
    for (const m of members) {
      const rk = m.range ? `${m.range[0]}-${m.range[1]}` : 'all';
      const arr = byRangeKey.get(rk) ?? [];
      arr.push(m);
      byRangeKey.set(rk, arr);
    }

    for (const subGroup of byRangeKey.values()) {
      const movable = subGroup.filter((m) => !m.isFixed);
      if (movable.length >= 2) {
        const sortedSlots = [...movable.map((m) => m.slot)].sort((a, b) => a - b);
        const sortedByPeer = [...movable].sort(
          (a, b) => a.peerCoord - b.peerCoord
        );
        const ratios =
          (sideStr === 'top' || sideStr === 'bottom') &&
          (box.isMultiVlan || Boolean(movable[0]?.range))
            ? MULTI_VLAN_SLOT_RATIOS
            : SLOT_RATIOS;

        sortedByPeer.forEach((m, idx) => {
          const nextSlot = sortedSlots[idx];
          m.slot = nextSlot;
          m.ownExitCoord =
            sideStr === 'top' || sideStr === 'bottom'
              ? box.x + box.w * (ratios[nextSlot] ?? 0.5)
              : box.y + box.h * (SLOT_RATIOS[nextSlot] ?? 0.5);
          const nextHandle = `perim-${m.dirPrefix}-${sideStr}-${nextSlot}`;
          const rec = result.get(m.edgeId)!;
          if (m.isSource) rec.sourceHandle = nextHandle;
          else rec.targetHandle = nextHandle;
        });
      }
    }

    // Escalonado planar de carriles horizontales para evitar tanto cruces como líneas superpuestas
    if (sideStr === 'top' || sideStr === 'bottom') {
      const ordered = [...members].sort((a, b) => a.slot - b.slot);
      const step = 18;
      const goingRight = ordered.filter((m) => m.peerCoord >= m.ownExitCoord);
      const goingLeft = ordered.filter((m) => m.peerCoord < m.ownExitCoord);

      if (sideStr === 'top') {
        goingRight.forEach((m, i) => {
          const centered = i - (goingRight.length - 1) / 2;
          result.get(m.edgeId)!.routeLaneOffset = Math.round(centered * step);
        });
        goingLeft.forEach((m, i) => {
          const centered = (goingLeft.length - 1) / 2 - i;
          result.get(m.edgeId)!.routeLaneOffset = Math.round(centered * step);
        });
      } else {
        goingRight.forEach((m, i) => {
          const centered = (goingRight.length - 1) / 2 - i;
          result.get(m.edgeId)!.routeLaneOffset = Math.round(centered * step);
        });
        goingLeft.forEach((m, i) => {
          const centered = i - (goingLeft.length - 1) / 2;
          result.get(m.edgeId)!.routeLaneOffset = Math.round(centered * step);
        });
      }
    }
  }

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
  polylinePoints: Array<{ x: number; y: number }>;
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
      polylinePoints: [
        { x: sourceX, y: sourceY },
        { x: sourceX, y: targetY },
      ],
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
      polylinePoints: [
        { x: sourceX, y: sourceY },
        { x: targetX, y: sourceY },
      ],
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
    const rawCandidateYs = [
      baseMidY,
      baseMidY - 26,
      baseMidY + 26,
      baseMidY - 54,
      baseMidY + 54,
      baseMidY - 88,
      baseMidY + 88,
      Math.min(sOut.y, tOut.y) - 52 + laneOffset * 0.5,
      Math.max(sOut.y, tOut.y) + 52 + laneOffset * 0.5,
      Math.min(sourceY, targetY) - 76,
      Math.max(sourceY, targetY) + 76,
      Math.min(sourceY, targetY) - 135,
      Math.max(sourceY, targetY) + 135,
    ];
    const validMidYs = rawCandidateYs.filter((my) => {
      const okSrc = sourceSide === 'top' ? my <= sourceY - 16 : my >= sourceY + 16;
      const okTgt = targetSide === 'top' ? my <= targetY - 16 : my >= targetY + 16;
      return okSrc && okTgt;
    });
    for (const my of validMidYs.length > 0 ? validMidYs : [sOut.y]) {
      candidates.push([
        pStart,
        { x: sourceX, y: my },
        { x: targetX, y: my },
        pEnd,
      ]);
    }
    for (const pad of [145, 235, 330]) {
      const leftDetourX = Math.min(sourceX, targetX) - pad + laneOffset * 0.4;
      const rightDetourX = Math.max(sourceX, targetX) + pad + laneOffset * 0.4;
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
    }
  } else {
    const baseMidX = (sOut.x + tOut.x) / 2 + laneOffset;
    const rawCandidateXs = [
      baseMidX,
      baseMidX - 36,
      baseMidX + 36,
      baseMidX - 72,
      baseMidX + 72,
      Math.min(sOut.x, tOut.x) - 65 + laneOffset * 0.5,
      Math.max(sOut.x, tOut.x) + 65 + laneOffset * 0.5,
      Math.min(sourceX, targetX) - 115,
      Math.max(sourceX, targetX) + 115,
    ];
    const validMidXs = rawCandidateXs.filter((mx) => {
      const okSrc = sourceSide === 'left' ? mx <= sourceX - 16 : mx >= sourceX + 16;
      const okTgt = targetSide === 'left' ? mx <= targetX - 16 : mx >= targetX + 16;
      return okSrc && okTgt;
    });
    for (const mx of validMidXs.length > 0 ? validMidXs : [sOut.x]) {
      candidates.push([
        pStart,
        { x: mx, y: sourceY },
        { x: mx, y: targetY },
        pEnd,
      ]);
    }
    for (const pad of [135, 225, 320]) {
      const topDetourY = Math.min(sourceY, targetY) - pad + laneOffset * 0.4;
      const botDetourY = Math.max(sourceY, targetY) + pad + laneOffset * 0.4;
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
  }

  if (srcVertical !== tgtVertical) {
    for (const extra of [60, -60, 130, -130, 210, -210]) {
      if (srcVertical) {
        const my = sOut.y + (sourceSide === 'top' ? -Math.abs(extra) : Math.abs(extra));
        candidates.push([
          pStart,
          { x: sourceX, y: my },
          { x: tOut.x, y: my },
          { x: tOut.x, y: targetY },
          pEnd,
        ]);
      } else {
        const mx = sOut.x + (sourceSide === 'left' ? -Math.abs(extra) : Math.abs(extra));
        candidates.push([
          pStart,
          { x: mx, y: sourceY },
          { x: mx, y: tOut.y },
          { x: targetX, y: tOut.y },
          pEnd,
        ]);
      }
    }
  }

  const countHits = (rawPts: Array<{ x: number; y: number }>): number => {
    const pts = simplifyCollinearPoints(rawPts);
    let hits = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      for (const ob of obstacles) {
        if (
          segmentHitsObstacle(
            pts[i].x,
            pts[i].y,
            pts[i + 1].x,
            pts[i + 1].y,
            [ob]
          )
        ) {
          hits += 1;
        }
      }
    }
    return hits;
  };

  let chosen = candidates.find((pts) => isPathClear(pts));
  if (!chosen && candidates.length > 0) {
    let bestHits = Infinity;
    let bestCandidate = candidates[0];
    for (const cand of candidates) {
      const h = countHits(cand);
      if (h < bestHits) {
        bestHits = h;
        bestCandidate = cand;
      }
    }
    chosen = bestCandidate;
  }
  chosen = chosen ?? [pStart, pEnd];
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
    polylinePoints: cleanChosen,
  };
}

/**
 * Interpola las coordenadas (x, y) exactas a una fracción `ratio` (0..1) de la longitud total de una polilínea,
 * permitiendo deslizar etiquetas sobre la línea sin alterar su trazado.
 */
export function interpolatePointAlongPolyline(
  pts: Array<{ x: number; y: number }>,
  ratio: number
): { x: number; y: number } {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };

  const clamped = Math.max(0.02, Math.min(0.98, ratio));
  const segLengths: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLengths.push(l);
    totalLen += l;
  }
  if (totalLen < 1e-3) return { x: pts[0].x, y: pts[0].y };

  const targetDist = clamped * totalLen;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i];
    if (acc + segLen >= targetDist || i === segLengths.length - 1) {
      const localT = segLen > 1e-6 ? (targetDist - acc) / segLen : 0;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * localT,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * localT,
      };
    }
    acc += segLen;
  }
  return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
}

/**
 * Proyecta un punto arbitrario `(px, py)` del lienzo sobre el segmento más cercano de la polilínea
 * y devuelve la fracción normalizada `ratio` (0.02..0.98) a lo largo de la línea.
 */
export function projectPointToPolylineRatio(
  pts: Array<{ x: number; y: number }>,
  px: number,
  py: number
): number {
  if (pts.length < 2) return 0.5;

  const segLengths: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    segLengths.push(l);
    totalLen += l;
  }
  if (totalLen < 1e-3) return 0.5;

  let bestDistSq = Infinity;
  let bestArcDist = totalLen * 0.5;
  let acc = 0;

  for (let i = 0; i < pts.length - 1; i += 1) {
    const ax = pts[i].x;
    const ay = pts[i].y;
    const bx = pts[i + 1].x;
    const by = pts[i + 1].y;
    const vx = bx - ax;
    const vy = by - ay;
    const lenSq = vx * vx + vy * vy;

    let t = 0;
    if (lenSq > 1e-6) {
      t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
    }
    const projX = ax + vx * t;
    const projY = ay + vy * t;
    const dSq = (px - projX) * (px - projX) + (py - projY) * (py - projY);

    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestArcDist = acc + segLengths[i] * t;
    }
    acc += segLengths[i];
  }

  return Math.max(0.02, Math.min(0.98, bestArcDist / totalLen));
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
      y: groupLayout.y + 68 + row * 155,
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
