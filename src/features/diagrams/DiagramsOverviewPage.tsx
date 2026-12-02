import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection as FlowConnection,
  type Edge,
  type Node,
  type NodeChange,
  type Viewport,
} from '@xyflow/react';
import {
  Box,
  Cable,
  ClipboardPaste,
  Copy,
  Eraser,
  Eye,
  FileDown,
  FolderTree,
  LayoutGrid,
  MousePointerSquareDashed,
  Network as NetworkIcon,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Table2,
  Undo2,
  Wind,
} from 'lucide-react';
import { isNonNetworkElementRole } from '../../domain/models/catalogs';
import type {
  BusSegmentVisual,
  Connection,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  EdgeLayoutEntry,
  NodeLayoutEntry,
} from '../../domain/models/entities';
import {
  chooseDistributedHandlesForEdges,
  computeFallbackNodePosition,
  createUndoRedoState,
  pushUndoSnapshot,
  resolveRootHostDeviceId,
  stepRedo,
  stepUndo,
  type ObstacleBox,
  type UndoRedoState,
} from '../../domain/topology/topologyEngine';
import { resolveNetworkColor } from '../../domain/ipv4/ipv4Engine';
import { normalizeForSearch } from '../../utils/sanitize';
import { db } from '../../storage/db';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { networkRepository } from '../../storage/repositories/networkRepository';
import { connectionRepository } from '../../storage/repositories/connectionRepository';
import {
  diagramRepository,
  type DiagramClipboardPayload,
} from '../../storage/repositories/diagramRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { DeviceFormModal } from '../inventory/DeviceFormModal';
import { DeviceAddressingModal } from '../inventory/DeviceAddressingModal';
import {
  DeviceTopologyNode,
  GroupContainerNode,
  VlanBusNode,
  type DeviceNodeData,
  type EmbeddedChildDeviceItem,
  type GroupNodeData,
  type PortHandleItem,
  type VlanBusNodeData,
} from './TopologyNodes';
import { PortLabeledEdge, type TopologyEdgeData } from './TopologyEdges';
import { ConnectionFormModal } from './ConnectionFormModal';
import {
  DiagramAuxiliaryTable,
  type AuxTableRowData,
} from './DiagramAuxiliaryTable';
import { exportDiagramSinglePageLandscapePdf } from './diagramPdfExporter';
import { useAppContext } from '../../app/AppContext';

const NODE_TYPES = {
  deviceNode: DeviceTopologyNode,
  groupNode: GroupContainerNode,
  vlanBusNode: VlanBusNode,
};

const EDGE_TYPES = {
  portEdge: PortLabeledEdge,
};

interface DiagramVisualSnapshot {
  nodeLayouts: Record<string, NodeLayoutEntry>;
  nodeLayoutsNoCabinets: Record<string, NodeLayoutEntry>;
  edgeLayouts: Record<string, EdgeLayoutEntry>;
  busSegments: BusSegmentVisual[];
}

function extractChildDeviceIdFromHandle(
  handleId: string | null | undefined
): string | undefined {
  if (!handleId) return undefined;
  const m = /^child-(?:in|out)-(?:left|right)-(.+)$/.exec(handleId);
  return m ? m[1] : undefined;
}

const TopologyCanvasInner: React.FC<{
  installationId: string;
  readOnly: boolean;
  hoverDelayMs: number;
  theme: 'dark' | 'light';
  showTechnicalIds: boolean;
}> = ({ installationId, readOnly, hoverDelayMs, theme, showTechnicalIds }) => {
  const reactFlow = useReactFlow();
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);

  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [boxSelectMode, setBoxSelectMode] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [highlightedDeviceId, setHighlightedDeviceId] = useState<string | null>(
    null
  );
  const [clipboard, setClipboard] = useState<DiagramClipboardPayload | null>(
    null
  );
  const [undoState, setUndoState] =
    useState<UndoRedoState<DiagramVisualSnapshot> | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [autoOrderDialogOpen, setAutoOrderDialogOpen] = useState(false);
  const [confirmClearSuggestedOpen, setConfirmClearSuggestedOpen] =
    useState(false);

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);

  const [connectionModalOpen, setConnectionModalOpen] = useState(false);
  const [editingConnection, setEditingConnection] =
    useState<Connection | null>(null);
  const [draftConnection, setDraftConnection] = useState<{
    sourceDeviceId: string;
    sourceInterfaceId?: string;
    targetDeviceId: string;
    targetInterfaceId?: string;
  } | null>(null);

  const [selectedBusNetId, setSelectedBusNetId] = useState<string>('');
  const [showBusAdder, setShowBusAdder] = useState(false);

  const hoverTimerRef = useRef<number | null>(null);
  const [hoveredDevice, setHoveredDevice] = useState<Device | null>(null);

  const groupDragStartRef = useRef<{
    groupId: string;
    lastX: number;
    lastY: number;
    memberIds: Set<string>;
  } | null>(null);

  const installation = useLiveQuery(
    () => installationRepository.getById(installationId),
    [installationId],
    undefined
  );

  const allInstallations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const liveDiagram = useLiveQuery(
    () =>
      db.diagrams
        .where('installationId')
        .equals(installationId)
        .first(),
    [installationId],
    undefined
  );

  const devices = useLiveQuery(
    () => db.devices.where('installationId').equals(installationId).toArray(),
    [installationId],
    []
  );

  const groups = useLiveQuery(
    () => groupRepository.listByInstallation(installationId),
    [installationId],
    []
  );

  const interfaces = useLiveQuery(
    () => db.interfaces.where('installationId').equals(installationId).toArray(),
    [installationId],
    []
  );

  const ipAddresses = useLiveQuery(
    () => db.ipAddresses.where('installationId').equals(installationId).toArray(),
    [installationId],
    []
  );

  const networks = useLiveQuery(
    () => networkRepository.listByInstallation(installationId),
    [installationId],
    []
  );

  const connections = useLiveQuery(
    () => connectionRepository.listByInstallation(installationId),
    [installationId],
    []
  );

  const appSettings = useLiveQuery(() => db.appSettings.get('global'), [], undefined);

  useEffect(() => {
    let active = true;
    void diagramRepository
      .getOrCreatePrimaryDiagram(installationId)
      .then((d) => {
        if (!active) return;
        setDiagram(d);
        setUndoState(
          createUndoRedoState({
            nodeLayouts: d.nodeLayouts,
            nodeLayoutsNoCabinets: d.nodeLayoutsNoCabinets ?? {},
            edgeLayouts: d.edgeLayouts,
            busSegments: d.busSegments,
          })
        );
        void reactFlow.setViewport(d.viewport, { duration: 0 });
      });
    return () => {
      active = false;
    };
  }, [installationId, reactFlow]);

  useEffect(() => {
    if (liveDiagram) {
      setDiagram({
        ...liveDiagram,
        viewMode: liveDiagram.viewMode ?? 'with_cabinets',
        autoAdjustRouting: liveDiagram.autoAdjustRouting ?? true,
        nodeLayoutsNoCabinets: liveDiagram.nodeLayoutsNoCabinets ?? {},
      });
    }
  }, [liveDiagram]);

  const activeViewMode: DiagramCabinetViewMode =
    diagram?.viewMode ?? 'with_cabinets';
  const autoAdjustEnabled = diagram?.autoAdjustRouting ?? true;

  // Arrastre solidario en tiempo real de todos los dispositivos de un armario
  const handleNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => {
      onNodesChangeBase(changes);

      for (const ch of changes) {
        if (
          ch.type === 'position' &&
          ch.dragging &&
          ch.position &&
          ch.id.startsWith('group::')
        ) {
          const grpId = ch.id.replace('group::', '');
          const tracker = groupDragStartRef.current;
          if (tracker && tracker.groupId === grpId) {
            const dx = ch.position.x - tracker.lastX;
            const dy = ch.position.y - tracker.lastY;
            if (dx !== 0 || dy !== 0) {
              tracker.lastX = ch.position.x;
              tracker.lastY = ch.position.y;
              setNodes((prev) =>
                prev.map((n) =>
                  tracker.memberIds.has(n.id)
                    ? {
                        ...n,
                        position: {
                          x: n.position.x + dx,
                          y: n.position.y + dy,
                        },
                      }
                    : n
                )
              );
            }
          }
        }
      }
    },
    [onNodesChangeBase, setNodes]
  );

  // Guardar redimensionado manual de Armarios, Barra Switch o Barra VLAN
  const handleNodeResizeEnd = useCallback(
    async (
      entityId: string,
      entityKind: 'device' | 'group' | 'bus',
      width: number,
      height: number
    ) => {
      if (readOnly || !diagram) return;
      const updated = await diagramRepository.updateNodePositions(
        diagram.id,
        [{ entityId, entityKind, width, height }],
        activeViewMode
      );
      setUndoState((prev) =>
        prev
          ? pushUndoSnapshot(prev, {
              nodeLayouts: updated.nodeLayouts,
              nodeLayoutsNoCabinets: updated.nodeLayoutsNoCabinets ?? {},
              edgeLayouts: updated.edgeLayouts,
              busSegments: updated.busSegments,
            })
          : null
      );
    },
    [activeViewMode, diagram, readOnly]
  );

  const handleOpenEditDeviceById = useCallback(
    (devId: string) => {
      const found = devices.find((d) => d.id === devId);
      if (found) {
        setEditingDevice(found);
        setDeviceModalOpen(true);
      }
    },
    [devices]
  );

  const handleOpenIpsById = useCallback(
    (devId: string) => {
      const found = devices.find((d) => d.id === devId);
      if (found) {
        setAddressingDevice(found);
      }
    },
    [devices]
  );

  const handleHideDevice = useCallback(
    async (devId: string) => {
      if (readOnly) return;
      await deviceRepository.setHidden(devId, true);
      setFeedback('Dispositivo ocultado (puedes restaurarlo con «Mostrar ocultos»).');
    },
    [readOnly]
  );

  const handleToggleCollapseGroup = useCallback(
    async (grpId: string) => {
      if (readOnly) return;
      const grp = groups.find((g) => g.id === grpId);
      if (!grp) return;
      await groupRepository.update(grpId, { collapsed: !grp.collapsed });
    },
    [groups, readOnly]
  );

  const handleHideGroup = useCallback(
    async (grpId: string) => {
      if (readOnly) return;
      await groupRepository.update(grpId, { hidden: true });
      setFeedback('Armario/grupo ocultado sin eliminar sus dispositivos.');
    },
    [readOnly]
  );

  const handleDeleteBus = useCallback(
    async (busId: string) => {
      if (readOnly || !diagram) return;
      const next = await diagramRepository.removeBusSegment(diagram.id, busId);
      setUndoState((prev) =>
        prev
          ? pushUndoSnapshot(prev, {
              nodeLayouts: next.nodeLayouts,
              nodeLayoutsNoCabinets: next.nodeLayoutsNoCabinets ?? {},
              edgeLayouts: next.edgeLayouts,
              busSegments: next.busSegments,
            })
          : null
      );
    },
    [diagram, readOnly]
  );

  const handleSelectConnection = useCallback(
    (connId: string) => {
      const found = connections.find((c) => c.id === connId);
      if (found) {
        setEditingConnection(found);
        setDraftConnection(null);
        setConnectionModalOpen(true);
      }
    },
    [connections]
  );

  const handleConfirmSuggested = useCallback(
    async (connId: string) => {
      if (readOnly) return;
      await connectionRepository.confirmSuggestedConnection(connId);
      setFeedback('Enlace sugerido confirmado manualmente.');
    },
    [readOnly]
  );

  // Construir nodos y líneas del esquema según la vista activa ("Con armarios" vs "Sin armarios")
  useEffect(() => {
    if (!diagram) return;

    const activeLayoutMap =
      activeViewMode === 'without_cabinets'
        ? diagram.nodeLayoutsNoCabinets ?? {}
        : diagram.nodeLayouts;

    const rules = appSettings?.subnetColorRules ?? [];
    const roleIcons = appSettings?.roleDefaultIcons;
    const netMap = new Map(networks.map((n) => [n.id, n]));
    const ifaceMap = new Map(interfaces.map((i) => [i.id, i]));
    const visibleGroups =
      activeViewMode === 'with_cabinets'
        ? groups.filter((g) => !g.hidden)
        : [];
    const groupMap = new Map(groups.map((g) => [g.id, g]));
    const collapsedGroupIds = new Set(
      visibleGroups.filter((g) => g.collapsed).map((g) => g.id)
    );
    const hiddenGroupIds =
      activeViewMode === 'with_cabinets'
        ? new Set(groups.filter((g) => g.hidden).map((g) => g.id))
        : new Set<string>();

    const visibleDevices = devices.filter((d) => !d.isHidden);
    const visibleDevMap = new Map(visibleDevices.map((d) => [d.id, d]));

    const childrenByRootId = new Map<string, Device[]>();
    for (const dev of visibleDevices) {
      const rootId = resolveRootHostDeviceId(dev.id, visibleDevMap);
      if (rootId !== dev.id) {
        const list = childrenByRootId.get(rootId) ?? [];
        list.push(dev);
        childrenByRootId.set(rootId, list);
      }
    }

    const rootDegreeMap = new Map<string, number>();
    for (const conn of connections) {
      if (
        !diagram.layerFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }
      const sRoot = resolveRootHostDeviceId(conn.sourceDeviceId, visibleDevMap);
      const tRoot = resolveRootHostDeviceId(conn.targetDeviceId, visibleDevMap);
      if (sRoot === tRoot) continue;
      rootDegreeMap.set(sRoot, (rootDegreeMap.get(sRoot) ?? 0) + 1);
      rootDegreeMap.set(tRoot, (rootDegreeMap.get(tRoot) ?? 0) + 1);
    }

    const nameFreq = new Map<string, number>();
    const memberCountByGroup = new Map<string, number>();
    for (const dev of visibleDevices) {
      const k = normalizeForSearch(dev.name);
      nameFreq.set(k, (nameFreq.get(k) ?? 0) + 1);
      const isRoot = resolveRootHostDeviceId(dev.id, visibleDevMap) === dev.id;
      if (dev.groupId && isRoot) {
        memberCountByGroup.set(
          dev.groupId,
          (memberCountByGroup.get(dev.groupId) ?? 0) + 1
        );
      }
    }

    const ifacesByDevice = new Map<string, PortHandleItem[]>();
    for (const iface of interfaces) {
      if (iface.hidden) continue;
      const list = ifacesByDevice.get(iface.deviceId) ?? [];
      list.push({
        interfaceId: iface.id,
        label: iface.portLabel ?? iface.name,
        kind: iface.kind,
        vlanId: iface.nativeVlanId,
        validationState: iface.validationState ?? 'confirmed',
      });
      ifacesByDevice.set(iface.deviceId, list);
    }

    const ipsByDevice = new Map<string, DeviceNodeData['ipLines']>();
    for (const ip of ipAddresses) {
      const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
      const colorHex = assocNet
        ? resolveNetworkColor(assocNet.cidr, rules, assocNet.colorOverride)
        : resolveNetworkColor(ip.address, rules);
      const isNat =
        ip.category === 'nat_corporate' || ip.category === 'tso_telecontrol';

      const list = ipsByDevice.get(ip.deviceId) ?? [];
      list.push({
        id: ip.id,
        display: `${isNat ? `[${ip.vrfScope ?? 'NAT'}] ` : ''}${ip.address}/${ip.prefixLength}`,
        colorHex,
        isNat,
        vlanId: ip.vlanId ?? assocNet?.vlanId,
      });
      ipsByDevice.set(ip.deviceId, list);
    }

    const builtNodes: Node[] = [];
    const rootNodePositions = new Map<
      string,
      { x: number; y: number; width?: number; height?: number; isSwitchBus?: boolean }
    >();
    const allObstacleBoxes: ObstacleBox[] = [];

    // 1. Armarios visibles (solo en modo 'with_cabinets')
    visibleGroups.forEach((grp, gIdx) => {
      const saved = activeLayoutMap[grp.id];
      const x = saved?.x ?? 80 + (gIdx % 3) * 580;
      const y = saved?.y ?? 90 + Math.floor(gIdx / 3) * 380;
      const width = grp.collapsed ? 290 : saved?.width ?? 520;
      const height = grp.collapsed ? 86 : saved?.height ?? 320;

      const groupData: GroupNodeData = {
        groupId: grp.id,
        name: grp.name,
        groupType: grp.type,
        collapsed: grp.collapsed,
        memberCount: memberCountByGroup.get(grp.id) ?? 0,
        onToggleCollapse: handleToggleCollapseGroup,
        onHideGroup: handleHideGroup,
        onResizeEnd: handleNodeResizeEnd,
      };

      builtNodes.push({
        id: `group::${grp.id}`,
        type: 'groupNode',
        position: { x, y },
        style: { width, height },
        zIndex: -1,
        data: groupData,
      });

      allObstacleBoxes.push({
        id: `group::${grp.id}`,
        x,
        y,
        width,
        height,
      });
    });

    // 2. Barras VLAN
    if (diagram.layerFlags.showVlans) {
      for (const bus of diagram.busSegments) {
        const busData: VlanBusNodeData = {
          busId: bus.id,
          label: bus.label,
          color: bus.color,
          width: bus.width,
          onDeleteBus: handleDeleteBus,
          onResizeEnd: handleNodeResizeEnd,
        };
        builtNodes.push({
          id: bus.id,
          type: 'vlanBusNode',
          position: { x: bus.x, y: bus.y },
          style: { width: bus.width, height: 44 },
          zIndex: 0,
          data: busData,
        });
      }
    }

    // 3. Dispositivos raíz (con sus módulos hijos unificados)
    const visibleRootDeviceIds = new Set<string>();
    const groupMemberCounter = new Map<string, number>();
    let ungroupedCounter = 0;

    for (const dev of visibleDevices) {
      const rootHostId = resolveRootHostDeviceId(dev.id, visibleDevMap);
      if (rootHostId !== dev.id) continue;

      if (dev.groupId && hiddenGroupIds.has(dev.groupId)) continue;
      if (dev.groupId && collapsedGroupIds.has(dev.groupId)) continue;
      if (activeLayoutMap[dev.id]?.hidden) continue;

      visibleRootDeviceIds.add(dev.id);

      const saved = activeLayoutMap[dev.id];
      let position: { x: number; y: number };
      if (saved) {
        position = { x: saved.x, y: saved.y };
      } else if (
        activeViewMode === 'with_cabinets' &&
        dev.groupId &&
        activeLayoutMap[dev.groupId]
      ) {
        const idxInGrp = groupMemberCounter.get(dev.groupId) ?? 0;
        groupMemberCounter.set(dev.groupId, idxInGrp + 1);
        position = computeFallbackNodePosition(
          idxInGrp,
          activeLayoutMap[dev.groupId]
        );
      } else {
        position = computeFallbackNodePosition(ungroupedCounter);
        ungroupedCounter += 1;
      }

      const isSwitchBus =
        dev.role === 'switch' && (rootDegreeMap.get(dev.id) ?? 0) >= 2;
      const childrenList = childrenByRootId.get(dev.id) ?? [];

      const estWidth = saved?.width ?? (isSwitchBus ? 460 : 245);
      const estHeight =
        saved?.height ??
        (isSwitchBus ? 88 : 135 + childrenList.length * 56);

      rootNodePositions.set(dev.id, {
        x: position.x,
        y: position.y,
        width: estWidth,
        height: estHeight,
        isSwitchBus,
      });

      allObstacleBoxes.push({
        id: dev.id,
        x: position.x,
        y: position.y,
        width: estWidth,
        height: estHeight,
      });

      const embeddedChildren: EmbeddedChildDeviceItem[] = childrenList.map(
        (ch) => ({
          deviceId: ch.id,
          name: ch.name,
          role: ch.role,
          iconOverride: ch.iconOverride,
          ipLines: (ipsByDevice.get(ch.id) ?? []).map((l) => ({
            id: l.id,
            display: l.display,
            colorHex: l.colorHex,
            isNat: l.isNat,
          })),
        })
      );

      const natFwName = dev.natFirewallDeviceId
        ? visibleDevMap.get(dev.natFirewallDeviceId)?.name
        : undefined;

      const devData: DeviceNodeData = {
        deviceId: dev.id,
        name: dev.name,
        role: dev.role,
        vendor: dev.vendor,
        iconOverride: dev.iconOverride,
        roleDefaultIcons: roleIcons,
        groupName:
          activeViewMode === 'with_cabinets' && dev.groupId
            ? groupMap.get(dev.groupId)?.name
            : undefined,
        natFirewallName: natFwName,
        isVirtual: dev.isVirtual,
        isSwitchBus,
        customWidth: saved?.width,
        showTechnicalIds,
        duplicateNameCount: nameFreq.get(normalizeForSearch(dev.name)) ?? 1,
        ipLines: ipsByDevice.get(dev.id) ?? [],
        portHandles: ifacesByDevice.get(dev.id) ?? [],
        embeddedChildren,
        showInterfaces: diagram.layerFlags.showInterfaces,
        showVlans: diagram.layerFlags.showVlans,
        showNatIps: diagram.layerFlags.showNatIps,
        highlighted: highlightedDeviceId === dev.id,
        onSelectEdit: handleOpenEditDeviceById,
        onSelectIps: handleOpenIpsById,
        onHideFromDiagram: handleHideDevice,
        onResizeEnd: handleNodeResizeEnd,
        hoverDelayMs,
      };

      builtNodes.push({
        id: dev.id,
        type: 'deviceNode',
        position,
        style: isSwitchBus && saved?.width ? { width: saved.width } : undefined,
        zIndex: 2,
        data: devData,
      });
    }

    // 4. Construir aristas soportando cables independientes de iRMC, handles manuales reconectables y evasión de obstáculos
    interface RawEdgeSpec {
      conn: Connection;
      sourceRootId: string;
      targetRootId: string;
      fixedSourceHandle?: string;
      fixedTargetHandle?: string;
    }

    const rawSpecs: RawEdgeSpec[] = [];
    for (const conn of connections) {
      if (
        !diagram.layerFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }

      const sourceRootId = resolveRootHostDeviceId(
        conn.sourceDeviceId,
        visibleDevMap
      );
      const targetRootId = resolveRootHostDeviceId(
        conn.targetDeviceId,
        visibleDevMap
      );

      if (sourceRootId === targetRootId) continue;
      if (
        !visibleRootDeviceIds.has(sourceRootId) ||
        !visibleRootDeviceIds.has(targetRootId)
      ) {
        continue;
      }

      const savedEdgeLayout = diagram.edgeLayouts[conn.id];
      const srcBox = rootNodePositions.get(sourceRootId);
      const tgtBox = rootNodePositions.get(targetRootId);
      const peerIsRight = (tgtBox?.x ?? 0) >= (srcBox?.x ?? 0);

      // Si el extremo pertenece a una tarjeta hija integrada (ej. iRMC dentro de Hyper-V), sale de su propia sub-caja!
      let childSourceHandle: string | undefined;
      if (conn.sourceDeviceId !== sourceRootId) {
        childSourceHandle = `child-out-${peerIsRight ? 'right' : 'left'}-${conn.sourceDeviceId}`;
      }

      let childTargetHandle: string | undefined;
      if (conn.targetDeviceId !== targetRootId) {
        childTargetHandle = `child-in-${peerIsRight ? 'left' : 'right'}-${conn.targetDeviceId}`;
      }

      rawSpecs.push({
        conn,
        sourceRootId,
        targetRootId,
        fixedSourceHandle:
          savedEdgeLayout?.manualSourceHandle ?? childSourceHandle,
        fixedTargetHandle:
          savedEdgeLayout?.manualTargetHandle ?? childTargetHandle,
      });
    }

    const distributedMap = chooseDistributedHandlesForEdges({
      edges: rawSpecs.map((s) => ({
        id: s.conn.id,
        sourceId: s.sourceRootId,
        targetId: s.targetRootId,
        fixedSourceHandle: s.fixedSourceHandle,
        fixedTargetHandle: s.fixedTargetHandle,
      })),
      nodePositions: rootNodePositions,
    });

    const builtEdges: Edge[] = rawSpecs.map((spec) => {
      const { conn } = spec;
      const routing = distributedMap.get(conn.id);

      const srcDev = visibleDevMap.get(conn.sourceDeviceId);
      const tgtDev = visibleDevMap.get(conn.targetDeviceId);
      const srcRootDev = visibleDevMap.get(spec.sourceRootId);
      const tgtRootDev = visibleDevMap.get(spec.targetRootId);

      // Obstáculos que NO son ni los dos equipos extremos ni los propios armarios donde residen esos dos extremos
      const ownAllowedIds = new Set<string>([
        spec.sourceRootId,
        spec.targetRootId,
      ]);
      if (srcRootDev?.groupId) ownAllowedIds.add(`group::${srcRootDev.groupId}`);
      if (tgtRootDev?.groupId) ownAllowedIds.add(`group::${tgtRootDev.groupId}`);

      const obstaclesForEdge = autoAdjustEnabled
        ? allObstacleBoxes.filter((ob) => !ownAllowedIds.has(ob.id))
        : [];

      const isNonNetworkElementLink =
        conn.mediumType === 'serial' ||
        (srcDev ? isNonNetworkElementRole(srcDev.role) : false) ||
        (tgtDev ? isNonNetworkElementRole(tgtDev.role) : false);

      const srcIface = conn.sourceInterfaceId
        ? ifaceMap.get(conn.sourceInterfaceId)
        : undefined;
      const tgtIface = conn.targetInterfaceId
        ? ifaceMap.get(conn.targetInterfaceId)
        : undefined;

      const edgeData: TopologyEdgeData = {
        connectionId: conn.id,
        sourcePortLabel: conn.sourcePortLabel,
        targetPortLabel: conn.targetPortLabel,
        sourcePortState: srcIface?.validationState,
        targetPortState: tgtIface?.validationState,
        protocolLabel: conn.protocolLabel,
        label: conn.label,
        isNatLink: conn.isNatLink,
        isNonNetworkElementLink,
        routeLaneOffset: routing?.routeLaneOffset ?? 0,
        obstacles: obstaclesForEdge,
        mediumType: conn.mediumType,
        validationState: conn.validationState,
        showInterfaces: diagram.layerFlags.showInterfaces,
        onSelectConnection: handleSelectConnection,
        onConfirmSuggested: handleConfirmSuggested,
      };

      return {
        id: conn.id,
        source: spec.sourceRootId,
        target: spec.targetRootId,
        sourceHandle: routing?.sourceHandle ?? 'default-out',
        targetHandle: routing?.targetHandle ?? 'default-in',
        type: 'portEdge',
        reconnectable: !readOnly,
        data: edgeData,
      };
    });

    setNodes((prevNodes) => {
      const selectedIds = new Set(
        prevNodes.filter((n) => n.selected).map((n) => n.id)
      );
      return builtNodes.map((n) =>
        selectedIds.has(n.id) ? { ...n, selected: true } : n
      );
    });
    setEdges(builtEdges);
  }, [
    diagram,
    activeViewMode,
    autoAdjustEnabled,
    devices,
    groups,
    interfaces,
    ipAddresses,
    networks,
    connections,
    appSettings,
    readOnly,
    highlightedDeviceId,
    hoverDelayMs,
    showTechnicalIds,
    handleOpenEditDeviceById,
    handleOpenIpsById,
    handleHideDevice,
    handleToggleCollapseGroup,
    handleHideGroup,
    handleDeleteBus,
    handleNodeResizeEnd,
    handleSelectConnection,
    handleConfirmSuggested,
    setNodes,
    setEdges,
  ]);

  const persistDraggedNodes = useCallback(
    async (movedNodes: Node[]) => {
      if (readOnly || !diagram || movedNodes.length === 0) return;

      const updates = movedNodes.map((n) => {
        if (n.id.startsWith('group::')) {
          return {
            entityId: n.id.replace('group::', ''),
            entityKind: 'group' as const,
            x: n.position.x,
            y: n.position.y,
          };
        }
        if (n.id.startsWith('bus-')) {
          return {
            entityId: n.id,
            entityKind: 'bus' as const,
            x: n.position.x,
            y: n.position.y,
          };
        }
        return {
          entityId: n.id,
          entityKind: 'device' as const,
          x: n.position.x,
          y: n.position.y,
        };
      });

      const updatedDiagram = await diagramRepository.updateNodePositions(
        diagram.id,
        updates,
        activeViewMode
      );

      setUndoState((prev) =>
        prev
          ? pushUndoSnapshot(prev, {
              nodeLayouts: updatedDiagram.nodeLayouts,
              nodeLayoutsNoCabinets: updatedDiagram.nodeLayoutsNoCabinets ?? {},
              edgeLayouts: updatedDiagram.edgeLayouts,
              busSegments: updatedDiagram.busSegments,
            })
          : null
      );
    },
    [activeViewMode, diagram, readOnly]
  );

  const handleConnect = useCallback(
    (params: FlowConnection) => {
      if (readOnly || !params.source || !params.target) return;
      if (
        params.source.startsWith('group::') ||
        params.target.startsWith('group::') ||
        params.source.startsWith('bus-') ||
        params.target.startsWith('bus-')
      ) {
        return;
      }

      const actualSourceDevId =
        extractChildDeviceIdFromHandle(params.sourceHandle) ?? params.source;
      const actualTargetDevId =
        extractChildDeviceIdFromHandle(params.targetHandle) ?? params.target;

      setEditingConnection(null);
      setDraftConnection({
        sourceDeviceId: actualSourceDevId,
        targetDeviceId: actualTargetDevId,
      });
      setConnectionModalOpen(true);
    },
    [readOnly]
  );

  // Pinchar y arrastrar el pequeño círculo extremo de una línea hacia otro punto de conexión o equipo
  const handleReconnectEdge = useCallback(
    async (oldEdge: Edge, newConnection: FlowConnection) => {
      if (readOnly || !diagram || !newConnection.source || !newConnection.target) {
        return;
      }
      if (
        newConnection.source.startsWith('group::') ||
        newConnection.target.startsWith('group::')
      ) {
        return;
      }

      const existingConn = connections.find((c) => c.id === oldEdge.id);
      if (!existingConn) return;

      const nextSrcDev =
        extractChildDeviceIdFromHandle(newConnection.sourceHandle) ??
        (newConnection.source === oldEdge.source
          ? existingConn.sourceDeviceId
          : newConnection.source);

      const nextTgtDev =
        extractChildDeviceIdFromHandle(newConnection.targetHandle) ??
        (newConnection.target === oldEdge.target
          ? existingConn.targetDeviceId
          : newConnection.target);

      await connectionRepository.reconnectEndpoints(oldEdge.id, {
        sourceDeviceId: nextSrcDev,
        sourceInterfaceId:
          nextSrcDev === existingConn.sourceDeviceId
            ? existingConn.sourceInterfaceId
            : undefined,
        targetDeviceId: nextTgtDev,
        targetInterfaceId:
          nextTgtDev === existingConn.targetDeviceId
            ? existingConn.targetInterfaceId
            : undefined,
      });

      const updatedDiagram = await diagramRepository.saveEdgeManualHandles(
        diagram.id,
        oldEdge.id,
        {
          manualSourceHandle: newConnection.sourceHandle ?? undefined,
          manualTargetHandle: newConnection.targetHandle ?? undefined,
        }
      );

      setUndoState((prev) =>
        prev
          ? pushUndoSnapshot(prev, {
              nodeLayouts: updatedDiagram.nodeLayouts,
              nodeLayoutsNoCabinets: updatedDiagram.nodeLayoutsNoCabinets ?? {},
              edgeLayouts: updatedDiagram.edgeLayouts,
              busSegments: updatedDiagram.busSegments,
            })
          : null
      );
      setFeedback('Punto de unión actualizado manualmente.');
    },
    [connections, diagram, readOnly]
  );

  const handleGenerateAutoConnections = async () => {
    if (readOnly || !diagram) return;
    const { createdCount } =
      await connectionRepository.generateSuggestedTopologyConnections(
        installationId
      );
    const updated = await diagramRepository.runAutoLayout(diagram.id, {
      viewMode: activeViewMode,
      preserveManualHandles: false,
    });
    setUndoState((prev) =>
      prev
        ? pushUndoSnapshot(prev, {
            nodeLayouts: updated.nodeLayouts,
            nodeLayoutsNoCabinets: updated.nodeLayoutsNoCabinets ?? {},
            edgeLayouts: updated.edgeLayouts,
            busSegments: updated.busSegments,
          })
        : null
    );
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.14, duration: 350 });
    }, 80);

    setFeedback(
      createdCount > 0
        ? `Generadas ${createdCount} sugerencias (incluyendo iRMC, Switch y NAT) y ordenado el esquema.`
        : 'Esquema reordenado centrando el elemento predominante.'
    );
  };

  const handleRunAutoOrderChoice = async (preserveManualHandles: boolean) => {
    setAutoOrderDialogOpen(false);
    if (!diagram) return;
    const updated = await diagramRepository.runAutoLayout(diagram.id, {
      viewMode: activeViewMode,
      preserveManualHandles,
    });
    setUndoState((prev) =>
      prev
        ? pushUndoSnapshot(prev, {
            nodeLayouts: updated.nodeLayouts,
            nodeLayoutsNoCabinets: updated.nodeLayoutsNoCabinets ?? {},
            edgeLayouts: updated.edgeLayouts,
            busSegments: updated.busSegments,
          })
        : null
    );
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.14, duration: 350 });
    }, 70);
    setFeedback(
      preserveManualHandles
        ? 'Esquema centrado y ordenado respetando tus puntos de conexión manuales.'
        : 'Esquema centrado y ordenado recalculando óptimamente todos los puntos de conexión.'
    );
  };

  const handleClearAllSuggested = async () => {
    setConfirmClearSuggestedOpen(false);
    const removed = await connectionRepository.deleteSuggestedConnections(
      installationId
    );
    setFeedback(
      removed > 0
        ? `Eliminadas ${removed} sugerencia(s) de conexión (puedes deshacer abajo a la derecha).`
        : 'No había conexiones en estado Sugerido.'
    );
  };

  const handleExportSinglePagePdf = async () => {
    if (!canvasWrapperRef.current || !installation) return;
    setExportingPdf(true);
    try {
      await reactFlow.fitView({ padding: 0.12, duration: 0 });
      await new Promise((r) => setTimeout(r, 120));
      await exportDiagramSinglePageLandscapePdf({
        canvasContainerEl: canvasWrapperRef.current,
        installation,
        viewModeLabel:
          activeViewMode === 'with_cabinets' ? 'Con Armarios' : 'Sin Armarios',
        visibleDevicesCount: devices.filter((d) => !d.isHidden).length,
        visibleLinksCount: edges.length,
        theme,
      });
      setFeedback(
        'PDF descargado correctamente en una única página horizontal A4.'
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo generar el PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSwitchViewMode = async (nextMode: DiagramCabinetViewMode) => {
    if (!diagram || nextMode === activeViewMode) return;
    await diagramRepository.setViewMode(diagram.id, nextMode);
    // Si la vista destino aún no tenía posiciones guardadas, calcularle una ordenación limpia inicial
    const mapForTarget =
      nextMode === 'without_cabinets'
        ? diagram.nodeLayoutsNoCabinets ?? {}
        : diagram.nodeLayouts;
    if (Object.keys(mapForTarget).length === 0 && devices.length > 0 && !readOnly) {
      await diagramRepository.runAutoLayout(diagram.id, {
        viewMode: nextMode,
        preserveManualHandles: true,
      });
    }
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.14, duration: 300 });
    }, 80);
  };

  const handleUndo = useCallback(async () => {
    if (readOnly || !diagram || !undoState || undoState.past.length === 0) {
      return;
    }
    const nextUndo = stepUndo(undoState);
    setUndoState(nextUndo);
    await diagramRepository.applyLayoutStateSnapshot(
      diagram.id,
      nextUndo.present
    );
  }, [diagram, readOnly, undoState]);

  const handleRedo = useCallback(async () => {
    if (readOnly || !diagram || !undoState || undoState.future.length === 0) {
      return;
    }
    const nextRedo = stepRedo(undoState);
    setUndoState(nextRedo);
    await diagramRepository.applyLayoutStateSnapshot(
      diagram.id,
      nextRedo.present
    );
  }, [diagram, readOnly, undoState]);

  const handleCopySelection = useCallback(() => {
    const selectedDeviceNodes = nodes.filter(
      (n) => n.selected && n.type === 'deviceNode'
    );
    if (selectedDeviceNodes.length === 0) {
      setFeedback('Selecciona uno o varios dispositivos en el esquema para copiar.');
      return;
    }

    const minX = Math.min(...selectedDeviceNodes.map((n) => n.position.x));
    const minY = Math.min(...selectedDeviceNodes.map((n) => n.position.y));

    setClipboard({
      copiedAt: new Date().toISOString(),
      items: selectedDeviceNodes.map((n) => ({
        sourceDeviceId: n.id,
        offsetX: n.position.x - minX,
        offsetY: n.position.y - minY,
      })),
    });
    setFeedback(
      `${selectedDeviceNodes.length} dispositivo(s) copiado(s) al portapapeles.`
    );
  }, [nodes]);

  const handlePasteSelection = useCallback(async () => {
    if (readOnly || !diagram || !clipboard || clipboard.items.length === 0) {
      return;
    }
    const pasted = await diagramRepository.pasteDevicesToDiagram(
      diagram.id,
      clipboard
    );
    const refreshed = await diagramRepository.getOrCreatePrimaryDiagram(
      installationId
    );
    setUndoState((prev) =>
      prev
        ? pushUndoSnapshot(prev, {
            nodeLayouts: refreshed.nodeLayouts,
            nodeLayoutsNoCabinets: refreshed.nodeLayoutsNoCabinets ?? {},
            edgeLayouts: refreshed.edgeLayouts,
            busSegments: refreshed.busSegments,
          })
        : null
    );
    setFeedback(`Pegados ${pasted.length} dispositivo(s) en esquema e inventario.`);
  }, [clipboard, diagram, installationId, readOnly]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        void handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' ||
          (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        void handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        handleCopySelection();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (clipboard) {
          e.preventDefault();
          void handlePasteSelection();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clipboard, handleCopySelection, handlePasteSelection, handleRedo, handleUndo]);

  const matchingDevices = useMemo(() => {
    const q = normalizeForSearch(searchTerm);
    if (!q) return [];
    const ipMap = new Map<string, string[]>();
    for (const ip of ipAddresses) {
      const list = ipMap.get(ip.deviceId) ?? [];
      list.push(ip.address);
      ipMap.set(ip.deviceId, list);
    }

    return devices
      .filter((d) => !d.isHidden)
      .filter((d) => {
        const ips = (ipMap.get(d.id) ?? []).join(' ');
        return normalizeForSearch(
          `${d.name} ${d.vendor} ${d.serialNumber ?? ''} ${ips}`
        ).includes(q);
      })
      .slice(0, 8);
  }, [devices, ipAddresses, searchTerm]);

  const handleLocateAndCenter = (devId: string) => {
    const visMap = new Map(
      devices.filter((d) => !d.isHidden).map((d) => [d.id, d])
    );
    const rootId = resolveRootHostDeviceId(devId, visMap);
    const targetNode = nodes.find((n) => n.id === rootId);
    setHighlightedDeviceId(rootId);
    setSearchTerm('');
    if (targetNode) {
      void reactFlow.setCenter(
        targetNode.position.x + 130,
        targetNode.position.y + 70,
        { zoom: 1.12, duration: 400 }
      );
    }
  };

  const suggestedLinksCount = connections.filter(
    (c) => c.validationState === 'suggested'
  ).length;

  const hiddenCount =
    devices.filter((d) => d.isHidden).length +
    groups.filter((g) => g.hidden).length;

  const handleRestoreAllHidden = async () => {
    if (readOnly) return;
    for (const dev of devices.filter((d) => d.isHidden)) {
      await deviceRepository.setHidden(dev.id, false);
    }
    for (const grp of groups.filter((g) => g.hidden)) {
      await groupRepository.update(grp.id, { hidden: false });
    }
    setFeedback('Todos los elementos ocultos vuelven a mostrarse.');
  };

  const auxTableRows: AuxTableRowData[] = useMemo(() => {
    const grpMap = new Map(groups.map((g) => [g.id, g.name]));
    return devices
      .filter((d) => !d.isHidden)
      .map((dev) => {
        const devIps = ipAddresses.filter((i) => i.deviceId === dev.id);
        const locals = devIps
          .filter(
            (i) =>
              i.category === 'local' ||
              i.category === 'additional' ||
              i.category === 'management'
          )
          .map((i) => `${i.address}/${i.prefixLength}`)
          .join(', ');
        const nats = devIps
          .filter(
            (i) =>
              i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
          )
          .map((i) => `${i.address}/${i.prefixLength}`)
          .join(', ');
        const gateways = Array.from(
          new Set(
            devIps
              .map((i) => i.gateway)
              .filter((gw): gw is string => Boolean(gw))
          )
        ).join(', ');
        const vlans = Array.from(
          new Set(
            devIps
              .map((i) => i.vlanId)
              .filter((v): v is number => v !== undefined)
          )
        )
          .map((v) => `V${v}`)
          .join(', ');

        return {
          device: dev,
          groupName: dev.groupId ? grpMap.get(dev.groupId) : undefined,
          natIp: nats,
          gateway: gateways,
          localIp: locals,
          vlanLabel: vlans,
        };
      });
  }, [devices, groups, ipAddresses]);

  return (
    <div className="space-y-3">
      {/* Barra superior del editor de esquemas */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-[#111921]">
        {/* Conmutador de esquemas independientes: CON ARMARIOS vs SIN ARMARIOS */}
        <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => void handleSwitchViewMode('with_cabinets')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              activeViewMode === 'with_cabinets'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Con armarios</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSwitchViewMode('without_cabinets')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              activeViewMode === 'without_cabinets'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <NetworkIcon className="h-3.5 w-3.5" />
            <span>Sin armarios</span>
          </button>
        </div>

        {/* Buscador */}
        <div className="relative min-w-[195px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Localizar equipo o IP…"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          {matchingDevices.length > 0 && (
            <div className="absolute top-10 left-0 z-30 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-[#111921]">
              {matchingDevices.map((dev) => (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => handleLocateAndCenter(dev.id)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-emerald-500/15"
                >
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {dev.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Herramientas principales */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              setEditingDevice(null);
              setDeviceModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Equipo</span>
          </button>

          <button
            type="button"
            disabled={readOnly || devices.length < 1}
            onClick={() => {
              setEditingConnection(null);
              setDraftConnection(null);
              setConnectionModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
          >
            <Cable className="h-3.5 w-3.5" />
            <span>Enlace</span>
          </button>

          <button
            type="button"
            disabled={readOnly || devices.length < 2}
            onClick={() => void handleGenerateAutoConnections()}
            title="Genera enlaces sugeridos automáticos (incluyendo iRMC, Switch y NAT) y centra el esquema"
            className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Unir red auto</span>
          </button>

          {suggestedLinksCount > 0 && (
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setConfirmClearSuggestedOpen(true)}
              title="Eliminar todas las sugerencias de conexiones sin tocar las confirmadas"
              className="inline-flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-500/20 dark:text-red-300"
            >
              <Eraser className="h-3.5 w-3.5" />
              <span>Quitar sugerencias ({suggestedLinksCount})</span>
            </button>
          )}

          <button
            type="button"
            disabled={readOnly}
            onClick={() => setShowBusAdder((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
          >
            <Box className="h-3.5 w-3.5" />
            <span>Barra LAN</span>
          </button>

          <button
            type="button"
            disabled={readOnly || devices.length === 0}
            onClick={() => setAutoOrderDialogOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Auto-ordenar</span>
          </button>

          <button
            type="button"
            disabled={exportingPdf || devices.length === 0}
            onClick={() => void handleExportSinglePagePdf()}
            title="Descargar esquema ajustado a una única página PDF en horizontal (A4)"
            className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>{exportingPdf ? 'Generando…' : 'PDF 1 pág.'}</span>
          </button>

          <button
            type="button"
            onClick={() => setBoxSelectMode((v) => !v)}
            title="Selección múltiple por recuadro"
            className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs font-medium transition ${
              boxSelectMode
                ? 'border-purple-500 bg-purple-500/15 text-purple-800 dark:text-purple-300'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <MousePointerSquareDashed className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={readOnly || !undoState || undoState.past.length === 0}
            onClick={() => void handleUndo()}
            title="Deshacer (Ctrl+Z)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={readOnly || !undoState || undoState.future.length === 0}
            onClick={() => void handleRedo()}
            title="Rehacer (Ctrl+Y)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCopySelection}
            title="Copiar (Ctrl+C)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={readOnly || !clipboard}
            onClick={() => void handlePasteSelection()}
            title="Pegar (Ctrl+V)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
          </button>

          {diagram && (
            <button
              type="button"
              disabled={readOnly}
              onClick={() =>
                void diagramRepository.updateAuxTableConfig(diagram.id, {
                  visible: !diagram.auxTableConfig.visible,
                })
              }
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                diagram.auxTableConfig.visible
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>Tabla</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-barra de capas + interruptor de Autoajuste en vivo al mover elementos */}
      {diagram && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-[#111921]/80">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-0.5 font-semibold text-emerald-800 dark:text-emerald-300">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={autoAdjustEnabled}
                onChange={(e) =>
                  void diagramRepository.setAutoAdjustRouting(
                    diagram.id,
                    e.target.checked
                  )
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Autoajustar líneas al mover elementos</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={diagram.layerFlags.showVlans}
                onChange={(e) =>
                  void diagramRepository.updateLayerFlags(diagram.id, {
                    showVlans: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>VLANs</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={diagram.layerFlags.showInterfaces}
                onChange={(e) =>
                  void diagramRepository.updateLayerFlags(diagram.id, {
                    showInterfaces: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Bocas en línea (eth/com/fo)</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={diagram.layerFlags.showNatIps}
                onChange={(e) =>
                  void diagramRepository.updateLayerFlags(diagram.id, {
                    showNatIps: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>IPs NAT</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={diagram.layerFlags.showSuggestedLinks}
                onChange={(e) =>
                  void diagramRepository.updateLayerFlags(diagram.id, {
                    showSuggestedLinks: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Sugeridos</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1 text-slate-500">
              <span className="h-2 w-4 rounded bg-emerald-500" /> Red ETH
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500">
              <span className="h-2 w-4 rounded bg-pink-500" /> Fibra
            </span>
            <span className="inline-flex items-center gap-1 text-slate-500">
              <span className="h-2 w-4 rounded bg-slate-400" /> Serie / No-red
            </span>

            {hiddenCount > 0 && (
              <button
                type="button"
                disabled={readOnly}
                onClick={() => void handleRestoreAllHidden()}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
              >
                <Eye className="h-3 w-3" />
                <span>Mostrar {hiddenCount} oculto(s)</span>
              </button>
            )}
          </div>
        </div>
      )}

      {showBusAdder && diagram && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Insertar barra horizontal de segmento VLAN:
          </span>
          <select
            value={selectedBusNetId}
            onChange={(e) => setSelectedBusNetId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            <option value="">Segmento genérico</option>
            {networks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name} ({n.cidr}{n.vlanId ? ` · VLAN ${n.vlanId}` : ''})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={async () => {
              const updated = await diagramRepository.addBusSegment(diagram.id, {
                networkId: selectedBusNetId || undefined,
              });
              setUndoState((prev) =>
                prev
                  ? pushUndoSnapshot(prev, {
                      nodeLayouts: updated.nodeLayouts,
                      nodeLayoutsNoCabinets: updated.nodeLayoutsNoCabinets ?? {},
                      edgeLayouts: updated.edgeLayouts,
                      busSegments: updated.busSegments,
                    })
                  : null
              );
              setShowBusAdder(false);
            }}
            className="rounded-lg bg-emerald-500 px-3 py-1 font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Añadir al plano
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="ml-3 underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Lienzo principal React Flow */}
      <div
        ref={canvasWrapperRef}
        className="relative h-[68vh] min-h-[530px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100/70 shadow-inner dark:border-slate-800 dark:bg-[#090e13]"
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          edgesReconnectable={!readOnly}
          onReconnect={(oldEdge, newConn) => {
            void handleReconnectEdge(oldEdge, newConn);
          }}
          reconnectRadius={24}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          colorMode={theme}
          selectionOnDrag={boxSelectMode}
          panOnDrag={!boxSelectMode}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode="Shift"
          onlyRenderVisibleElements={devices.length > 140}
          minZoom={0.15}
          maxZoom={2.2}
          onMoveEnd={(_evt, viewport: Viewport) => {
            if (diagram) {
              void diagramRepository.saveViewport(diagram.id, viewport);
            }
          }}
          onNodeDragStart={(_evt, draggedNode) => {
            if (draggedNode.id.startsWith('group::')) {
              const grpId = draggedNode.id.replace('group::', '');
              const memberIds = new Set(
                devices
                  .filter((d) => d.groupId === grpId && !d.isHidden)
                  .map((d) => d.id)
              );
              groupDragStartRef.current = {
                groupId: grpId,
                lastX: draggedNode.position.x,
                lastY: draggedNode.position.y,
                memberIds,
              };
            } else {
              groupDragStartRef.current = null;
            }
          }}
          onNodeDragStop={(_evt, draggedNode, allDraggedNodes) => {
            const tracker = groupDragStartRef.current;
            groupDragStartRef.current = null;

            if (tracker && draggedNode.id.startsWith('group::')) {
              const memberNodes = nodes.filter((n) => tracker.memberIds.has(n.id));
              void persistDraggedNodes([draggedNode, ...memberNodes]);
              return;
            }

            const list =
              allDraggedNodes && allDraggedNodes.length > 0
                ? allDraggedNodes
                : [draggedNode];
            void persistDraggedNodes(list);
          }}
          onEdgeClick={(_evt, edge) => {
            handleSelectConnection(edge.id);
          }}
          onNodeMouseEnter={(_evt, node) => {
            if (node.type !== 'deviceNode') return;
            if (hoverTimerRef.current) {
              window.clearTimeout(hoverTimerRef.current);
            }
            hoverTimerRef.current = window.setTimeout(() => {
              const dev = devices.find((d) => d.id === node.id) ?? null;
              setHoveredDevice(dev);
            }, hoverDelayMs);
          }}
          onNodeMouseLeave={() => {
            if (hoverTimerRef.current) {
              window.clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = null;
            }
            setHoveredDevice(null);
          }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={22} size={1} />
          <Controls showInteractive={false} />
          <MiniMap
            zoomable
            pannable
            className="!rounded-xl !border !border-slate-300 dark:!border-slate-700 dark:!bg-[#111921]"
          />
        </ReactFlow>

        {hoveredDevice && (
          <div className="pointer-events-none absolute top-3 right-3 z-20 max-w-xs rounded-xl border border-slate-300 bg-white/95 p-3 text-xs shadow-lg backdrop-blur-sm dark:border-slate-700 dark:bg-[#111921]/95">
            <span className="block font-bold text-slate-900 dark:text-white">
              {hoveredDevice.name}
            </span>
            {hoveredDevice.serialNumber && (
              <span className="block font-mono text-[10px] text-slate-500">
                S/N: {hoveredDevice.serialNumber}
              </span>
            )}
            {hoveredDevice.notes && (
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {hoveredDevice.notes}
              </p>
            )}
          </div>
        )}

        {diagram && installation && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-20">
            <DiagramAuxiliaryTable
              installationName={installation.name}
              config={diagram.auxTableConfig}
              rows={auxTableRows}
              readOnly={readOnly}
              onUpdateConfig={(patch) => {
                void diagramRepository.updateAuxTableConfig(diagram.id, patch);
              }}
              onEditDevice={(dev) => {
                setEditingDevice(dev);
                setDeviceModalOpen(true);
              }}
              onEditIps={(dev) => setAddressingDevice(dev)}
              onClose={() =>
                void diagramRepository.updateAuxTableConfig(diagram.id, {
                  visible: false,
                })
              }
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          Selecciona un <strong>Armario</strong> o la <strong>Barra Switch</strong> para redimensionarlos. Pincha el extremo de cualquier línea y arrástralo para mover su punto de unión.
        </span>
        <span>
          Vista: <strong>{activeViewMode === 'with_cabinets' ? 'Con armarios' : 'Sin armarios'}</strong> · Nodos: {nodes.length} · Enlaces: {edges.length}
        </span>
      </div>

      <DeviceFormModal
        open={deviceModalOpen}
        installations={allInstallations}
        defaultInstallationId={installationId}
        editingDevice={editingDevice}
        readOnly={readOnly}
        onClose={() => {
          setDeviceModalOpen(false);
          setEditingDevice(null);
        }}
        onSaved={(summary) => {
          setFeedback(
            summary ??
              (editingDevice
                ? 'Dispositivo actualizado simultáneamente en esquema e inventario.'
                : 'Nuevo dispositivo creado en inventario e incorporado al esquema.')
          );
        }}
      />

      <DeviceAddressingModal
        open={addressingDevice !== null}
        device={addressingDevice}
        readOnly={readOnly}
        onClose={() => setAddressingDevice(null)}
        onSwitchDevice={(peerDev) => setAddressingDevice(peerDev)}
      />

      <ConnectionFormModal
        open={connectionModalOpen}
        installationId={installationId}
        devices={devices}
        editingConnection={editingConnection}
        initialDraft={draftConnection}
        readOnly={readOnly}
        onClose={() => {
          setConnectionModalOpen(false);
          setEditingConnection(null);
          setDraftConnection(null);
        }}
        onSaved={(msg) => setFeedback(msg)}
      />

      {/* Diálogo al pulsar Auto-ordenar preguntando si respetar puntos de conexión manuales o recalcular auto */}
      {autoOrderDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Auto-ordenar esquema ({activeViewMode === 'with_cabinets' ? 'Vista Con Armarios' : 'Vista Sin Armarios'})
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Se centrará el armario y el dispositivo con mayor número de conexiones evitando solapamientos. ¿Cómo deseas tratar los puntos de unión de las líneas que hayas movido manualmente?
            </p>

            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setAutoOrderDialogOpen(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => void handleRunAutoOrderChoice(true)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                Respetar puntos existentes
              </button>

              <button
                type="button"
                onClick={() => void handleRunAutoOrderChoice(false)}
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Recalcular puntos auto
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearSuggestedOpen}
        title="Quitar todas las sugerencias de conexión"
        description={`Se eliminarán las ${suggestedLinksCount} conexiones en estado «Sugerido» de esta instalación. Tus enlaces confirmados se mantendrán intactos y podrás deshacer el cambio.`}
        confirmLabel="Sí, quitar sugerencias"
        danger={false}
        onConfirm={() => void handleClearAllSuggested()}
        onCancel={() => setConfirmClearSuggestedOpen(false)}
      />
    </div>
  );
};

export const DiagramsOverviewPage: React.FC = () => {
  const { readOnly, settings } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const installations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const paramId = searchParams.get('installationId');
  const activeInstallation =
    installations.find((i) => i.id === paramId) ?? installations[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Editor de Esquemas de Red
            </h1>
            {activeInstallation && (
              <StatusBadge status={activeInstallation.status} />
            )}
          </div>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Doble vista independiente (Con / Sin armarios), trazado limpio sin pisarse, bocas integradas en línea y exportación PDF horizontal en 1 página.
          </p>
        </div>

        {installations.length > 0 && activeInstallation && (
          <div className="flex items-center gap-2">
            <NetworkIcon className="h-4 w-4 text-emerald-500" />
            <select
              aria-label="Seleccionar instalación del esquema"
              value={activeInstallation.id}
              onChange={(e) =>
                setSearchParams({ installationId: e.target.value })
              }
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#111921] dark:text-white"
            >
              {installations.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!activeInstallation ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#111921]">
          <Wind className="mx-auto h-9 w-9 text-emerald-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            No hay instalaciones disponibles para abrir un esquema
          </h2>
          <Link
            to="/instalaciones"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            <span>Ir a Instalaciones</span>
          </Link>
        </section>
      ) : (
        <ReactFlowProvider key={activeInstallation.id}>
          <TopologyCanvasInner
            installationId={activeInstallation.id}
            readOnly={readOnly}
            hoverDelayMs={settings?.hoverDelayMs ?? 350}
            theme={settings?.theme ?? 'dark'}
            showTechnicalIds={Boolean(settings?.showTechnicalIds)}
          />
        </ReactFlowProvider>
      )}
    </div>
  );
};
