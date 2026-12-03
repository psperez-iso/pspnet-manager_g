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
  AlignCenterHorizontal,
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
  Pencil,
  Plus,
  Redo2,
  Search,
  Server,
  Sparkles,
  Table2,
  Undo2,
  Wind,
} from 'lucide-react';
import {
  isNonNetworkElementRole,
  type DeviceRole,
} from '../../domain/models/catalogs';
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
import {
  getDeviceEffectiveTextColor,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';
import { DeviceFormModal } from '../inventory/DeviceFormModal';
import { DeviceAddressingModal } from '../inventory/DeviceAddressingModal';
import { ClusterMembersModal } from '../inventory/ClusterMembersModal';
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

const AUTO_CLUSTER_THRESHOLD = 4;

const TopologyCanvasInner: React.FC<{
  installationId: string;
  readOnly: boolean;
  hoverDelayMs: number;
  theme: 'dark' | 'light';
  showTechnicalIds: boolean;
}> = ({ installationId, readOnly, hoverDelayMs, theme, showTechnicalIds }) => {
  const reactFlow = useReactFlow();
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);

  // Modo Visualización (false, sin puntos ni controles de edición) vs Modo Edición (true)
  const [editMode, setEditMode] = useState(false);

  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [boxSelectMode, setBoxSelectMode] = useState(false);
  const [minimapPinned, setMinimapPinned] = useState(false);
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

  // Ventana emergente de detalle para cuadros contraídos (ej. Trackers x20)
  const [clusterPopupState, setClusterPopupState] = useState<{
    clusterDevice: Device;
    virtualMembers?: Device[];
  } | null>(null);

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
    setEditMode(false);
    void diagramRepository
      .getOrCreatePrimaryDiagram(installationId)
      .then(async (initialD) => {
        if (!active) return;
        let d = initialD;
        // Si hay dispositivos nuevos en la planta aún sin coordenadas en esta vista, auto-ordenar y ajustar limpiamente al abrir
        if (!readOnly) {
          const allInstDevs = await db.devices
            .where('installationId')
            .equals(installationId)
            .toArray();
          const allInstGrps = await db.groups
            .where('installationId')
            .equals(installationId)
            .toArray();
          const hasCabs = allInstGrps.some((g) => !g.hidden);
          const modeToCheck: DiagramCabinetViewMode = hasCabs
            ? d.viewMode ?? 'with_cabinets'
            : 'without_cabinets';
          const mapToCheck =
            modeToCheck === 'without_cabinets'
              ? d.nodeLayoutsNoCabinets ?? {}
              : d.nodeLayouts;
          const rootVisible = allInstDevs.filter(
            (dv) => !dv.isHidden && !dv.parentDeviceId && !dv.clusterParentId
          );
          if (
            rootVisible.length > 0 &&
            rootVisible.some((dv) => !mapToCheck[dv.id])
          ) {
            d = await diagramRepository.runAutoLayout(d.id, {
              viewMode: modeToCheck,
              preserveManualHandles: true,
            });
          }
        }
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
        layerFlags: {
          ...liveDiagram.layerFlags,
          showUnconnectedDevices:
            liveDiagram.layerFlags.showUnconnectedDevices ?? true,
        },
      });
    }
  }, [liveDiagram]);

  const hasCabinetsAvailable = useMemo(
    () => groups.some((g) => !g.hidden),
    [groups]
  );

  const activeViewMode: DiagramCabinetViewMode = hasCabinetsAvailable
    ? diagram?.viewMode ?? 'with_cabinets'
    : 'without_cabinets';
  const autoAdjustEnabled = diagram?.autoAdjustRouting ?? true;
  const showUnconnectedDevices =
    diagram?.layerFlags.showUnconnectedDevices ?? true;
  const canEdit = editMode && !readOnly;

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

  const handleNodeResizeEnd = useCallback(
    async (
      entityId: string,
      entityKind: 'device' | 'group' | 'bus',
      width: number,
      height: number
    ) => {
      if (!canEdit || !diagram) return;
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
    [activeViewMode, canEdit, diagram]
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
      if (!canEdit) return;
      await deviceRepository.setHidden(devId, true);
      setFeedback('Dispositivo ocultado.');
    },
    [canEdit]
  );

  const handleToggleCollapseGroup = useCallback(
    async (grpId: string) => {
      const grp = groups.find((g) => g.id === grpId);
      if (!grp || readOnly) return;
      await groupRepository.update(grpId, { collapsed: !grp.collapsed });
    },
    [groups, readOnly]
  );

  const handleHideGroup = useCallback(
    async (grpId: string) => {
      if (!canEdit) return;
      await groupRepository.update(grpId, { hidden: true });
      setFeedback('Armario ocultado sin eliminar sus dispositivos.');
    },
    [canEdit]
  );

  const handleDeleteBus = useCallback(
    async (busId: string) => {
      if (!canEdit || !diagram) return;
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
    [canEdit, diagram]
  );

  const handleSelectConnection = useCallback(
    (connId: string) => {
      if (!editMode) return;
      const found = connections.find((c) => c.id === connId);
      if (found) {
        setEditingConnection(found);
        setDraftConnection(null);
        setConnectionModalOpen(true);
      }
    },
    [connections, editMode]
  );

  const handleConfirmSuggested = useCallback(
    async (connId: string) => {
      if (readOnly) return;
      await connectionRepository.confirmSuggestedConnection(connId);
      setFeedback('Enlace sugerido confirmado manualmente.');
    },
    [readOnly]
  );

  // Detectar agrupaciones automáticas contraídas cuando haya >= 4 dispositivos del mismo rol conectados como hojas a un mismo Switch/Hub
  const autoClusterInfo = useMemo(() => {
    const visibleDevs = devices.filter((d) => !d.isHidden);
    const visMap = new Map(visibleDevs.map((d) => [d.id, d]));

    const manualClusterMembers = new Map<string, Device[]>();
    for (const d of visibleDevs) {
      if (d.clusterParentId && visMap.has(d.clusterParentId)) {
        const list = manualClusterMembers.get(d.clusterParentId) ?? [];
        list.push(d);
        manualClusterMembers.set(d.clusterParentId, list);
      }
    }

    // Buscar hojas independientes con exactamente 1 enlace hacia un mismo Switch/Hub y mismo rol + mismo armario
    const connsByDev = new Map<string, Connection[]>();
    for (const c of connections) {
      const l1 = connsByDev.get(c.sourceDeviceId) ?? [];
      l1.push(c);
      connsByDev.set(c.sourceDeviceId, l1);
      const l2 = connsByDev.get(c.targetDeviceId) ?? [];
      l2.push(c);
      connsByDev.set(c.targetDeviceId, l2);
    }

    const buckets = new Map<
      string,
      { hubId: string; role: DeviceRole; groupId?: string; members: Device[] }
    >();

    for (const d of visibleDevs) {
      if (
        d.parentDeviceId ||
        d.clusterParentId ||
        d.role === 'switch' ||
        d.role === 'router' ||
        d.role === 'firewall' ||
        d.role === 'device_cluster'
      ) {
        continue;
      }
      const dConns = connsByDev.get(d.id) ?? [];
      if (dConns.length !== 1) continue;
      const single = dConns[0];
      const hubId =
        single.sourceDeviceId === d.id
          ? single.targetDeviceId
          : single.sourceDeviceId;
      const key = `${hubId}::${d.role}::${d.groupId ?? 'none'}`;
      const b = buckets.get(key) ?? {
        hubId,
        role: d.role,
        groupId: d.groupId,
        members: [],
      };
      b.members.push(d);
      buckets.set(key, b);
    }

    const autoRepresentativeMap = new Map<string, Device[]>(); // repDevice.id -> all members (including rep)
    const suppressedAutoMemberIds = new Set<string>();

    for (const bucket of buckets.values()) {
      if (bucket.members.length >= AUTO_CLUSTER_THRESHOLD) {
        const sorted = [...bucket.members].sort((a, b) =>
          a.name.localeCompare(b.name, 'es', { numeric: true })
        );
        const rep = sorted[0];
        autoRepresentativeMap.set(rep.id, sorted);
        for (let i = 1; i < sorted.length; i += 1) {
          suppressedAutoMemberIds.add(sorted[i].id);
        }
      }
    }

    return {
      manualClusterMembers,
      autoRepresentativeMap,
      suppressedAutoMemberIds,
    };
  }, [connections, devices]);

  const handleOpenClusterDetailById = useCallback(
    (deviceId: string) => {
      const dev = devices.find((d) => d.id === deviceId);
      if (!dev) return;
      const autoMembers = autoClusterInfo.autoRepresentativeMap.get(deviceId);
      if (autoMembers) {
        setClusterPopupState({
          clusterDevice: {
            ...dev,
            name: `${getRoleDisplayLabel(dev.role, appSettings?.roleCustomLabels)}s`,
          },
          virtualMembers: autoMembers,
        });
      } else {
        setClusterPopupState({ clusterDevice: dev });
      }
    },
    [appSettings?.roleCustomLabels, autoClusterInfo.autoRepresentativeMap, devices]
  );

  // Construcción del grafo sincronizado
  useEffect(() => {
    if (!diagram) return;

    const activeLayoutMap =
      activeViewMode === 'without_cabinets'
        ? diagram.nodeLayoutsNoCabinets ?? {}
        : diagram.nodeLayouts;

    const rules = appSettings?.subnetColorRules ?? [];
    const roleIcons = appSettings?.roleDefaultIcons;
    const roleCustomLabels = appSettings?.roleCustomLabels;
    const roleTextColors = appSettings?.roleTextColors;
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

    const visibleDevices = devices.filter(
      (d) => !d.isHidden && !autoClusterInfo.suppressedAutoMemberIds.has(d.id)
    );
    const visibleDevMap = new Map(visibleDevices.map((d) => [d.id, d]));

    const childrenByRootId = new Map<string, Device[]>();
    for (const dev of visibleDevices) {
      if (dev.clusterParentId) continue; // Los miembros de un cluster manual van dentro del popup del cuadro contraído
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
      if (
        autoClusterInfo.suppressedAutoMemberIds.has(conn.sourceDeviceId) ||
        autoClusterInfo.suppressedAutoMemberIds.has(conn.targetDeviceId)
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

    // 1. Armarios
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
        editMode: canEdit,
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
        draggable: canEdit,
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
          editMode: canEdit,
          onDeleteBus: handleDeleteBus,
          onResizeEnd: handleNodeResizeEnd,
        };
        builtNodes.push({
          id: bus.id,
          type: 'vlanBusNode',
          position: { x: bus.x, y: bus.y },
          style: { width: bus.width, height: 44 },
          draggable: canEdit,
          zIndex: 0,
          data: busData,
        });
      }
    }

    // Precalcular posiciones iniciales de nodos raíz para saber de qué lado (izquierdo/derecho) entra el cable de iRMC
    const tempPositions = new Map<string, { x: number; y: number }>();
    let ungroupedCounter = 0;
    const groupMemberCounter = new Map<string, number>();

    for (const dev of visibleDevices) {
      const rootHostId = resolveRootHostDeviceId(dev.id, visibleDevMap);
      if (rootHostId !== dev.id) continue;
      if (dev.groupId && hiddenGroupIds.has(dev.groupId)) continue;
      if (dev.groupId && collapsedGroupIds.has(dev.groupId)) continue;
      if (activeLayoutMap[dev.id]?.hidden) continue;

      const deg = rootDegreeMap.get(dev.id) ?? 0;
      if (!showUnconnectedDevices && deg === 0) continue;

      const saved = activeLayoutMap[dev.id];
      if (saved) {
        tempPositions.set(dev.id, { x: saved.x, y: saved.y });
      } else if (
        activeViewMode === 'with_cabinets' &&
        dev.groupId &&
        activeLayoutMap[dev.groupId]
      ) {
        const idxInGrp = groupMemberCounter.get(dev.groupId) ?? 0;
        groupMemberCounter.set(dev.groupId, idxInGrp + 1);
        tempPositions.set(
          dev.id,
          computeFallbackNodePosition(idxInGrp, activeLayoutMap[dev.groupId])
        );
      } else {
        // Si no tiene conexión y aún no tenía posición guardada, colocarlo abajo del todo por defecto!
        if (deg === 0) {
          tempPositions.set(dev.id, {
            x: 220 + (ungroupedCounter % 5) * 285,
            y: 790 + Math.floor(ungroupedCounter / 5) * 165,
          });
        } else {
          tempPositions.set(dev.id, computeFallbackNodePosition(ungroupedCounter));
        }
        ungroupedCounter += 1;
      }
    }

    // Detectar qué tarjetas hijas (iRMC) tienen cable externo por la izquierda o por la derecha para dibujar su trazo profundo
    const childCableSides = new Map<
      string,
      { left: boolean; right: boolean }
    >();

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
      const sPos = tempPositions.get(sRoot);
      const tPos = tempPositions.get(tRoot);
      if (!sPos || !tPos) continue;

      if (conn.sourceDeviceId !== sRoot) {
        const peerIsStrictlyRight = tPos.x > sPos.x + 110;
        const cur = childCableSides.get(conn.sourceDeviceId) ?? {
          left: false,
          right: false,
        };
        if (peerIsStrictlyRight) cur.right = true;
        else cur.left = true;
        childCableSides.set(conn.sourceDeviceId, cur);
      }
      if (conn.targetDeviceId !== tRoot) {
        const peerIsStrictlyRight = sPos.x > tPos.x + 110;
        const cur = childCableSides.get(conn.targetDeviceId) ?? {
          left: false,
          right: false,
        };
        if (peerIsStrictlyRight) cur.right = true;
        else cur.left = true;
        childCableSides.set(conn.targetDeviceId, cur);
      }
    }

    // 3. Crear nodos raíz visibles
    const visibleRootDeviceIds = new Set<string>();

    for (const [devId, position] of tempPositions.entries()) {
      const dev = visibleDevMap.get(devId)!;
      visibleRootDeviceIds.add(dev.id);

      const saved = activeLayoutMap[dev.id];
      const deg = rootDegreeMap.get(dev.id) ?? 0;
      const isSwitchBus = dev.role === 'switch' && deg >= 2;
      const childrenList = childrenByRootId.get(dev.id) ?? [];

      const manualClusterList =
        autoClusterInfo.manualClusterMembers.get(dev.id) ?? [];
      const autoClusterList =
        autoClusterInfo.autoRepresentativeMap.get(dev.id) ?? [];
      const isClusterBox =
        dev.role === 'device_cluster' || autoClusterList.length > 0;
      const clusteredCount =
        dev.role === 'device_cluster'
          ? manualClusterList.length
          : autoClusterList.length;

      const estWidth = saved?.width ?? (isSwitchBus ? 480 : 245);
      const estHeight =
        saved?.height ??
        (isSwitchBus ? 86 : 135 + childrenList.length * 56);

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
        (ch) => {
          const sides = childCableSides.get(ch.id);
          return {
            deviceId: ch.id,
            name: ch.name,
            role: ch.role,
            iconOverride: ch.iconOverride,
            textColor: getDeviceEffectiveTextColor(
              ch.role,
              ch.textColorOverride,
              roleTextColors
            ),
            hasLeftCable: sides?.left ?? false,
            hasRightCable: sides?.right ?? false,
            ipLines: (ipsByDevice.get(ch.id) ?? []).map((l) => ({
              id: l.id,
              display: l.display,
              colorHex: l.colorHex,
              isNat: l.isNat,
            })),
          };
        }
      );

      const natFwName = dev.natFirewallDeviceId
        ? visibleDevMap.get(dev.natFirewallDeviceId)?.name
        : undefined;

      const displayClusterTitle =
        autoClusterList.length > 0
          ? `${getRoleDisplayLabel(dev.role, roleCustomLabels)}s`
          : dev.name;

      const devData: DeviceNodeData = {
        deviceId: dev.id,
        name: displayClusterTitle,
        role: dev.role,
        vendor: dev.vendor,
        iconOverride: dev.iconOverride,
        textColor: getDeviceEffectiveTextColor(
          dev.role,
          dev.textColorOverride,
          roleTextColors
        ),
        roleDefaultIcons: roleIcons,
        roleCustomLabels,
        groupName:
          activeViewMode === 'with_cabinets' && dev.groupId
            ? groupMap.get(dev.groupId)?.name
            : undefined,
        natFirewallName: natFwName,
        isVirtual: dev.isVirtual,
        isSwitchBus,
        isClusterBox,
        clusteredCount,
        customWidth: saved?.width,
        editMode: canEdit,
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
        onOpenClusterDetail: handleOpenClusterDetailById,
        onHideFromDiagram: handleHideDevice,
        onResizeEnd: handleNodeResizeEnd,
        hoverDelayMs,
      };

      builtNodes.push({
        id: dev.id,
        type: 'deviceNode',
        position,
        style: isSwitchBus && saved?.width ? { width: saved.width } : undefined,
        draggable: canEdit,
        zIndex: 2,
        data: devData,
      });
    }

    // 4. Construir aristas (omitiendo los N-1 enlaces redundantes de un auto-cluster y dirigiendo iRMC por el flanco exterior sin cruzar Hyper-V)
    interface RawEdgeSpec {
      conn: Connection;
      sourceRootId: string;
      targetRootId: string;
      fixedSourceHandle?: string;
      fixedTargetHandle?: string;
      isAutoClusterSummary?: boolean;
      autoClusterCount?: number;
    }

    const rawSpecs: RawEdgeSpec[] = [];
    const seenRootPairsForClusters = new Set<string>();

    for (const conn of connections) {
      if (
        !diagram.layerFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }
      if (
        autoClusterInfo.suppressedAutoMemberIds.has(conn.sourceDeviceId) ||
        autoClusterInfo.suppressedAutoMemberIds.has(conn.targetDeviceId)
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

      // Si alguno de los dos es un cluster manual/automático, garantizar UNA ÚNICA línea entre el cluster y ese vecino
      const autoListSrc = autoClusterInfo.autoRepresentativeMap.get(sourceRootId);
      const autoListTgt = autoClusterInfo.autoRepresentativeMap.get(targetRootId);
      const isClusterEdge =
        Boolean(autoListSrc) ||
        Boolean(autoListTgt) ||
        visibleDevMap.get(sourceRootId)?.role === 'device_cluster' ||
        visibleDevMap.get(targetRootId)?.role === 'device_cluster';

      if (isClusterEdge) {
        const pk =
          sourceRootId < targetRootId
            ? `${sourceRootId}::${targetRootId}`
            : `${targetRootId}::${sourceRootId}`;
        if (seenRootPairsForClusters.has(pk)) continue;
        seenRootPairsForClusters.add(pk);
      }

      const savedEdgeLayout = diagram.edgeLayouts[conn.id];
      const srcBox = rootNodePositions.get(sourceRootId);
      const tgtBox = rootNodePositions.get(targetRootId);

      let childSourceHandle: string | undefined;
      if (conn.sourceDeviceId !== sourceRootId) {
        const peerRight = (tgtBox?.x ?? 0) > (srcBox?.x ?? 0) + 110;
        childSourceHandle = `child-out-${peerRight ? 'right' : 'left'}-${conn.sourceDeviceId}`;
      }

      let childTargetHandle: string | undefined;
      if (conn.targetDeviceId !== targetRootId) {
        const peerRight = (srcBox?.x ?? 0) > (tgtBox?.x ?? 0) + 110;
        childTargetHandle = `child-in-${peerRight ? 'right' : 'left'}-${conn.targetDeviceId}`;
      }

      // Si conecta con un iRMC lateral izquierdo, pedir también la ranura izquierda del Switch (`slot 0`) para bajar recto por el flanco exterior sin pasar jamás por detrás de Hyper-V!
      let preferredPeerHandleForChildSrc: string | undefined;
      let preferredPeerHandleForChildTgt: string | undefined;
      if (childTargetHandle?.includes('-left-') && tgtBox && srcBox && srcBox.y < tgtBox.y) {
        preferredPeerHandleForChildSrc = 'perim-out-bottom-0';
      } else if (childSourceHandle?.includes('-left-') && srcBox && tgtBox && tgtBox.y < srcBox.y) {
        preferredPeerHandleForChildTgt = 'perim-in-bottom-0';
      }

      rawSpecs.push({
        conn,
        sourceRootId,
        targetRootId,
        fixedSourceHandle:
          savedEdgeLayout?.manualSourceHandle ??
          childSourceHandle ??
          preferredPeerHandleForChildSrc,
        fixedTargetHandle:
          savedEdgeLayout?.manualTargetHandle ??
          childTargetHandle ??
          preferredPeerHandleForChildTgt,
        isAutoClusterSummary: Boolean(autoListSrc || autoListTgt),
        autoClusterCount: autoListSrc?.length ?? autoListTgt?.length,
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

      // Importante: si el extremo es una tarjeta hija (ej. iRMC), NO excluir el cuerpo de Hyper-V de los obstáculos salvo su margen lateral, para que la línea nunca atraviese Hyper-V por detrás!
      const isChildEndpoint =
        conn.sourceDeviceId !== spec.sourceRootId ||
        conn.targetDeviceId !== spec.targetRootId;

      const ownAllowedIds = new Set<string>();
      if (!isChildEndpoint) {
        ownAllowedIds.add(spec.sourceRootId);
        ownAllowedIds.add(spec.targetRootId);
      } else {
        if (conn.sourceDeviceId === spec.sourceRootId) {
          ownAllowedIds.add(spec.sourceRootId);
        }
        if (conn.targetDeviceId === spec.targetRootId) {
          ownAllowedIds.add(spec.targetRootId);
        }
      }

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

      const effectiveLabel = spec.isAutoClusterSummary
        ? `${spec.autoClusterCount} enlaces agrupados`
        : conn.label;

      const edgeData: TopologyEdgeData = {
        connectionId: conn.id,
        sourcePortLabel: spec.isAutoClusterSummary
          ? undefined
          : conn.sourcePortLabel,
        targetPortLabel: spec.isAutoClusterSummary
          ? undefined
          : conn.targetPortLabel,
        sourcePortState: srcIface?.validationState,
        targetPortState: tgtIface?.validationState,
        protocolLabel: conn.protocolLabel,
        label: effectiveLabel,
        isNatLink: conn.isNatLink,
        isNonNetworkElementLink,
        routeLaneOffset: routing?.routeLaneOffset ?? 0,
        obstacles: obstaclesForEdge,
        mediumType: conn.mediumType,
        validationState: conn.validationState,
        showInterfaces: diagram.layerFlags.showInterfaces,
        onSelectConnection: handleSelectConnection,
        onConfirmSuggested: canEdit ? handleConfirmSuggested : undefined,
      };

      return {
        id: conn.id,
        source: spec.sourceRootId,
        target: spec.targetRootId,
        sourceHandle: routing?.sourceHandle ?? 'default-out',
        targetHandle: routing?.targetHandle ?? 'default-in',
        type: 'portEdge',
        reconnectable: canEdit,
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
    showUnconnectedDevices,
    canEdit,
    devices,
    groups,
    interfaces,
    ipAddresses,
    networks,
    connections,
    appSettings,
    autoClusterInfo,
    highlightedDeviceId,
    hoverDelayMs,
    showTechnicalIds,
    handleOpenEditDeviceById,
    handleOpenIpsById,
    handleOpenClusterDetailById,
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
      if (!canEdit || !diagram || movedNodes.length === 0) return;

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
    [activeViewMode, canEdit, diagram]
  );

  const handleConnect = useCallback(
    (params: FlowConnection) => {
      if (!canEdit || !params.source || !params.target) return;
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
    [canEdit]
  );

  const handleReconnectEdge = useCallback(
    async (oldEdge: Edge, newConnection: FlowConnection) => {
      if (!canEdit || !diagram || !newConnection.source || !newConnection.target) {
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

      // Impedir usar un punto de conexión que ya esté siendo utilizado por otra línea en ese mismo dispositivo
      const conflictingSource =
        newConnection.sourceHandle &&
        edges.some(
          (e) =>
            e.id !== oldEdge.id &&
            ((e.source === newConnection.source &&
              e.sourceHandle === newConnection.sourceHandle) ||
              (e.target === newConnection.source &&
                e.targetHandle === newConnection.sourceHandle))
        );
      const conflictingTarget =
        newConnection.targetHandle &&
        edges.some(
          (e) =>
            e.id !== oldEdge.id &&
            ((e.target === newConnection.target &&
              e.targetHandle === newConnection.targetHandle) ||
              (e.source === newConnection.target &&
                e.sourceHandle === newConnection.targetHandle))
        );

      if (conflictingSource || conflictingTarget) {
        setFeedback(
          'Ese punto de unión ya está ocupado por otra conexión. Elige un punto libre para evitar que se solapen las líneas.'
        );
        return;
      }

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
    [canEdit, connections, diagram, edges]
  );

  const handleSnapAlignAdjust = async () => {
    if (!canEdit || !diagram) return;
    const updated = await diagramRepository.runSnapAlignAdjustment(
      diagram.id,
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
    setFeedback(
      'Dispositivos cuadradados y unidos por sus puntos más próximos y rectos conservando tu estructura.'
    );
  };

  const handleGenerateAutoConnections = async () => {
    if (!canEdit || !diagram) return;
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
      void reactFlow.fitView({ padding: 0.12, duration: 350 });
    }, 80);

    setFeedback(
      createdCount > 0
        ? `Generadas ${createdCount} sugerencias y ordenado el esquema en horizontal.`
        : 'Esquema reordenado en disposición horizontal apaisada.'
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
      void reactFlow.fitView({ padding: 0.12, duration: 350 });
    }, 70);
    setFeedback(
      'Esquema ordenado en disposición horizontal apaisada sin solapamientos.'
    );
  };

  const handleClearAllSuggested = async () => {
    setConfirmClearSuggestedOpen(false);
    const removed = await connectionRepository.deleteSuggestedConnections(
      installationId
    );
    setFeedback(
      removed > 0
        ? `Eliminadas ${removed} sugerencia(s) de conexión.`
        : 'No había conexiones en estado Sugerido.'
    );
  };

  // Al exportar a PDF forzamos temporalmente Visualización limpia (cero circulitos de unión)
  const handleExportSinglePagePdf = async () => {
    if (!canvasWrapperRef.current || !installation) return;
    const wasEdit = editMode;
    setExportingPdf(true);
    if (wasEdit) {
      setEditMode(false);
    }
    try {
      await reactFlow.fitView({ padding: 0.1, duration: 0 });
      await new Promise((r) => setTimeout(r, 160));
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
        'PDF descargado en una única página horizontal A4 limpia (sin puntos de edición).'
      );
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo generar el PDF.'
      );
    } finally {
      if (wasEdit) setEditMode(true);
      setExportingPdf(false);
    }
  };

  const handleSwitchViewMode = async (nextMode: DiagramCabinetViewMode) => {
    if (!diagram || nextMode === activeViewMode) return;
    await diagramRepository.setViewMode(diagram.id, nextMode);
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
      void reactFlow.fitView({ padding: 0.12, duration: 300 });
    }, 80);
  };

  const handleUndo = useCallback(async () => {
    if (!canEdit || !diagram || !undoState || undoState.past.length === 0) {
      return;
    }
    const nextUndo = stepUndo(undoState);
    setUndoState(nextUndo);
    await diagramRepository.applyLayoutStateSnapshot(
      diagram.id,
      nextUndo.present
    );
  }, [canEdit, diagram, undoState]);

  const handleRedo = useCallback(async () => {
    if (!canEdit || !diagram || !undoState || undoState.future.length === 0) {
      return;
    }
    const nextRedo = stepRedo(undoState);
    setUndoState(nextRedo);
    await diagramRepository.applyLayoutStateSnapshot(
      diagram.id,
      nextRedo.present
    );
  }, [canEdit, diagram, undoState]);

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
    if (!canEdit || !diagram || !clipboard || clipboard.items.length === 0) {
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
  }, [canEdit, clipboard, diagram, installationId]);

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
        { zoom: 1.1, duration: 400 }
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
      .filter((d) => !d.isHidden && d.role !== 'device_cluster')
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
      {/* BARRA PRINCIPAL SEPARADA EN MODO VISUALIZACIÓN vs MODO EDICIÓN */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Selector principal: VISUALIZACIÓN (limpio sin puntos) vs EDICIÓN */}
          <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => {
                setEditMode(false);
                setBoxSelectMode(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                !editMode
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Visualización</span>
            </button>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setEditMode(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                editMode
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Edición</span>
            </button>
          </div>

          {/* Conmutador de vistas: CON ARMARIOS (deshabilitado y oscurecido si no existen armarios) vs SIN ARMARIOS */}
          <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              disabled={!hasCabinetsAvailable}
              title={
                hasCabinetsAvailable
                  ? 'Ver esquema agrupado por armarios'
                  : 'Esta instalación no tiene armarios creados todavía'
              }
              onClick={() => {
                if (hasCabinetsAvailable) {
                  void handleSwitchViewMode('with_cabinets');
                }
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                !hasCabinetsAvailable
                  ? 'cursor-not-allowed bg-slate-300/60 text-slate-400 opacity-50 dark:bg-slate-950/80 dark:text-slate-600'
                  : activeViewMode === 'with_cabinets'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <FolderTree
                className={`h-3.5 w-3.5 ${
                  hasCabinetsAvailable ? 'text-purple-500' : 'text-slate-500'
                }`}
              />
              <span>Con armarios</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchViewMode('without_cabinets')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                activeViewMode === 'without_cabinets'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <NetworkIcon className="h-3.5 w-3.5 text-emerald-500" />
              <span>Sin armarios</span>
            </button>
          </div>
        </div>

        {/* Buscador (disponible tanto en Visualización como en Edición) */}
        <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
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

        {/* Botones de consulta / exportación (siempre disponibles en Modo Visualización y Edición) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {diagram && (
            <button
              type="button"
              onClick={() =>
                void diagramRepository.updateAuxTableConfig(diagram.id, {
                  visible: !diagram.auxTableConfig.visible,
                })
              }
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                diagram.auxTableConfig.visible
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>Tabla</span>
            </button>
          )}

          <button
            type="button"
            disabled={exportingPdf || devices.length === 0}
            onClick={() => void handleExportSinglePagePdf()}
            title="Descargar esquema limpio en una única página PDF horizontal (A4)"
            className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>{exportingPdf ? 'Generando…' : 'PDF 1 pág.'}</span>
          </button>
        </div>
      </div>

      {/* BARRA EXCLUSIVA DEL MODO EDICIÓN (oculta completamente en Modo Visualización) */}
      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEditingDevice(null);
                setDeviceModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-2.5 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Equipo</span>
            </button>

            <button
              type="button"
              disabled={devices.length < 1}
              onClick={() => {
                setEditingConnection(null);
                setDraftConnection(null);
                setConnectionModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 font-semibold text-sky-800 hover:bg-sky-500/25 dark:text-sky-200"
            >
              <Cable className="h-3.5 w-3.5" />
              <span>Enlace</span>
            </button>

            <button
              type="button"
              onClick={() => setShowBusAdder((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 font-semibold text-emerald-800 dark:text-emerald-200"
            >
              <Box className="h-3.5 w-3.5" />
              <span>Barra LAN</span>
            </button>

            <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />

            <button
              type="button"
              disabled={devices.length === 0}
              onClick={() => void handleSnapAlignAdjust()}
              title="Cuadra y endereza las líneas por sus puntos más próximos respetando la estructura que has colocado"
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500"
            >
              <AlignCenterHorizontal className="h-3.5 w-3.5" />
              <span>Ajustar</span>
            </button>

            <button
              type="button"
              disabled={devices.length === 0}
              onClick={() => setAutoOrderDialogOpen(true)}
              title="Reordena automáticamente todo el esquema en disposición horizontal apaisada"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Auto-ordenar</span>
            </button>

            <button
              type="button"
              disabled={devices.length < 2}
              onClick={() => void handleGenerateAutoConnections()}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 font-semibold text-amber-900 hover:bg-amber-500/25 dark:text-amber-200"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Unir red auto</span>
            </button>

            {suggestedLinksCount > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearSuggestedOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 font-semibold text-red-700 dark:text-red-300"
              >
                <Eraser className="h-3.5 w-3.5" />
                <span>Quitar sugerencias ({suggestedLinksCount})</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {diagram && (
              <label className="mr-2 inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={autoAdjustEnabled}
                  onChange={(e) =>
                    void diagramRepository.setAutoAdjustRouting(
                      diagram.id,
                      e.target.checked
                    )
                  }
                  className="h-3.5 w-3.5 rounded text-emerald-500"
                />
                <span>Autoajuste al mover</span>
              </label>
            )}

            <button
              type="button"
              onClick={() => setBoxSelectMode((v) => !v)}
              title="Selección múltiple por recuadro"
              className={`rounded-lg border p-1.5 ${
                boxSelectMode
                  ? 'border-purple-500 bg-purple-500/20 text-purple-800 dark:text-purple-200'
                  : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <MousePointerSquareDashed className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!undoState || undoState.past.length === 0}
              onClick={() => void handleUndo()}
              title="Deshacer (Ctrl+Z)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!undoState || undoState.future.length === 0}
              onClick={() => void handleRedo()}
              title="Rehacer (Ctrl+Y)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleCopySelection}
              title="Copiar (Ctrl+C)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!clipboard}
              onClick={() => void handlePasteSelection()}
              title="Pegar (Ctrl+V)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Sub-barra de filtros de visualización sin alterar el esquema */}
      {diagram && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-[#111921]/80">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              Mostrar capas:
            </span>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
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

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showUnconnectedDevices}
                onChange={(e) =>
                  void diagramRepository.updateLayerFlags(diagram.id, {
                    showUnconnectedDevices: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Equipos sin conexión</span>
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

            {hiddenCount > 0 && canEdit && (
              <button
                type="button"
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

      {showBusAdder && canEdit && diagram && (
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

      {/* Aviso amigable cuando la instalación está recién creada y aún no dispone de ningún dispositivo para representar esquema */}
      {devices.length === 0 ? (
        <section className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#111921]">
          <div className="rounded-2xl bg-emerald-500/15 p-4 text-emerald-500">
            <Server className="h-9 w-9" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
            Esta instalación aún no dispone de dispositivos ni esquema generado
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Añade los primeros equipos de red o campo para generar automáticamente el esquema horizontal de comunicaciones de la planta.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  setEditMode(true);
                  setEditingDevice(null);
                  setDeviceModalOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
              >
                <Plus className="h-4 w-4" />
                <span>Crear primer dispositivo aquí</span>
              </button>
            )}
            <Link
              to={`/inventario?installationId=${installationId}`}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Ir al Inventario de la planta</span>
            </Link>
          </div>
        </section>
      ) : (
      /* Lienzo principal React Flow */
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
          nodesDraggable={canEdit}
          nodesConnectable={canEdit}
          edgesReconnectable={canEdit}
          onReconnect={(oldEdge, newConn) => {
            void handleReconnectEdge(oldEdge, newConn);
          }}
          reconnectRadius={24}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          colorMode={theme}
          selectionOnDrag={canEdit && boxSelectMode}
          panOnDrag={!canEdit || !boxSelectMode}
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
            if (!canEdit) return;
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
            if (!canEdit) return;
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
            onClick={() => setMinimapPinned((v) => !v)}
            className={`!rounded-xl !border !border-slate-300 dark:!border-slate-700 dark:!bg-[#111921] ${
              minimapPinned ? 'pspnet-minimap-expanded' : 'pspnet-minimap-compact'
            }`}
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
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          {editMode
            ? 'Modo Edición activo: puedes mover equipos, estirar armarios/barras, arrastrar puntos de línea o usar «Ajustar» y «Auto-ordenar».'
            : 'Modo Visualización limpio (sin puntos de unión). Pulsa «Edición» arriba a la izquierda cuando quieras modificar la topología.'}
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
        onSaved={async (summary) => {
          const wasNew = !editingDevice;
          if (wasNew && diagram && !readOnly) {
            const updated = await diagramRepository.runAutoLayout(diagram.id, {
              viewMode: activeViewMode,
              preserveManualHandles: true,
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
              void reactFlow.fitView({ padding: 0.12, duration: 320 });
            }, 80);
          }
          setFeedback(
            summary ??
              (editingDevice
                ? 'Dispositivo actualizado simultáneamente en esquema e inventario.'
                : 'Nuevo dispositivo incorporado, auto-ordenado y ajustado en el esquema.')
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

      <ClusterMembersModal
        open={clusterPopupState !== null}
        clusterDevice={clusterPopupState?.clusterDevice ?? null}
        virtualMembers={clusterPopupState?.virtualMembers}
        readOnly={readOnly}
        onEditMember={(m) => {
          setClusterPopupState(null);
          setEditingDevice(m);
          setDeviceModalOpen(true);
        }}
        onOpenMemberIps={(m) => {
          setClusterPopupState(null);
          setAddressingDevice(m);
        }}
        onClose={() => setClusterPopupState(null)}
        onUncombined={(cnt) =>
          setFeedback(`Descombinados ${cnt} equipos; vuelven a ser individuales.`)
        }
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

      {autoOrderDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Auto-ordenar en horizontal ({activeViewMode === 'with_cabinets' ? 'Vista Con Armarios' : 'Vista Sin Armarios'})
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Se organizará el esquema priorizando la orientación horizontal apaisada (Switch Barra central, equipos próximos a su punto de unión y equipos sin enlace abajo). ¿Qué deseas hacer con los puntos de conexión manuales?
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
                Recalcular puntos óptimos
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearSuggestedOpen}
        title="Quitar todas las sugerencias de conexión"
        description={`Se eliminarán las ${suggestedLinksCount} conexiones en estado «Sugerido». Tus enlaces confirmados se mantendrán intactos y podrás deshacer el cambio.`}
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
            Modo Visualización limpio y Modo Edición completo, disposición horizontal para PDF A4, botón «Ajustar» y agrupación contraída de series.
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
