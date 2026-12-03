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
  Minimize2,
  MousePointerSquareDashed,
  Network as NetworkIcon,
  Pencil,
  Plus,
  Redo2,
  Search,
  Server,
  Sparkles,
  Table2,
  Trash2,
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
  ThemeMode,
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
import {
  computeNetworkFromIpAndPrefix,
  parseIpv4ToInt,
  resolveNetworkColor,
} from '../../domain/ipv4/ipv4Engine';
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
  type SwitchVlanZoneVisual,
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
  pdfDefaultTheme: ThemeMode;
  showTechnicalIds: boolean;
}> = ({
  installationId,
  readOnly,
  hoverDelayMs,
  theme,
  pdfDefaultTheme,
  showTechnicalIds,
}) => {
  const reactFlow = useReactFlow();
  const canvasWrapperRef = useRef<HTMLDivElement | null>(null);

  const [editMode, setEditMode] = useState(false);
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [boxSelectMode, setBoxSelectMode] = useState(false);
  const [minimapPinned, setMinimapPinned] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfChoiceMenuOpen, setPdfChoiceMenuOpen] = useState(false);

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
  const [snapAdjustDialogOpen, setSnapAdjustDialogOpen] = useState(false);
  const [confirmClearSuggestedOpen, setConfirmClearSuggestedOpen] =
    useState(false);

  // Eliminación directa de dispositivos desde el esquema en Modo Edición
  const [deviceToDeleteFromDiagram, setDeviceToDeleteFromDiagram] =
    useState<Device | null>(null);

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);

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
  }, [installationId, reactFlow, readOnly]);

  useEffect(() => {
    if (liveDiagram) {
      setDiagram({
        ...liveDiagram,
        viewMode: liveDiagram.viewMode ?? 'with_cabinets',
        autoAdjustRouting: liveDiagram.autoAdjustRouting ?? true,
        nodeLayoutsNoCabinets: liveDiagram.nodeLayoutsNoCabinets ?? {},
        layerFlags: {
          ...liveDiagram.layerFlags,
          simpleMode: liveDiagram.layerFlags.simpleMode ?? false,
          showDeviceNames: liveDiagram.layerFlags.showDeviceNames ?? true,
          showDeviceIps: liveDiagram.layerFlags.showDeviceIps ?? true,
          showLineLabels: liveDiagram.layerFlags.showLineLabels ?? true,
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
  const isSimpleMode = diagram?.layerFlags.simpleMode ?? false;
  const showDeviceNames = diagram?.layerFlags.showDeviceNames ?? true;
  const showDeviceIps = diagram?.layerFlags.showDeviceIps ?? true;
  const showLineLabels = diagram?.layerFlags.showLineLabels ?? true;
  const showUnconnectedDevices =
    diagram?.layerFlags.showUnconnectedDevices ?? true;
  const canEdit = editMode && !readOnly;

  // Cada vez que el usuario activa/desactiva un check de capas o el modo Simple, auto-ajustar y reordenar limpiamente!
  const handleToggleLayerWithAutoAdjust = async (
    patch: Partial<Diagram['layerFlags']>,
    switchMode?: DiagramCabinetViewMode
  ) => {
    if (!diagram) return;
    await diagramRepository.updateLayerFlags(diagram.id, patch);
    const targetMode = switchMode ?? activeViewMode;
    if (switchMode && switchMode !== activeViewMode) {
      await diagramRepository.setViewMode(diagram.id, switchMode);
    }
    if (!readOnly && devices.length > 0) {
      await diagramRepository.runAutoLayout(diagram.id, {
        viewMode: targetMode,
        preserveManualHandles: true,
      });
      setTimeout(() => {
        void reactFlow.fitView({ padding: 0.12, duration: 280 });
      }, 60);
    }
  };

  // Botón directo de vista «Simple»: solo iconos y líneas de unión, sin nombres, sin IPs ni textos en líneas
  const handleToggleSimpleMode = async () => {
    if (!diagram) return;
    const nextSimple = !isSimpleMode;
    if (nextSimple) {
      await handleToggleLayerWithAutoAdjust({
        simpleMode: true,
        showDeviceNames: false,
        showDeviceIps: false,
        showLineLabels: false,
        showInterfaces: false,
      });
      setFeedback('Esquema Simple activado (solo iconos y líneas de unión).');
    } else {
      await handleToggleLayerWithAutoAdjust({
        simpleMode: false,
        showDeviceNames: true,
        showDeviceIps: true,
        showLineLabels: true,
        showInterfaces: true,
      });
      setFeedback('Vista detallada restaurada y auto-ajustada.');
    }
  };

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
        [{ entityId, entityKind, width, height, manualSize: true }],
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

  const handleRequestDeleteDeviceFromDiagram = useCallback(
    (devId: string) => {
      if (!canEdit) return;
      const found = devices.find((d) => d.id === devId);
      if (found) {
        setDeviceToDeleteFromDiagram(found);
      }
    },
    [canEdit, devices]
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
      { hubId: string; role: string; groupId?: string; members: Device[] }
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

    const autoRepresentativeMap = new Map<string, Device[]>();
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
            name: `${getRoleDisplayLabel(dev.role, appSettings?.roleCustomLabels, appSettings?.customDeviceTypes)}s`,
          },
          virtualMembers: autoMembers,
        });
      } else {
        setClusterPopupState({ clusterDevice: dev });
      }
    },
    [
      appSettings?.customDeviceTypes,
      appSettings?.roleCustomLabels,
      autoClusterInfo.autoRepresentativeMap,
      devices,
    ]
  );

  // Construcción del grafo (incluyendo Switch Multi-VLAN bicolor/multicolor y líneas limpias en combinados)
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
    const customDeviceTypes = appSettings?.customDeviceTypes;
    const clusterBoxColorHex = appSettings?.clusterBoxColorHex ?? '#f59e0b';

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
      if (dev.clusterParentId) continue;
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

    // Indexar IPs y subredes CIDR por dispositivo para calcular zonas multi-VLAN en Switches!
    const ipsByDevice = new Map<string, DeviceNodeData['ipLines']>();
    const subnetsByDevice = new Map<
      string,
      Array<{
        subnetKey: string;
        vlanTitle: string;
        ipDisplay: string;
        colorHex: string;
      }>
    >();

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

      const ipInt = parseIpv4ToInt(ip.address);
      const calcCidr =
        assocNet?.cidr ??
        (ipInt !== null
          ? computeNetworkFromIpAndPrefix(ipInt, ip.prefixLength).canonicalCidr
          : ip.address);
      const vlanNum = ip.vlanId ?? assocNet?.vlanId;
      const vlanTitle = assocNet
        ? `${vlanNum ? `VLAN ${vlanNum} ` : ''}${assocNet.name} (${assocNet.cidr})`
        : `${vlanNum ? `VLAN ${vlanNum} · ` : ''}${calcCidr}`;

      const subList = subnetsByDevice.get(ip.deviceId) ?? [];
      if (!subList.some((s) => s.subnetKey === calcCidr)) {
        subList.push({
          subnetKey: calcCidr,
          vlanTitle,
          ipDisplay: `${ip.address}/${ip.prefixLength}`,
          colorHex,
        });
        subnetsByDevice.set(ip.deviceId, subList);
      }
    }

    // Construir zonas Multi-VLAN para Switches que tengan 2 o más subredes/VLANs distintas!
    const switchZonesMap = new Map<
      string,
      Array<SwitchVlanZoneVisual & { slotRange: [number, number] }>
    >();

    for (const dev of visibleDevices) {
      if (dev.role !== 'switch') continue;
      const subs = subnetsByDevice.get(dev.id) ?? [];
      if (subs.length >= 2) {
        const nZones = Math.min(3, subs.length);
        const zones = subs.slice(0, nZones).map((s, idx) => {
          let slotRange: [number, number] = [0, 6];
          if (nZones === 2) {
            slotRange = idx === 0 ? [0, 3] : [4, 6];
          } else if (nZones === 3) {
            slotRange = idx === 0 ? [0, 1] : idx === 1 ? [2, 4] : [5, 6];
          }
          return {
            zoneKey: s.subnetKey,
            vlanTitle: s.vlanTitle,
            switchIpDisplay: s.ipDisplay,
            colorHex: s.colorHex,
            slotRange,
          };
        });
        switchZonesMap.set(dev.id, zones);
      }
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
      const width = grp.collapsed ? 280 : saved?.width ?? 480;
      const height = grp.collapsed ? 82 : saved?.height ?? 310;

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

    const visibleRootDeviceIds = new Set<string>();
    const pureIconOnly = !showDeviceNames && !showDeviceIps;

    for (const [devId, position] of tempPositions.entries()) {
      const dev = visibleDevMap.get(devId)!;
      visibleRootDeviceIds.add(dev.id);

      const saved = activeLayoutMap[dev.id];
      const deg = rootDegreeMap.get(dev.id) ?? 0;
      const swZones = switchZonesMap.get(dev.id);
      const isSwitchBus =
        dev.role === 'switch' && (deg >= 2 || Boolean(swZones && swZones.length >= 2));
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

      const defaultSwW = swZones && swZones.length >= 2 ? 560 : 480;
      const estWidth = pureIconOnly && !isSwitchBus
        ? 64
        : saved?.width ?? (isSwitchBus ? defaultSwW : 245);
      const estHeight = pureIconOnly && !isSwitchBus
        ? 64
        : saved?.height ?? (isSwitchBus ? 88 : 144 + childrenList.length * 74);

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
              roleTextColors,
              customDeviceTypes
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
          ? `${getRoleDisplayLabel(dev.role, roleCustomLabels, customDeviceTypes)}s`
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
          roleTextColors,
          customDeviceTypes
        ),
        roleDefaultIcons: roleIcons,
        roleCustomLabels,
        customDeviceTypes,
        clusterBoxColorHex,
        groupName:
          activeViewMode === 'with_cabinets' && dev.groupId
            ? groupMap.get(dev.groupId)?.name
            : undefined,
        natFirewallName: natFwName,
        isVirtual: dev.isVirtual,
        isSwitchBus,
        switchVlanZones: swZones,
        isClusterBox,
        clusteredCount,
        customWidth: saved?.width,
        editMode: canEdit,
        showDeviceNames,
        showDeviceIps,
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
        onDeleteFromDiagram: handleRequestDeleteDeviceFromDiagram,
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

    // 4. Construir aristas (con asociación automática a la zona VLAN del Switch y LÍNEA LIMPIA sin "6 eq." en elementos combinados!)
    interface RawEdgeSpec {
      conn: Connection;
      sourceRootId: string;
      targetRootId: string;
      fixedSourceHandle?: string;
      fixedTargetHandle?: string;
      preferredSourceSlotRange?: [number, number];
      preferredTargetSlotRange?: [number, number];
      matchedVlanColor?: string;
      isClusterEdge: boolean;
    }

    const rawSpecs: RawEdgeSpec[] = [];
    const seenRootPairsForClusters = new Set<string>();

    // Helper para averiguar a qué zona VLAN de un Switch multi-VLAN pertenece un dispositivo conectado
    const matchDeviceToSwitchZone = (
      switchId: string,
      peerDeviceId: string,
      peerRootId: string
    ): { slotRange: [number, number]; colorHex: string } | undefined => {
      const zones = switchZonesMap.get(switchId);
      if (!zones || zones.length < 2) return undefined;

      const peerSubs = [
        ...(subnetsByDevice.get(peerDeviceId) ?? []),
        ...(peerRootId !== peerDeviceId
          ? subnetsByDevice.get(peerRootId) ?? []
          : []),
      ];
      for (const ps of peerSubs) {
        const found = zones.find((z) => z.zoneKey === ps.subnetKey);
        if (found) {
          return { slotRange: found.slotRange, colorHex: found.colorHex };
        }
      }
      return undefined;
    };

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

      // Asociación automática al tramo de color VLAN del Switch cuando el Switch tiene múltiples VLANs!
      const srcZoneMatch = matchDeviceToSwitchZone(
        sourceRootId,
        conn.targetDeviceId,
        targetRootId
      );
      const tgtZoneMatch = matchDeviceToSwitchZone(
        targetRootId,
        conn.sourceDeviceId,
        sourceRootId
      );

      let preferredPeerHandleForChildSrc: string | undefined;
      let preferredPeerHandleForChildTgt: string | undefined;
      if (
        !srcZoneMatch &&
        childTargetHandle?.includes('-left-') &&
        tgtBox &&
        srcBox &&
        srcBox.y < tgtBox.y
      ) {
        preferredPeerHandleForChildSrc = 'perim-out-bottom-0';
      } else if (
        !tgtZoneMatch &&
        childSourceHandle?.includes('-left-') &&
        srcBox &&
        tgtBox &&
        tgtBox.y < srcBox.y
      ) {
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
        preferredSourceSlotRange: srcZoneMatch?.slotRange,
        preferredTargetSlotRange: tgtZoneMatch?.slotRange,
        matchedVlanColor: srcZoneMatch?.colorHex ?? tgtZoneMatch?.colorHex,
        isClusterEdge,
      });
    }

    const distributedMap = chooseDistributedHandlesForEdges({
      edges: rawSpecs.map((s) => ({
        id: s.conn.id,
        sourceId: s.sourceRootId,
        targetId: s.targetRootId,
        fixedSourceHandle: s.fixedSourceHandle,
        fixedTargetHandle: s.fixedTargetHandle,
        preferredSourceSlotRange: s.preferredSourceSlotRange,
        preferredTargetSlotRange: s.preferredTargetSlotRange,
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
        (srcDev ? isNonNetworkElementRole(srcDev.role as never) : false) ||
        (tgtDev ? isNonNetworkElementRole(tgtDev.role as never) : false);

      const srcIface = conn.sourceInterfaceId
        ? ifaceMap.get(conn.sourceInterfaceId)
        : undefined;
      const tgtIface = conn.targetInterfaceId
        ? ifaceMap.get(conn.targetInterfaceId)
        : undefined;

      // En líneas de elementos combinados NO poner "6 eq." ni ningún contador para que la línea quede limpia!
      const cleanedLabel =
        spec.isClusterEdge || (conn.label && /^\d+\s*eq\.?$/i.test(conn.label.trim()))
          ? undefined
          : conn.label;

      const edgeData: TopologyEdgeData = {
        connectionId: conn.id,
        sourcePortLabel: spec.isClusterEdge ? undefined : conn.sourcePortLabel,
        targetPortLabel: spec.isClusterEdge ? undefined : conn.targetPortLabel,
        sourcePortState: srcIface?.validationState,
        targetPortState: tgtIface?.validationState,
        protocolLabel: conn.protocolLabel,
        label: cleanedLabel,
        isNatLink: conn.isNatLink,
        isNonNetworkElementLink,
        segmentColorOverride: spec.matchedVlanColor,
        routeLaneOffset: routing?.routeLaneOffset ?? 0,
        obstacles: obstaclesForEdge,
        mediumType: conn.mediumType,
        validationState: conn.validationState,
        showInterfaces: diagram.layerFlags.showInterfaces,
        showLineLabels,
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
    showDeviceNames,
    showDeviceIps,
    showLineLabels,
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
    handleRequestDeleteDeviceFromDiagram,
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
          'Ese punto de unión ya está ocupado por otra conexión. Elige un punto libre para evitar solapamientos.'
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

  // Botón «Ajustar»: si hay armarios visibles, pregunta primero si desea ajustar y ceñir también los armarios!
  const handleClickSnapAlignButton = () => {
    if (!canEdit || !diagram) return;
    if (activeViewMode === 'with_cabinets' && hasCabinetsAvailable) {
      setSnapAdjustDialogOpen(true);
    } else {
      void executeSnapAlign(false);
    }
  };

  const executeSnapAlign = async (adjustCabinetsToo: boolean) => {
    setSnapAdjustDialogOpen(false);
    if (!canEdit || !diagram) return;
    const updated = await diagramRepository.runSnapAlignAdjustment(
      diagram.id,
      activeViewMode,
      adjustCabinetsToo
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
      adjustCabinetsToo
        ? 'Dispositivos alineados y armarios ceñidos a su contenido y posición.'
        : 'Dispositivos alineados conservando el tamaño actual de los armarios.'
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

  const handleExportSinglePagePdf = async (chosenPdfTheme: ThemeMode) => {
    setPdfChoiceMenuOpen(false);
    if (!canvasWrapperRef.current || !installation) return;
    const wasEdit = editMode;
    setExportingPdf(true);
    if (wasEdit) {
      setEditMode(false);
    }
    try {
      await reactFlow.fitView({ padding: 0.1, duration: 0 });
      await new Promise((r) => setTimeout(r, 150));
      await exportDiagramSinglePageLandscapePdf({
        canvasContainerEl: canvasWrapperRef.current,
        installation,
        viewModeLabel: isSimpleMode
          ? 'Simple'
          : activeViewMode === 'with_cabinets'
            ? 'Con Armarios'
            : 'Sin Armarios',
        visibleDevicesCount: devices.filter((d) => !d.isHidden).length,
        visibleLinksCount: edges.length,
        pdfTheme: chosenPdfTheme,
      });
      setFeedback(
        `PDF descargado en modo ${chosenPdfTheme === 'light' ? 'Claro profesional' : 'Oscuro'} (1 pág. A4 horizontal).`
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
    if (!readOnly && devices.length > 0) {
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

  // Atajos de teclado en Modo Edición (incluyendo tecla Supr/Delete para borrar el dispositivo seleccionado!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (canEdit && (e.key === 'Delete' || e.key === 'Backspace')) {
        const selectedDevNode = nodes.find(
          (n) => n.selected && n.type === 'deviceNode'
        );
        if (selectedDevNode) {
          e.preventDefault();
          handleRequestDeleteDeviceFromDiagram(selectedDevNode.id);
          return;
        }
      }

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
  }, [
    canEdit,
    clipboard,
    handleCopySelection,
    handlePasteSelection,
    handleRedo,
    handleRequestDeleteDeviceFromDiagram,
    handleUndo,
    nodes,
  ]);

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

  const selectedDeviceNodeForToolbar = canEdit
    ? nodes.find((n) => n.selected && n.type === 'deviceNode')
    : undefined;

  return (
    <div className="space-y-3">
      {/* BARRA PRINCIPAL: VISUALIZACIÓN / EDICIÓN + VISTAS (CON ARMARIOS / SIN ARMARIOS / SIMPLE) + PDF CLARO/OSCURO */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex flex-wrap items-center gap-2">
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

          {/* Conmutador de tipo de esquema: Con armarios / Sin armarios / Simple */}
          <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              disabled={!hasCabinetsAvailable}
              title={
                hasCabinetsAvailable
                  ? 'Ver esquema con armarios'
                  : 'Esta instalación no dispone de armarios'
              }
              onClick={() => {
                if (hasCabinetsAvailable) {
                  void handleSwitchViewMode('with_cabinets');
                }
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                !hasCabinetsAvailable
                  ? 'cursor-not-allowed bg-slate-300/60 text-slate-400 opacity-50 dark:bg-slate-950/80 dark:text-slate-600'
                  : activeViewMode === 'with_cabinets' && !isSimpleMode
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
              onClick={() => {
                if (isSimpleMode) {
                  void handleToggleLayerWithAutoAdjust(
                    {
                      simpleMode: false,
                      showDeviceNames: true,
                      showDeviceIps: true,
                      showLineLabels: true,
                      showInterfaces: true,
                    },
                    'without_cabinets'
                  );
                } else {
                  void handleSwitchViewMode('without_cabinets');
                }
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                activeViewMode === 'without_cabinets' && !isSimpleMode
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <NetworkIcon className="h-3.5 w-3.5 text-emerald-500" />
              <span>Sin armarios</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleSimpleMode()}
              title="Esquema Simple: solo iconos y líneas de unión (puedes activar/desactivar elementos con los checks inferiores)"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                isSimpleMode
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Simple</span>
            </button>
          </div>
        </div>

        {/* Buscador */}
        <div className="relative min-w-[185px] flex-1 sm:max-w-xs">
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

        {/* Tabla + Exportación PDF con opción Modo Claro profesional / Modo Oscuro */}
        <div className="relative flex flex-wrap items-center gap-1.5">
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
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>Tabla</span>
            </button>
          )}

          <div className="inline-flex rounded-xl bg-sky-600 text-white shadow-sm">
            <button
              type="button"
              disabled={exportingPdf || devices.length === 0}
              onClick={() => void handleExportSinglePagePdf(pdfDefaultTheme)}
              title={`Descargar PDF 1 pág. (${pdfDefaultTheme === 'light' ? 'Modo Claro por defecto' : 'Modo Oscuro por defecto'})`}
              className="inline-flex items-center gap-1 rounded-l-xl px-3 py-1.5 text-xs font-bold hover:bg-sky-500 disabled:opacity-50"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>
                {exportingPdf
                  ? 'Generando…'
                  : `PDF (${pdfDefaultTheme === 'light' ? 'Claro' : 'Oscuro'})`}
              </span>
            </button>
            <button
              type="button"
              disabled={exportingPdf || devices.length === 0}
              onClick={() => setPdfChoiceMenuOpen((v) => !v)}
              title="Elegir fondo Claro profesional u Oscuro para el PDF"
              className="rounded-r-xl border-l border-sky-400/40 px-2 py-1.5 text-xs font-bold hover:bg-sky-500"
            >
              ▾
            </button>
          </div>

          {pdfChoiceMenuOpen && (
            <div className="absolute top-10 right-0 z-40 w-56 rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-xl dark:border-slate-700 dark:bg-[#131d27]">
              <button
                type="button"
                onClick={() => void handleExportSinglePagePdf('light')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-semibold text-slate-800 hover:bg-sky-500/15 dark:text-slate-100"
              >
                <span>PDF Fondo Claro profesional</span>
                {pdfDefaultTheme === 'light' && (
                  <span className="text-[10px] text-emerald-500">Por defecto</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleExportSinglePagePdf('dark')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-semibold text-slate-800 hover:bg-sky-500/15 dark:text-slate-100"
              >
                <span>PDF Fondo Oscuro</span>
                {pdfDefaultTheme === 'dark' && (
                  <span className="text-[10px] text-emerald-500">Por defecto</span>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* BARRA EXCLUSIVA DEL MODO EDICIÓN */}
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
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 font-semibold text-sky-800 dark:text-sky-200"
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

            {selectedDeviceNodeForToolbar && (
              <button
                type="button"
                onClick={() =>
                  handleRequestDeleteDeviceFromDiagram(
                    selectedDeviceNodeForToolbar.id
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-2.5 py-1.5 font-bold text-white hover:bg-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Eliminar seleccionado</span>
              </button>
            )}

            <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />

            <button
              type="button"
              disabled={devices.length === 0}
              onClick={handleClickSnapAlignButton}
              title="Cuadra dispositivos (y pregunta si deseas ceñir también los armarios)"
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500"
            >
              <AlignCenterHorizontal className="h-3.5 w-3.5" />
              <span>Ajustar</span>
            </button>

            <button
              type="button"
              disabled={devices.length === 0}
              onClick={() => setAutoOrderDialogOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Auto-ordenar</span>
            </button>

            <button
              type="button"
              disabled={devices.length < 2}
              onClick={() => void handleGenerateAutoConnections()}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 font-semibold text-amber-900 dark:text-amber-200"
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

      {/* SUB-BARRA DE CHECKS DE ELEMENTOS VISIBLES (CADA CHECK AUTO-ORDENA Y AJUSTA AL MARCARSE O QUITARSE!) */}
      {diagram && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-[#111921]/80">
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              Ver en esquema:
            </span>

            {hasCabinetsAvailable && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={activeViewMode === 'with_cabinets'}
                  onChange={(e) =>
                    void handleSwitchViewMode(
                      e.target.checked ? 'with_cabinets' : 'without_cabinets'
                    )
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
                />
                <span>Armarios</span>
              </label>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showDeviceNames}
                onChange={(e) =>
                  void handleToggleLayerWithAutoAdjust({
                    showDeviceNames: e.target.checked,
                    simpleMode:
                      !e.target.checked && !showDeviceIps && !showLineLabels,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Nombres</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showDeviceIps}
                onChange={(e) =>
                  void handleToggleLayerWithAutoAdjust({
                    showDeviceIps: e.target.checked,
                    simpleMode:
                      !showDeviceNames && !e.target.checked && !showLineLabels,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>IPs</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={diagram.layerFlags.showInterfaces && showLineLabels}
                onChange={(e) =>
                  void handleToggleLayerWithAutoAdjust({
                    showInterfaces: e.target.checked,
                    showLineLabels: e.target.checked,
                    simpleMode:
                      !showDeviceNames && !showDeviceIps && !e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>ETH / Texto en líneas</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={diagram.layerFlags.showVlans}
                onChange={(e) =>
                  void handleToggleLayerWithAutoAdjust({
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
                checked={diagram.layerFlags.showNatIps}
                onChange={(e) =>
                  void handleToggleLayerWithAutoAdjust({
                    showNatIps: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>NAT</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={diagram.layerFlags.showSuggestedLinks}
                onChange={(e) =>
                  void handleToggleLayerWithAutoAdjust({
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
                  void handleToggleLayerWithAutoAdjust({
                    showUnconnectedDevices: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Sin conexión</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            {hiddenCount > 0 && canEdit && (
              <button
                type="button"
                onClick={() => void handleRestoreAllHidden()}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300"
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
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              <span>Ir al Inventario de la planta</span>
            </Link>
          </div>
        </section>
      ) : (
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
                const memberNodes = nodes.filter((n) =>
                  tracker.memberIds.has(n.id)
                );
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
                minimapPinned
                  ? 'pspnet-minimap-expanded'
                  : 'pspnet-minimap-compact'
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

      {/* Diálogo al pulsar «Ajustar» preguntando si desea ajustar también los armarios ceñidos */}
      {snapAdjustDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Ajustar alineación del esquema
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              ¿Quieres ajustar también los recuadros de los armarios para que queden más ceñidos a los dispositivos que albergan y según su posición actual?
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setSnapAdjustDialogOpen(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void executeSnapAlign(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-800 dark:border-slate-700 dark:text-slate-200"
              >
                No, sólo alinear dispositivos
              </button>
              <button
                type="button"
                onClick={() => void executeSnapAlign(true)}
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Sí, ajustar y ceñir armarios
              </button>
            </div>
          </div>
        </div>
      )}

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
              Se organizará el esquema en horizontal apaisado. ¿Qué deseas hacer con los puntos de conexión manuales?
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setAutoOrderDialogOpen(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleRunAutoOrderChoice(true)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300"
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

      {/* Diálogo para eliminar un dispositivo seleccionado directamente desde el esquema en Modo Edición */}
      {deviceToDeleteFromDiagram && (
        <ConfirmDialog
          open
          requireChallengeCode
          title={`Eliminar «${deviceToDeleteFromDiagram.name}» desde el esquema`}
          description={`Se eliminará «${deviceToDeleteFromDiagram.name}» del esquema y del inventario junto con sus enlaces e IPs (podrás recuperarlo desde Deshacer o Administración).`}
          confirmLabel="Sí, eliminar dispositivo"
          onConfirm={async () => {
            const target = deviceToDeleteFromDiagram;
            setDeviceToDeleteFromDiagram(null);
            await deviceRepository.deleteCascade(target.id, {
              deleteClusterMembers: false,
            });
            setFeedback(`Dispositivo «${target.name}» eliminado.`);
          }}
          onCancel={() => setDeviceToDeleteFromDiagram(null)}
        />
      )}

      <ConfirmDialog
        open={confirmClearSuggestedOpen}
        title="Quitar todas las sugerencias de conexión"
        description={`Se eliminarán las ${suggestedLinksCount} conexiones en estado «Sugerido».`}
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
            Vistas Con armarios, Sin armarios y Simple, Switch multicolor por VLAN y exportación PDF Claro / Oscuro.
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
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-[#111921] dark:text-white"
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
            pdfDefaultTheme={settings?.pdfDefaultTheme ?? 'light'}
            showTechnicalIds={Boolean(settings?.showTechnicalIds)}
          />
        </ReactFlowProvider>
      )}
    </div>
  );
};
