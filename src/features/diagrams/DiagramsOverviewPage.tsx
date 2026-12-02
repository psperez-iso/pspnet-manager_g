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
  Eye,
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
import type {
  BusSegmentVisual,
  Connection,
  Device,
  Diagram,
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
  busSegments: BusSegmentVisual[];
}

function extractInterfaceIdFromHandle(
  handleId: string | null | undefined
): string | undefined {
  if (!handleId) return undefined;
  if (handleId.startsWith('in-')) return handleId.slice(3);
  if (handleId.startsWith('out-')) return handleId.slice(4);
  return undefined;
}

const TopologyCanvasInner: React.FC<{
  installationId: string;
  readOnly: boolean;
  hoverDelayMs: number;
  theme: 'dark' | 'light';
  showTechnicalIds: boolean;
}> = ({ installationId, readOnly, hoverDelayMs, theme, showTechnicalIds }) => {
  const reactFlow = useReactFlow();

  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [boxSelectMode, setBoxSelectMode] = useState(false);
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
  const [confirmAutoLayout, setConfirmAutoLayout] = useState(false);

  // Modales contextuales sincronizados con inventario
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

  // Referencia para arrastrar solidariamente los equipos de un armario al mover el armario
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
      setDiagram(liveDiagram);
    }
  }, [liveDiagram]);

  // Movimiento solidario en vivo cuando el usuario arrastra un armario/grupo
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

  // Construcción completa del grafo sincronizado (unificación de hijos, Switch Barra y anclajes distribuidos en 4 lados)
  useEffect(() => {
    if (!diagram) return;

    const rules = appSettings?.subnetColorRules ?? [];
    const roleIcons = appSettings?.roleDefaultIcons;
    const netMap = new Map(networks.map((n) => [n.id, n]));
    const visibleGroups = groups.filter((g) => !g.hidden);
    const groupMap = new Map(groups.map((g) => [g.id, g]));
    const collapsedGroupIds = new Set(
      visibleGroups.filter((g) => g.collapsed).map((g) => g.id)
    );
    const hiddenGroupIds = new Set(
      groups.filter((g) => g.hidden).map((g) => g.id)
    );

    const visibleDevices = devices.filter((d) => !d.isHidden);
    const visibleDevMap = new Map(visibleDevices.map((d) => [d.id, d]));

    // Agrupar hijos por su nodo anfitrión raíz (ej. Core VM e iRMC -> Hyper-V)
    const childrenByRootId = new Map<string, Device[]>();
    for (const dev of visibleDevices) {
      const rootId = resolveRootHostDeviceId(dev.id, visibleDevMap);
      if (rootId !== dev.id) {
        const list = childrenByRootId.get(rootId) ?? [];
        list.push(dev);
        childrenByRootId.set(rootId, list);
      }
    }

    // Calcular grado proyectado por nodo raíz para activar modo Barra Switch cuando tenga >= 2 conexiones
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
      { x: number; y: number; isSwitchBus?: boolean }
    >();

    // 1. Nodos contenedor de armarios/grupos visibles
    visibleGroups.forEach((grp, gIdx) => {
      const saved = diagram.nodeLayouts[grp.id];
      const x = saved?.x ?? 80 + (gIdx % 3) * 560;
      const y = saved?.y ?? 90 + Math.floor(gIdx / 3) * 370;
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
      };

      builtNodes.push({
        id: `group::${grp.id}`,
        type: 'groupNode',
        position: { x, y },
        style: { width, height },
        zIndex: -1,
        data: groupData,
      });
    });

    // 2. Barras VLAN dedicadas
    if (diagram.layerFlags.showVlans) {
      for (const bus of diagram.busSegments) {
        const busData: VlanBusNodeData = {
          busId: bus.id,
          label: bus.label,
          color: bus.color,
          width: bus.width,
          onDeleteBus: handleDeleteBus,
        };
        builtNodes.push({
          id: bus.id,
          type: 'vlanBusNode',
          position: { x: bus.x, y: bus.y },
          zIndex: 0,
          data: busData,
        });
      }
    }

    // 3. Nodos raíz de dispositivos (con sus módulos hijos unificados dentro)
    const visibleRootDeviceIds = new Set<string>();
    const groupMemberCounter = new Map<string, number>();
    let ungroupedCounter = 0;

    for (const dev of visibleDevices) {
      // Si tiene padre visible, se renderiza unificado dentro de la caja de su anfitrión raíz
      const rootHostId = resolveRootHostDeviceId(dev.id, visibleDevMap);
      if (rootHostId !== dev.id) continue;

      if (dev.groupId && hiddenGroupIds.has(dev.groupId)) continue;
      if (dev.groupId && collapsedGroupIds.has(dev.groupId)) continue;
      if (diagram.nodeLayouts[dev.id]?.hidden) continue;

      visibleRootDeviceIds.add(dev.id);

      const saved = diagram.nodeLayouts[dev.id];
      let position: { x: number; y: number };
      if (saved) {
        position = { x: saved.x, y: saved.y };
      } else if (dev.groupId && diagram.nodeLayouts[dev.groupId]) {
        const idxInGrp = groupMemberCounter.get(dev.groupId) ?? 0;
        groupMemberCounter.set(dev.groupId, idxInGrp + 1);
        position = computeFallbackNodePosition(
          idxInGrp,
          diagram.nodeLayouts[dev.groupId]
        );
      } else {
        position = computeFallbackNodePosition(ungroupedCounter);
        ungroupedCounter += 1;
      }

      const isSwitchBus =
        dev.role === 'switch' && (rootDegreeMap.get(dev.id) ?? 0) >= 2;

      rootNodePositions.set(dev.id, {
        x: position.x,
        y: position.y,
        isSwitchBus,
      });

      const childrenList = childrenByRootId.get(dev.id) ?? [];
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
        groupName: dev.groupId ? groupMap.get(dev.groupId)?.name : undefined,
        natFirewallName: natFwName,
        isVirtual: dev.isVirtual,
        isSwitchBus,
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
        hoverDelayMs,
      };

      builtNodes.push({
        id: dev.id,
        type: 'deviceNode',
        position,
        zIndex: 2,
        data: devData,
      });
    }

    // 4. Preparar enlaces candidatos y repartir sus puntos de unión alrededor del perímetro (4 lados, 5 ranuras)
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

      // Enlaces internos entre un servidor y su propia VM integrada ya quedan representados en la tarjeta unificada
      if (sourceRootId === targetRootId) continue;

      if (
        !visibleRootDeviceIds.has(sourceRootId) ||
        !visibleRootDeviceIds.has(targetRootId)
      ) {
        continue;
      }

      const srcHandles = ifacesByDevice.get(sourceRootId) ?? [];
      const tgtHandles = ifacesByDevice.get(targetRootId) ?? [];
      const maxSrcInline = rootNodePositions.get(sourceRootId)?.isSwitchBus
        ? 14
        : 8;
      const maxTgtInline = rootNodePositions.get(targetRootId)?.isSwitchBus
        ? 14
        : 8;

      const hasSrcPortHandle =
        diagram.layerFlags.showInterfaces &&
        conn.sourceDeviceId === sourceRootId &&
        conn.sourceInterfaceId &&
        srcHandles
          .slice(0, maxSrcInline)
          .some((h) => h.interfaceId === conn.sourceInterfaceId);

      const hasTgtPortHandle =
        diagram.layerFlags.showInterfaces &&
        conn.targetDeviceId === targetRootId &&
        conn.targetInterfaceId &&
        tgtHandles
          .slice(0, maxTgtInline)
          .some((h) => h.interfaceId === conn.targetInterfaceId);

      rawSpecs.push({
        conn,
        sourceRootId,
        targetRootId,
        fixedSourceHandle: hasSrcPortHandle
          ? `out-${conn.sourceInterfaceId}`
          : undefined,
        fixedTargetHandle: hasTgtPortHandle
          ? `in-${conn.targetInterfaceId}`
          : undefined,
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

      const edgeData: TopologyEdgeData = {
        connectionId: conn.id,
        sourcePortLabel: conn.sourcePortLabel,
        targetPortLabel: conn.targetPortLabel,
        protocolLabel: conn.protocolLabel,
        label: conn.label,
        isNatLink: conn.isNatLink,
        routeLaneOffset: routing?.routeLaneOffset ?? 0,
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
    devices,
    groups,
    interfaces,
    ipAddresses,
    networks,
    connections,
    appSettings,
    highlightedDeviceId,
    hoverDelayMs,
    showTechnicalIds,
    handleOpenEditDeviceById,
    handleOpenIpsById,
    handleHideDevice,
    handleToggleCollapseGroup,
    handleHideGroup,
    handleDeleteBus,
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
        updates
      );

      setUndoState((prev) =>
        prev
          ? pushUndoSnapshot(prev, {
              nodeLayouts: updatedDiagram.nodeLayouts,
              busSegments: updatedDiagram.busSegments,
            })
          : null
      );
    },
    [diagram, readOnly]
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

      setEditingConnection(null);
      setDraftConnection({
        sourceDeviceId: params.source,
        sourceInterfaceId: extractInterfaceIdFromHandle(params.sourceHandle),
        targetDeviceId: params.target,
        targetInterfaceId: extractInterfaceIdFromHandle(params.targetHandle),
      });
      setConnectionModalOpen(true);
    },
    [readOnly]
  );

  // Botón de unión automática sugerida (Switch dentro de misma red, Firewall con NAT entre redes distintas) + Auto-layout limpio
  const handleGenerateAutoConnections = async () => {
    if (readOnly || !diagram) return;
    const { createdCount } =
      await connectionRepository.generateSuggestedTopologyConnections(
        installationId
      );
    const updated = await diagramRepository.runAutoLayout(diagram.id);
    setUndoState((prev) =>
      prev
        ? pushUndoSnapshot(prev, {
            nodeLayouts: updated.nodeLayouts,
            busSegments: updated.busSegments,
          })
        : null
    );
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.16, duration: 350 });
    }, 80);

    setFeedback(
      createdCount > 0
        ? `Se han trazado ${createdCount} uniones sugeridas (vía Switch en misma red y vía Firewall con NAT entre redes distintas) y se ha ordenado el esquema. Confirma cada enlace con un clic.`
        : 'Todos los dispositivos con red conocida ya estaban unidos. Se ha reordenado la disposición.'
    );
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
    } else {
      setFeedback('Ese dispositivo pertenece a un armario plegado u oculto.');
    }
  };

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

  // Filas completas para la tabla auxiliar (incluyendo Gateway)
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
        <div className="relative min-w-[215px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Localizar y centrar equipo o IP…"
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

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              setEditingDevice(null);
              setDeviceModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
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
            className="inline-flex items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
          >
            <Cable className="h-3.5 w-3.5" />
            <span>Enlace</span>
          </button>

          <button
            type="button"
            disabled={readOnly || devices.length < 2}
            onClick={() => void handleGenerateAutoConnections()}
            title="Une en estado Sugerido los equipos de la misma red vía Switch y redes distintas vía Firewall (NAT), y ordena el esquema"
            className="inline-flex items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Unir red auto</span>
          </button>

          <button
            type="button"
            disabled={readOnly}
            onClick={() => setShowBusAdder((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
          >
            <Box className="h-3.5 w-3.5" />
            <span>Barra LAN</span>
          </button>

          <div className="mx-0.5 h-5 w-px bg-slate-200 dark:bg-slate-800" />

          <button
            type="button"
            onClick={() => setBoxSelectMode((v) => !v)}
            title="Activar recuadro de selección múltiple arrastrando el ratón para mover varios elementos juntos"
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
              boxSelectMode
                ? 'border-purple-500 bg-purple-500/15 text-purple-800 dark:text-purple-300'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <MousePointerSquareDashed className="h-3.5 w-3.5" />
            <span>Recuadro</span>
          </button>

          <button
            type="button"
            disabled={readOnly || !undoState || undoState.past.length === 0}
            onClick={() => void handleUndo()}
            title="Deshacer movimiento/disposición (Ctrl+Z)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Deshacer"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={readOnly || !undoState || undoState.future.length === 0}
            onClick={() => void handleRedo()}
            title="Rehacer (Ctrl+Y)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Rehacer"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCopySelection}
            title="Copiar nodos seleccionados (Ctrl+C)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Copiar selección"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={readOnly || !clipboard}
            onClick={() => void handlePasteSelection()}
            title="Pegar dispositivos copiados (Ctrl+V)"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Pegar selección"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={readOnly || devices.length === 0}
            onClick={() => setConfirmAutoLayout(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Auto-ordenar</span>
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
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>Tabla</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-barra de capas */}
      {diagram && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-[#111921]/80">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              Capas visibles:
            </span>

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
              <span>VLANs y barras</span>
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
              <span>Bocas / Puertos ETH</span>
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
              <span>IPs Corp / NAT</span>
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
              <span>Enlaces sugeridos</span>
            </label>
          </div>

          {hiddenCount > 0 && (
            <button
              type="button"
              disabled={readOnly}
              onClick={() => void handleRestoreAllHidden()}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Mostrar {hiddenCount} oculto(s)</span>
            </button>
          )}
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
      <div className="relative h-[68vh] min-h-[530px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100/70 shadow-inner dark:border-slate-800 dark:bg-[#090e13]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={handleNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          colorMode={theme}
          selectionOnDrag={boxSelectMode}
          panOnDrag={!boxSelectMode}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode="Shift"
          onlyRenderVisibleElements={devices.length > 140}
          minZoom={0.18}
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
              // Persistir tanto la nueva posición del armario como las posiciones movidas de todos sus equipos interiores!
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
            <span className="mt-1 block text-[10px] text-emerald-600 dark:text-emerald-400">
              Doble clic para editar ficha e icono
            </span>
          </div>
        )}

        {/* Tabla auxiliar redimensionable con descarga Excel (.xlsx) */}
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
          Arrastra cualquier <strong>Armario</strong> para mover juntos todos sus equipos internos, o activa <strong>Recuadro</strong> (o <strong>Shift + clic</strong>) para mover varios elementos a la vez.
        </span>
        <span>
          Nodos raíz activos: {nodes.length} · Enlaces visibles: {edges.length}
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

      <ConfirmDialog
        open={confirmAutoLayout}
        title="Ordenar esquema sin solapamientos"
        description="Se centrarán los switches/firewalls con mayor número de conexiones, se unificarán los módulos hijos en su servidor anfitrión y se repartirán los puntos de unión en los 4 lados para evitar que las líneas se pisen. Puedes volver atrás con Deshacer (Ctrl+Z)."
        confirmLabel="Sí, auto-ordenar"
        danger={false}
        onConfirm={async () => {
          setConfirmAutoLayout(false);
          if (!diagram) return;
          const updated = await diagramRepository.runAutoLayout(diagram.id);
          setUndoState((prev) =>
            prev
              ? pushUndoSnapshot(prev, {
                  nodeLayouts: updated.nodeLayouts,
                  busSegments: updated.busSegments,
                })
              : null
          );
          setTimeout(() => {
            void reactFlow.fitView({ padding: 0.16, duration: 350 });
          }, 60);
          setFeedback('Esquema ordenado centrando los equipos principales y separando carriles.');
        }}
        onCancel={() => setConfirmAutoLayout(false)}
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
            Topología unificada con barras Switch automáticas, distribución perimetral sin solapamientos y arrastre solidario de armarios.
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
