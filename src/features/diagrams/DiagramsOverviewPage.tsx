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
  AlertTriangle,
  AlignCenterHorizontal,
  Box,
  Cable,
  ClipboardPaste,
  Copy,
  CheckCircle2,
  Eraser,
  Link2,
  Eye,
  FileDown,
  FolderTree,
  LayoutGrid,
  Lock,
  LockOpen,
  Minimize2,
  MousePointerSquareDashed,
  Network as NetworkIcon,
  Pencil,
  Plus,
  Redo2,
  Search,
  Server,
  Shapes,
  Sparkles,
  Table2,
  Trash2,
  Undo2,
  Wind,
  X,
} from 'lucide-react';
import { isNonNetworkElementRole } from '../../domain/models/catalogs';
import type {
  BusSegmentVisual,
  CabinetVisualStyleOverride,
  Connection,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  DiagramLayerFlags,
  EdgeLayoutEntry,
  FreeRealisticLinkVisual,
  FreeRealisticNodeVisual,
  Group,
  IpAddress,
  NodeLayoutEntry,
  ThemeMode,
} from '../../domain/models/entities';
import {
  chooseDistributedHandlesForEdges,
  computeFallbackNodePosition,
  createUndoRedoState,
  getSlotRangeForVlanZone,
  isHandleCompatibleWithVlanSlotRange,
  pushUndoSnapshot,
  resolveRootHostDeviceId,
  stepRedo,
  stepUndo,
  type ObstacleBox,
  type PerimeterSide,
  type UndoRedoState,
} from '../../domain/topology/topologyEngine';
import {
  computeNetworkFromIpAndPrefix,
  parseIpv4ToInt,
  resolveNetworkColor,
  sortByCorporateTechnicalIpv4Priority,
} from '../../domain/ipv4/ipv4Engine';
import { normalizeForSearch } from '../../utils/sanitize';
import { db } from '../../storage/db';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { connectionRepository } from '../../storage/repositories/connectionRepository';
import {
  buildSharedDiagramVirtualKey,
  diagramRepository,
  getDiagramModeEdgeLayouts,
  getDiagramModeLayerFlags,
  getDiagramModeNodeLayouts,
  type DiagramClipboardPayload,
} from '../../storage/repositories/diagramRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { resolveTechLogoPreviewSpec } from '../../components/ui/TechnologistLogoIcons';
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
  FreeRealisticNode,
  GroupContainerNode,
  PlantContainerFrameNode,
  VlanBusNode,
  type DeviceNodeData,
  type EmbeddedChildDeviceItem,
  type FreeRealisticNodeData,
  type GroupNodeData,
  type PlantFrameNodeData,
  type PortHandleItem,
  type SwitchVlanZoneVisual,
  type VlanBusNodeData,
} from './TopologyNodes';
import {
  DiagramRealisticIconsModal,
  type ParkClusterRealisticItem,
} from './DiagramRealisticIconsModal';
import { FreeLinkStyleModal } from './FreeLinkStyleModal';
import { CabinetStyleModal } from './CabinetStyleModal';
import {
  buildSharedIpConflictGroups,
  SharedIpConflictsModal,
} from './SharedIpConflictsModal';
import {
  PortLabeledEdge,
  type DraggableEdgeLabelSlot,
  type TopologyEdgeData,
} from './TopologyEdges';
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
  plantFrameNode: PlantContainerFrameNode,
  vlanBusNode: VlanBusNode,
  freeRealisticNode: FreeRealisticNode,
};

const EDGE_TYPES = {
  portEdge: PortLabeledEdge,
};

interface DiagramVisualSnapshot {
  nodeLayouts: Record<string, NodeLayoutEntry>;
  nodeLayoutsNoCabinets: Record<string, NodeLayoutEntry>;
  nodeLayoutsSimple: Record<string, NodeLayoutEntry>;
  edgeLayouts: Record<string, EdgeLayoutEntry>;
  edgeLayoutsNoCabinets: Record<string, EdgeLayoutEntry>;
  edgeLayoutsSimple: Record<string, EdgeLayoutEntry>;
  busSegments: BusSegmentVisual[];
  freeRealisticNodes?: FreeRealisticNodeVisual[];
  freeRealisticLinks?: FreeRealisticLinkVisual[];
  clusterRealisticIcons?: Record<string, string>;
  cabinetStyles?: Record<string, CabinetVisualStyleOverride>;
}

function extractChildDeviceIdFromHandle(
  handleId: string | null | undefined
): string | undefined {
  if (!handleId) return undefined;
  const m = /^child-(?:in|out)-(?:top|bottom|left|right)-(.+)$/.exec(handleId);
  return m ? m[1] : undefined;
}

function extractSnapshot(d: Diagram): DiagramVisualSnapshot {
  return {
    nodeLayouts: d.nodeLayouts ?? {},
    nodeLayoutsNoCabinets: d.nodeLayoutsNoCabinets ?? {},
    nodeLayoutsSimple: d.nodeLayoutsSimple ?? {},
    edgeLayouts: d.edgeLayouts ?? {},
    edgeLayoutsNoCabinets: d.edgeLayoutsNoCabinets ?? {},
    edgeLayoutsSimple: d.edgeLayoutsSimple ?? {},
    busSegments: d.busSegments ?? [],
    freeRealisticNodes: d.freeRealisticNodes ?? [],
    freeRealisticLinks: d.freeRealisticLinks ?? [],
    clusterRealisticIcons: d.clusterRealisticIcons ?? {},
    cabinetStyles: d.cabinetStyles ?? {},
  };
}

const AUTO_CLUSTER_THRESHOLD = 4;

const TopologyCanvasInner: React.FC<{
  installationId: string;
  focusDeviceId?: string;
  onFocusDeviceConsumed?: () => void;
  readOnly: boolean;
  hoverDelayMs: number;
  theme: 'dark' | 'light';
  pdfDefaultTheme: ThemeMode;
  showTechnicalIds: boolean;
}> = ({
  installationId,
  focusDeviceId,
  onFocusDeviceConsumed,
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

  // Control local para cerrar con X el aviso de dispositivos sin configurar en modo bloqueado
  const [dismissedLockedBannerModes, setDismissedLockedBannerModes] = useState<
    Partial<Record<DiagramCabinetViewMode, boolean>>
  >({});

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
  const [realisticManagerOpen, setRealisticManagerOpen] = useState(false);
  const [editingFreeLink, setEditingFreeLink] =
    useState<FreeRealisticLinkVisual | null>(null);
  const [editingCabinetGroup, setEditingCabinetGroup] =
    useState<Group | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const isReconnectingEdgeRef = useRef<boolean>(false);
  const suppressEdgeClickUntilRef = useRef<number>(0);
  const canvasPointerDownPosRef = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const [hoveredDevice, setHoveredDevice] = useState<Device | null>(null);

  const groupDragStartRef = useRef<{
    groupId: string;
    lastX: number;
    lastY: number;
    memberIds: Set<string>;
  } | null>(null);

  const [isInterconnectedView, setIsInterconnectedView] =
    useState<boolean>(false);
  const [enabledSharedPlantIds, setEnabledSharedPlantIds] = useState<string[]>(
    []
  );
  const [sharedPlantsMenuOpen, setSharedPlantsMenuOpen] =
    useState<boolean>(false);
  const [dismissedSharedIpAlert, setDismissedSharedIpAlert] =
    useState<boolean>(false);
  const [sharedIpModalOpen, setSharedIpModalOpen] = useState<boolean>(false);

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

  const interconnectedClusterIds = useLiveQuery(
    async (): Promise<string[]> =>
      connectionRepository.getInterconnectedClusterInstallationIds(
        installationId
      ),
    [installationId],
    [installationId]
  );

  useEffect(() => {
    setEnabledSharedPlantIds(interconnectedClusterIds);
    if (interconnectedClusterIds.length <= 1 && isInterconnectedView) {
      setIsInterconnectedView(false);
    }
  }, [interconnectedClusterIds, isInterconnectedView]);

  const activePlantIds = useMemo(() => {
    if (!isInterconnectedView || interconnectedClusterIds.length <= 1) {
      return [installationId];
    }
    const valid = enabledSharedPlantIds.filter((id) =>
      interconnectedClusterIds.includes(id)
    );
    if (!valid.includes(installationId)) valid.unshift(installationId);
    return valid.length >= 2 ? valid : interconnectedClusterIds;
  }, [
    enabledSharedPlantIds,
    installationId,
    interconnectedClusterIds,
    isInterconnectedView,
  ]);

  const activeDiagramLookupKey = useMemo(
    () =>
      isInterconnectedView && activePlantIds.length > 1
        ? buildSharedDiagramVirtualKey(activePlantIds)
        : installationId,
    [activePlantIds, installationId, isInterconnectedView]
  );

  const liveDiagram = useLiveQuery(
    () =>
      db.diagrams
        .where('installationId')
        .equals(activeDiagramLookupKey)
        .first(),
    [activeDiagramLookupKey],
    undefined
  );

  const devices = useLiveQuery(
    () => db.devices.where('installationId').anyOf(activePlantIds).toArray(),
    [activePlantIds.join(',')],
    []
  );

  const groups = useLiveQuery(
    () => db.groups.where('installationId').anyOf(activePlantIds).toArray(),
    [activePlantIds.join(',')],
    []
  );

  const interfaces = useLiveQuery(
    () => db.interfaces.where('installationId').anyOf(activePlantIds).toArray(),
    [activePlantIds.join(',')],
    []
  );

  const ipAddresses = useLiveQuery(
    () =>
      db.ipAddresses.where('installationId').anyOf(activePlantIds).toArray(),
    [activePlantIds.join(',')],
    []
  );

  const clusterAllIps = useLiveQuery(
    async (): Promise<IpAddress[]> =>
      interconnectedClusterIds.length > 1
        ? db.ipAddresses
            .where('installationId')
            .anyOf(interconnectedClusterIds)
            .toArray()
        : [],
    [interconnectedClusterIds.join(',')],
    [] as IpAddress[]
  );

  const clusterAllDevices = useLiveQuery(
    async (): Promise<Device[]> =>
      interconnectedClusterIds.length > 1
        ? db.devices
            .where('installationId')
            .anyOf(interconnectedClusterIds)
            .toArray()
        : [],
    [interconnectedClusterIds.join(',')],
    [] as Device[]
  );

  const clusterAllGroups = useLiveQuery(
    async (): Promise<Group[]> =>
      interconnectedClusterIds.length > 1
        ? db.groups
            .where('installationId')
            .anyOf(interconnectedClusterIds)
            .toArray()
        : [],
    [interconnectedClusterIds.join(',')],
    [] as Group[]
  );

  const activePlantIdsKey = activePlantIds.join(',');

  const networks = useLiveQuery(
    () => db.networks.where('installationId').anyOf(activePlantIds).toArray(),
    [activePlantIdsKey],
    []
  );

  const connections = useLiveQuery(
    () =>
      activePlantIds.length > 1
        ? connectionRepository.listForInstallationSet(activePlantIds)
        : connectionRepository.listByInstallation(installationId),
    [activePlantIdsKey, installationId],
    []
  );

  const appSettings = useLiveQuery(() => db.appSettings.get('global'), [], undefined);

  const sharedIpConflictGroups = useMemo(
    () =>
      buildSharedIpConflictGroups({
        interconnectedClusterIds,
        clusterAllIps,
        allDevices: clusterAllDevices,
        allGroups: clusterAllGroups,
        allInstallations,
      }),
    [
      allInstallations,
      clusterAllDevices,
      clusterAllGroups,
      clusterAllIps,
      interconnectedClusterIds,
    ]
  );

  // Vigilancia no bloqueante de IPs duplicadas entre plantas interconectadas (red compartida)
  const crossPlantDuplicateIpSummary = useMemo(() => {
    return sharedIpConflictGroups.map((grp) => {
      const plantNames = Array.from(
        new Set(
          grp.occurrences.map(
            (o) => o.installation?.name ?? o.ip.installationId
          )
        )
      );
      return `${grp.ipAddress} (${plantNames.join(' / ')})`;
    });
  }, [sharedIpConflictGroups]);

  // Solo restablecer modo Visualización al cambiar de instalación base en el selector superior
  useEffect(() => {
    setEditMode(false);
    setDismissedLockedBannerModes({});
  }, [installationId]);

  useEffect(() => {
    let active = true;
    const targetIds = activePlantIdsKey ? activePlantIdsKey.split(',') : [installationId];
    const loaderPromise =
      isInterconnectedView && targetIds.length > 1
        ? diagramRepository.getOrCreateSharedDiagram(targetIds)
        : diagramRepository.getOrCreatePrimaryDiagram(installationId);

    void loaderPromise.then(async (initialD) => {
        if (!active) return;
        let d = initialD;
        if (!readOnly && !d.isSharedDiagram) {
          const allInstDevs = await db.devices
            .where('installationId')
            .equals(installationId)
            .toArray();
          const allInstGrps = await db.groups
            .where('installationId')
            .equals(installationId)
            .toArray();
          const hasCabs = allInstGrps.some((g) => !g.hidden);
          let modeToCheck: DiagramCabinetViewMode = d.viewMode ?? 'with_cabinets';
          if (modeToCheck === 'with_cabinets' && !hasCabs) {
            modeToCheck = 'without_cabinets';
          }
          const isModeLocked = Boolean(d.lockedModes?.[modeToCheck]);

          if (!isModeLocked) {
            const mapToCheck = getDiagramModeNodeLayouts(d, modeToCheck);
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
        }
        if (!active) return;
        setDiagram(d);
        setUndoState(createUndoRedoState(extractSnapshot(d)));
        void reactFlow.setViewport(d.viewport, { duration: 0 });
      });
    return () => {
      active = false;
    };
  }, [activeDiagramLookupKey, activePlantIdsKey, installationId, isInterconnectedView, reactFlow, readOnly]);

  useEffect(() => {
    if (liveDiagram) {
      setDiagram({
        ...liveDiagram,
        viewMode: liveDiagram.viewMode ?? 'with_cabinets',
        autoAdjustRouting: liveDiagram.autoAdjustRouting ?? true,
        nodeLayouts: liveDiagram.nodeLayouts ?? {},
        nodeLayoutsNoCabinets: liveDiagram.nodeLayoutsNoCabinets ?? {},
        nodeLayoutsSimple: liveDiagram.nodeLayoutsSimple ?? {},
        edgeLayouts: liveDiagram.edgeLayouts ?? {},
        edgeLayoutsNoCabinets: liveDiagram.edgeLayoutsNoCabinets ?? {},
        edgeLayoutsSimple: liveDiagram.edgeLayoutsSimple ?? {},
        lockedModes: liveDiagram.lockedModes ?? {},
        unconfiguredInLockedModes: liveDiagram.unconfiguredInLockedModes ?? {},
      });
    }
  }, [liveDiagram]);

  const hasCabinetsAvailable = useMemo(
    () => groups.some((g) => !g.hidden),
    [groups]
  );

  // 3 modos 100% independientes: 'with_cabinets', 'without_cabinets', 'simple'
  const rawSavedMode: DiagramCabinetViewMode =
    diagram?.viewMode ?? 'with_cabinets';
  const activeViewMode: DiagramCabinetViewMode =
    rawSavedMode === 'with_cabinets' && !hasCabinetsAvailable
      ? 'without_cabinets'
      : rawSavedMode;

  const activeModeFlags: DiagramLayerFlags = useMemo(
    () =>
      diagram
        ? getDiagramModeLayerFlags(diagram, activeViewMode)
        : {
            showDeviceNames: true,
            showDeviceIps: true,
            showLineLabels: true,
            showVlans: true,
            showInterfaces: true,
            showSuggestedLinks: true,
            showNatIps: true,
            showUnconnectedDevices: true,
          },
    [activeViewMode, diagram]
  );

  const isCurrentModeLocked = Boolean(diagram?.lockedModes?.[activeViewMode]);
  const lockedUnconfiguredIdsForMode = useMemo(() => {
    if (!isCurrentModeLocked || !diagram) return [];
    const rawIds = diagram.unconfiguredInLockedModes?.[activeViewMode] ?? [];
    const existingIds = new Set(
      devices.filter((d) => !d.isHidden).map((d) => d.id)
    );
    return rawIds.filter((id) => existingIds.has(id));
  }, [activeViewMode, devices, diagram, isCurrentModeLocked]);

  const autoAdjustEnabled = diagram?.autoAdjustRouting ?? true;
  const showDeviceNames = activeModeFlags.showDeviceNames ?? true;
  const showDeviceIps = activeModeFlags.showDeviceIps ?? true;
  const showLineLabels = activeModeFlags.showLineLabels ?? true;
  const showUnconnectedDevices =
    activeModeFlags.showUnconnectedDevices ?? true;

  // Si el modo actual está bloqueado por validación, NO se permite mover nodos ni líneas (pero sí entrar a Edición para desbloquearlo o crear un equipo que irá abajo)
  const canEdit = editMode && !readOnly;
  const canMoveTopology = canEdit && !isCurrentModeLocked;

  // Cada check actualiza ÚNICAMENTE el modo actual (`activeViewMode`), sin cambiar jamás a otro modo ni alterar los otros 2!
  const handleToggleLayerInCurrentMode = async (
    patch: Partial<DiagramLayerFlags>
  ) => {
    if (!diagram) return;
    const upd = await diagramRepository.updateLayerFlags(
      diagram.id,
      patch,
      activeViewMode
    );
    setDiagram(upd);
  };

  const handleToggleModeValidationLock = async () => {
    if (!diagram || readOnly) return;
    const nextLocked = !isCurrentModeLocked;
    const upd = await diagramRepository.setModeValidationLock(
      diagram.id,
      activeViewMode,
      nextLocked
    );
    setDiagram(upd);
    if (nextLocked && editMode) {
      setEditMode(false);
      setBoxSelectMode(false);
      setShowBusAdder(false);
    }
    setDismissedLockedBannerModes((prev) => ({
      ...prev,
      [activeViewMode]: false,
    }));
    setFeedback(
      nextLocked
        ? `Modo «${
            activeViewMode === 'simple'
              ? 'Simple'
              : activeViewMode === 'without_cabinets'
                ? 'Sin armarios'
                : 'Con armarios'
          }» validado y bloqueado frente a movimientos.`
        : 'Validación retirada en este modo: ya puedes volver a mover y configurar elementos.'
    );
  };

  const handleNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => {
      onNodesChangeBase(changes);

      for (const ch of changes) {
        if (
          ch.type === 'position' &&
          ch.dragging &&
          ch.position &&
          (ch.id.startsWith('group::') || ch.id.startsWith('plant::'))
        ) {
          const grpId = ch.id;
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
      entityKind: 'device' | 'group' | 'bus' | 'plant_frame',
      width: number,
      height: number
    ) => {
      if (!canMoveTopology || !diagram) return;
      const updated = await diagramRepository.updateNodePositions(
        diagram.id,
        [{ entityId, entityKind, width, height, manualSize: true }],
        activeViewMode
      );
      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
      );
    },
    [activeViewMode, canMoveTopology, diagram]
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
      if (!canMoveTopology) return;
      const found = devices.find((d) => d.id === devId);
      if (found) {
        setDeviceToDeleteFromDiagram(found);
      }
    },
    [canMoveTopology, devices]
  );

  const handleHideDevice = useCallback(
    async (devId: string) => {
      if (!canMoveTopology) return;
      await deviceRepository.setHidden(devId, true);
      setFeedback('Dispositivo ocultado.');
    },
    [canMoveTopology]
  );

  const handleToggleCollapseGroup = useCallback(
    async (grpId: string) => {
      const grp = groups.find((g) => g.id === grpId);
      if (!grp || readOnly || isCurrentModeLocked) return;
      await groupRepository.update(grpId, { collapsed: !grp.collapsed });
    },
    [groups, isCurrentModeLocked, readOnly]
  );

  const handleHideGroup = useCallback(
    async (grpId: string) => {
      if (!canMoveTopology) return;
      await groupRepository.update(grpId, { hidden: true });
      setFeedback('Armario ocultado sin eliminar sus dispositivos.');
    },
    [canMoveTopology]
  );

  const handleCompactSingleCabinet = useCallback(
    async (grpId: string) => {
      if (!canMoveTopology || !diagram) return;
      const updated = await diagramRepository.compactSingleCabinet(
        diagram.id,
        grpId
      );
      setDiagram(updated);
      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
      );
      setFeedback(
        'Armario ajustado y ceñido centrando proporcionalmente sus dispositivos.'
      );
    },
    [canMoveTopology, diagram]
  );

  const handleOpenCabinetStyle = useCallback(
    (grpId: string) => {
      if (readOnly || isCurrentModeLocked) return;
      const found = groups.find((g) => g.id === grpId);
      if (found) setEditingCabinetGroup(found);
    },
    [groups, isCurrentModeLocked, readOnly]
  );

  const handleRenamePlantFrame = useCallback(
    async (targetInstId: string, nextTitle: string) => {
      if (!diagram || readOnly || isCurrentModeLocked) return;
      const upd = await diagramRepository.renamePlantFrameInDiagram(
        diagram.id,
        targetInstId,
        nextTitle
      );
      setDiagram(upd);
      setFeedback('Título del marco de instalación actualizado.');
    },
    [diagram, isCurrentModeLocked, readOnly]
  );

  const handleOpenPlantFrameStyle = useCallback(
    (targetInstId: string) => {
      if (!diagram || readOnly || isCurrentModeLocked) return;
      const instObj = allInstallations.find((i) => i.id === targetInstId);
      const title =
        diagram.plantFrameLabels?.[targetInstId] ??
        instObj?.name ??
        'Instalación';
      setEditingCabinetGroup({
        id: `plant::${targetInstId}`,
        installationId: targetInstId,
        name: `Marco · ${title}`,
        type: 'other',
        collapsed: false,
        hidden: false,
        sortOrder: 0,
        notes: '',
        createdAt: '',
        updatedAt: '',
      });
    },
    [allInstallations, diagram, isCurrentModeLocked, readOnly]
  );

  const handleCompactPlantFrame = useCallback(
    async (targetInstId: string) => {
      if (!diagram || readOnly || isCurrentModeLocked) return;
      const upd = await diagramRepository.compactPlantFrameInSharedDiagram(
        diagram.id,
        targetInstId,
        activeViewMode
      );
      setDiagram(upd);
      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
      );
      setFeedback(
        'Recuadro de instalación ceñido alrededor de sus dispositivos y armarios.'
      );
    },
    [activeViewMode, diagram, isCurrentModeLocked, readOnly]
  );

  const handleDeleteBus = useCallback(
    async (busId: string) => {
      if (!canMoveTopology || !diagram) return;
      const next = await diagramRepository.removeBusSegment(diagram.id, busId);
      setDiagram(next);
      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(next)) : null
      );
    },
    [canMoveTopology, diagram]
  );

  const handleDeleteFreeNode = useCallback(
    async (freeNodeId: string) => {
      if (!canMoveTopology || !diagram) return;
      const next = await diagramRepository.removeFreeRealisticNode(
        diagram.id,
        freeNodeId
      );
      setDiagram(next);
      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(next)) : null
      );
      setFeedback('Icono realista libre eliminado del esquema.');
    },
    [canMoveTopology, diagram]
  );

  const canEditLinesOrLabels = !readOnly && !isCurrentModeLocked;

  const handleSelectConnection = useCallback(
    (connId: string) => {
      if (readOnly) return;
      if (
        isReconnectingEdgeRef.current ||
        Date.now() < suppressEdgeClickUntilRef.current
      ) {
        return;
      }
      if (isCurrentModeLocked) {
        setFeedback(
          'Este modo de esquema está validado y bloqueado. Quita su bloqueo si deseas editar el estilo de la línea.'
        );
        return;
      }
      if (connId.startsWith('freelink-')) {
        const fl = (diagram?.freeRealisticLinks ?? []).find(
          (x) => x.id === connId
        );
        if (fl) setEditingFreeLink(fl);
        return;
      }
      const found = connections.find((c) => c.id === connId);
      if (found) {
        setEditingConnection(found);
        setDraftConnection(null);
        setConnectionModalOpen(true);
      }
    },
    [connections, diagram, isCurrentModeLocked, readOnly]
  );

  const handleUpdateEdgeLabelPosition = useCallback(
    async (
      connId: string,
      slot: DraggableEdgeLabelSlot,
      ratio: number
    ) => {
      if (!diagram || readOnly || isCurrentModeLocked) return;
      const patch =
        slot === 'source'
          ? { sourcePillPosRatio: ratio }
          : slot === 'target'
            ? { targetPillPosRatio: ratio }
            : { centerLabelPosRatio: ratio };

      const updated = await diagramRepository.updateEdgeVisualStyle(
        diagram.id,
        connId,
        activeViewMode,
        patch
      );
      setDiagram(updated);
      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
      );
    },
    [activeViewMode, diagram, isCurrentModeLocked, readOnly]
  );

  const handleConfirmSuggested = useCallback(
    async (connId: string) => {
      if (readOnly || isCurrentModeLocked) return;
      await connectionRepository.confirmSuggestedConnection(connId);
      setFeedback('Enlace sugerido confirmado manualmente.');
    },
    [isCurrentModeLocked, readOnly]
  );

  // Calcular subredes y zonas Multi-VLAN de Switches en un `useMemo` reutilizable también en `handleReconnectEdge`!
  const multiVlanContext = useMemo(() => {
    const rules = appSettings?.subnetColorRules ?? [];
    const netMap = new Map(networks.map((n) => [n.id, n]));
    const visibleDevs = devices.filter((d) => !d.isHidden);
    const visDevMap = new Map(visibleDevs.map((d) => [d.id, d]));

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

    const ipSubnetById = new Map<
      string,
      { subnetKey: string; colorHex: string; vlanId?: number }
    >();
    for (const ip of ipAddresses) {
      const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
      const colorHex = assocNet
        ? resolveNetworkColor(assocNet.cidr, rules, assocNet.colorOverride)
        : resolveNetworkColor(ip.address, rules);
      const ipInt = parseIpv4ToInt(ip.address);
      const calcCidr =
        assocNet?.cidr ??
        (ipInt !== null
          ? computeNetworkFromIpAndPrefix(ipInt, ip.prefixLength).canonicalCidr
          : ip.address);
      ipSubnetById.set(ip.id, {
        subnetKey: calcCidr,
        colorHex,
        vlanId: ip.vlanId ?? assocNet?.vlanId,
      });
    }

    const switchZonesMap = new Map<
      string,
      Array<
        SwitchVlanZoneVisual & {
          slotRange: [number, number];
          vlanId?: number;
        }
      >
    >();

    for (const [dId, subArr] of subnetsByDevice.entries()) {
      subnetsByDevice.set(
        dId,
        sortByCorporateTechnicalIpv4Priority(subArr, (s) => s.subnetKey)
      );
    }

    for (const dev of visibleDevs) {
      if (dev.role !== 'switch') continue;
      const subs = subnetsByDevice.get(dev.id) ?? [];
      if (subs.length >= 2) {
        const nZones = Math.min(3, subs.length);
        const zones = subs.slice(0, nZones).map((s, idx) => {
          const matchedNet = networks.find((n) => n.cidr === s.subnetKey);
          return {
            zoneKey: s.subnetKey,
            vlanTitle: s.vlanTitle,
            switchIpDisplay: s.ipDisplay,
            colorHex: s.colorHex,
            vlanId: matchedNet?.vlanId,
            slotRange: getSlotRangeForVlanZone(idx, nZones),
          };
        });
        switchZonesMap.set(dev.id, zones);
      }
    }

    const matchDeviceToSwitchZone = (
      switchId: string,
      peerDeviceId: string,
      conn?: Connection,
      alreadyUsedZonesForPair?: Set<string>
    ):
      | {
          zoneKey: string;
          slotRange: [number, number];
          colorHex: string;
          vlanTitle: string;
        }
      | undefined => {
      const zones = switchZonesMap.get(switchId);
      if (!zones || zones.length < 2) return undefined;

      if (conn) {
        for (const ipId of [conn.sourceIpId, conn.targetIpId]) {
          if (!ipId) continue;
          const ipInfo = ipSubnetById.get(ipId);
          if (ipInfo) {
            const byIp = zones.find((z) => z.zoneKey === ipInfo.subnetKey);
            if (byIp) {
              return {
                zoneKey: byIp.zoneKey,
                slotRange: byIp.slotRange,
                colorHex: byIp.colorHex,
                vlanTitle: byIp.vlanTitle,
              };
            }
          }
        }
        if (conn.associatedVlanId !== undefined) {
          const byVlan = zones.find((z) => z.vlanId === conn.associatedVlanId);
          if (byVlan) {
            return {
              zoneKey: byVlan.zoneKey,
              slotRange: byVlan.slotRange,
              colorHex: byVlan.colorHex,
              vlanTitle: byVlan.vlanTitle,
            };
          }
        }
      }

      const peerRootId = resolveRootHostDeviceId(peerDeviceId, visDevMap);
      const peerSubs = [
        ...(subnetsByDevice.get(peerDeviceId) ?? []),
        ...(peerRootId !== peerDeviceId
          ? subnetsByDevice.get(peerRootId) ?? []
          : []),
      ];

      if (alreadyUsedZonesForPair && alreadyUsedZonesForPair.size > 0) {
        for (const ps of peerSubs) {
          const unusedMatch = zones.find(
            (z) =>
              z.zoneKey === ps.subnetKey &&
              !alreadyUsedZonesForPair.has(z.zoneKey)
          );
          if (unusedMatch) {
            return {
              zoneKey: unusedMatch.zoneKey,
              slotRange: unusedMatch.slotRange,
              colorHex: unusedMatch.colorHex,
              vlanTitle: unusedMatch.vlanTitle,
            };
          }
        }
      }

      for (const ps of peerSubs) {
        const found = zones.find((z) => z.zoneKey === ps.subnetKey);
        if (found) {
          return {
            zoneKey: found.zoneKey,
            slotRange: found.slotRange,
            colorHex: found.colorHex,
            vlanTitle: found.vlanTitle,
          };
        }
      }
      return undefined;
    };

    return {
      subnetsByDevice,
      ipSubnetById,
      switchZonesMap,
      matchDeviceToSwitchZone,
    };
  }, [appSettings?.subnetColorRules, devices, ipAddresses, networks]);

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

    const lockedSet = new Set(lockedUnconfiguredIdsForMode);
    const connsByDev = new Map<string, Connection[]>();
    for (const c of connections) {
      if (
        lockedSet.has(c.sourceDeviceId) ||
        lockedSet.has(c.targetDeviceId)
      ) {
        continue;
      }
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
        lockedSet.has(d.id) ||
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
  }, [connections, devices, lockedUnconfiguredIdsForMode]);

  const parkClustersForSimpleModal = useMemo((): ParkClusterRealisticItem[] => {
    const out: ParkClusterRealisticItem[] = [];
    const customIconsMap = diagram?.clusterRealisticIcons ?? {};
    const roleLabels = appSettings?.roleCustomLabels;
    const customTypes = appSettings?.customDeviceTypes;

    for (const d of devices) {
      if (d.isHidden) continue;
      if (d.role === 'device_cluster') {
        const cnt = (autoClusterInfo.manualClusterMembers.get(d.id) ?? []).length;
        out.push({
          clusterKey: d.id,
          title: d.name,
          memberCount: cnt,
          overrideSpec: customIconsMap[d.id] ?? d.realisticIconOverride,
        });
      } else if (autoClusterInfo.autoRepresentativeMap.has(d.id)) {
        const autoList = autoClusterInfo.autoRepresentativeMap.get(d.id) ?? [];
        out.push({
          clusterKey: d.id,
          title: `${getRoleDisplayLabel(d.role, roleLabels, customTypes)}s`,
          memberCount: autoList.length,
          overrideSpec: customIconsMap[d.id],
        });
      }
    }
    return out;
  }, [
    appSettings?.customDeviceTypes,
    appSettings?.roleCustomLabels,
    autoClusterInfo.autoRepresentativeMap,
    autoClusterInfo.manualClusterMembers,
    devices,
    diagram?.clusterRealisticIcons,
  ]);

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

  // Construcción del grafo sincronizado por modo independiente
  useEffect(() => {
    if (!diagram) return;

    const activeLayoutMap = getDiagramModeNodeLayouts(diagram, activeViewMode);
    const activeEdgeLayoutMap = getDiagramModeEdgeLayouts(
      diagram,
      activeViewMode
    );
    const lockedUnconfSet = new Set(lockedUnconfiguredIdsForMode);

    const rules = appSettings?.subnetColorRules ?? [];
    const roleIcons = appSettings?.roleDefaultIcons;
    const roleCustomLabels = appSettings?.roleCustomLabels;
    const roleTextColors = appSettings?.roleTextColors;
    const customDeviceTypes = appSettings?.customDeviceTypes;
    const clusterBoxColorHex = appSettings?.clusterBoxColorHex ?? '#f59e0b';

    const netMap = new Map(networks.map((n) => [n.id, n]));
    const ifaceMap = new Map(interfaces.map((i) => [i.id, i]));

    // Sólo mostrar recuadros de armarios en el modo `with_cabinets`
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
      if (lockedUnconfSet.has(dev.id)) continue;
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
        !activeModeFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }
      if (
        lockedUnconfSet.has(conn.sourceDeviceId) ||
        lockedUnconfSet.has(conn.targetDeviceId) ||
        autoClusterInfo.suppressedAutoMemberIds.has(conn.sourceDeviceId) ||
        autoClusterInfo.suppressedAutoMemberIds.has(conn.targetDeviceId)
      ) {
        continue;
      }
      const sRoot = resolveRootHostDeviceId(conn.sourceDeviceId, visibleDevMap);
      const tRoot = resolveRootHostDeviceId(conn.targetDeviceId, visibleDevMap);
      if (sRoot === tRoot || lockedUnconfSet.has(sRoot) || lockedUnconfSet.has(tRoot)) {
        continue;
      }
      rootDegreeMap.set(sRoot, (rootDegreeMap.get(sRoot) ?? 0) + 1);
      rootDegreeMap.set(tRoot, (rootDegreeMap.get(tRoot) ?? 0) + 1);
    }

    const nameFreq = new Map<string, number>();
    const memberCountByGroup = new Map<string, number>();
    for (const dev of visibleDevices) {
      const k = normalizeForSearch(dev.name);
      nameFreq.set(k, (nameFreq.get(k) ?? 0) + 1);
      const isRoot = resolveRootHostDeviceId(dev.id, visibleDevMap) === dev.id;
      if (dev.groupId && isRoot && !lockedUnconfSet.has(dev.id)) {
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
    for (const [dId, ipLinesArr] of ipsByDevice.entries()) {
      ipsByDevice.set(
        dId,
        sortByCorporateTechnicalIpv4Priority(ipLinesArr, (l) => l.display)
      );
    }

    const builtNodes: Node[] = [];
    const rootNodePositions = new Map<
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
    >();
    const allObstacleBoxes: ObstacleBox[] = [];

    // 0. Marcos editables de cada Instalación en Vista Interconectada
    if (
      isInterconnectedView &&
      activePlantIds.length > 1 &&
      activeModeFlags.showPlantFrames !== false
    ) {
      activePlantIds.forEach((pId, pIdx) => {
        const frameKey = `plant::${pId}`;
        const savedFrame = activeLayoutMap[frameKey];
        const fx = savedFrame?.x ?? 60 + pIdx * 980;
        const fy = savedFrame?.y ?? 90;
        const fw = savedFrame?.width ?? 860;
        const fh = savedFrame?.height ?? 560;
        const instObj = allInstallations.find((i) => i.id === pId);
        const frameTitle =
          diagram.plantFrameLabels?.[pId] ?? instObj?.name ?? `Planta ${pIdx + 1}`;
        const plantDevCount = visibleDevices.filter(
          (d) =>
            d.installationId === pId &&
            resolveRootHostDeviceId(d.id, visibleDevMap) === d.id
        ).length;

        const pfData: PlantFrameNodeData = {
          installationId: pId,
          title: frameTitle,
          deviceCount: plantDevCount,
          editMode: canMoveTopology,
          canStyleFrame: !readOnly && !isCurrentModeLocked,
          defaultColorHex: pIdx === 0 ? '#10b981' : pIdx === 1 ? '#ec4899' : '#0ea5e9',
          defaultBorderStyle: 'dashed',
          styleOverride: diagram.cabinetStyles?.[frameKey],
          onRenameFrame: handleRenamePlantFrame,
          onEditFrameStyle: handleOpenPlantFrameStyle,
          onCompactFrame: handleCompactPlantFrame,
          onResizeEnd: handleNodeResizeEnd,
        };

        builtNodes.push({
          id: frameKey,
          type: 'plantFrameNode',
          position: { x: fx, y: fy },
          style: { width: fw, height: fh },
          draggable: canMoveTopology,
          zIndex: -2,
          data: pfData,
        });

        allObstacleBoxes.push({
          id: frameKey,
          x: fx,
          y: fy,
          width: fw,
          height: fh,
        });
        allObstacleBoxes.push({
          id: `plantHeader::${pId}`,
          x: fx + 12,
          y: fy + 10,
          width: Math.max(160, fw - 24),
          height: 54,
        });
      });
    }

    // 1. Armarios (sólo en modo Con armarios)
    visibleGroups.forEach((grp, gIdx) => {
      const saved = activeLayoutMap[grp.id];
      const x = saved?.x ?? 80 + (gIdx % 3) * 580;
      const y = saved?.y ?? 90 + Math.floor(gIdx / 3) * 380;
      const width = grp.collapsed ? 280 : saved?.width ?? 440;
      const height = grp.collapsed ? 82 : saved?.height ?? 290;

      const groupData: GroupNodeData = {
        groupId: grp.id,
        name: grp.name,
        groupType: grp.type,
        collapsed: grp.collapsed,
        editMode: canMoveTopology,
        canStyleCabinet: !readOnly && !isCurrentModeLocked,
        memberCount: memberCountByGroup.get(grp.id) ?? 0,
        defaultColorHex: appSettings?.cabinetDefaultColorHex ?? '#a855f7',
        defaultBorderStyle:
          appSettings?.cabinetDefaultBorderStyle ?? 'dashed',
        styleOverride: diagram.cabinetStyles?.[grp.id],
        onToggleCollapse: handleToggleCollapseGroup,
        onHideGroup: handleHideGroup,
        onCompactCabinet: handleCompactSingleCabinet,
        onEditCabinetStyle: handleOpenCabinetStyle,
        onResizeEnd: handleNodeResizeEnd,
      };

      builtNodes.push({
        id: `group::${grp.id}`,
        type: 'groupNode',
        position: { x, y },
        style: { width, height },
        draggable: canMoveTopology,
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
      if (!grp.collapsed) {
        allObstacleBoxes.push({
          id: `cabinetHeader::${grp.id}`,
          x: x + 8,
          y: y + 8,
          width: Math.max(120, width - 16),
          height: 48,
        });
      }
    });

    // 2. Barras VLAN
    if (activeModeFlags.showVlans) {
      for (const bus of diagram.busSegments) {
        const busData: VlanBusNodeData = {
          busId: bus.id,
          label: bus.label,
          color: bus.color,
          width: bus.width,
          editMode: canMoveTopology,
          onDeleteBus: handleDeleteBus,
          onResizeEnd: handleNodeResizeEnd,
        };
        builtNodes.push({
          id: bus.id,
          type: 'vlanBusNode',
          position: { x: bus.x, y: bus.y },
          style: { width: bus.width, height: 44 },
          draggable: canMoveTopology,
          zIndex: 0,
          data: busData,
        });
      }
    }

    const activeFreeNodeIds = new Set<string>();
    for (const fn of diagram.freeRealisticNodes ?? []) {
      if (!fn.visibleInModes?.[activeViewMode]) continue;
      activeFreeNodeIds.add(fn.id);
      const fPos = fn.positionsByMode?.[activeViewMode] ?? { x: 180, y: 100 };
      const resolvedIcon =
        fn.iconSpec.startsWith('tlogo_') ||
        fn.iconSpec.startsWith('custom_tlogo_') ||
        fn.iconSpec.startsWith('plaque::') ||
        fn.iconSpec.startsWith('logo3d::') ||
        fn.iconSpec.startsWith('official::')
          ? resolveTechLogoPreviewSpec(
              fn.iconSpec,
              appSettings?.techLogoCustomImages,
              appSettings?.customTechLogoIcons,
              appSettings?.techLogoDisplayStyle ?? '3d_logo',
              appSettings?.techLogoPerKeyStyle
            )
          : fn.iconSpec.startsWith('data:image/')
            ? fn.iconSpec
            : appSettings?.realisticCatalogCustomImages?.[fn.iconSpec] ??
              appSettings?.customRealisticIcons?.find(
                (c) => c.key === fn.iconSpec
              )?.imageDataUrl ??
              fn.iconSpec;

      const freeData: FreeRealisticNodeData = {
        freeNodeId: fn.id,
        label: fn.label,
        showLabel: fn.showLabel,
        resolvedIconSpec: resolvedIcon,
        editMode: canMoveTopology,
        onDeleteFreeNode: handleDeleteFreeNode,
      };

      builtNodes.push({
        id: fn.id,
        type: 'freeRealisticNode',
        position: fPos,
        draggable: canMoveTopology,
        zIndex: 2,
        data: freeData,
      });

      rootNodePositions.set(fn.id, {
        x: fPos.x,
        y: fPos.y,
        width: 96,
        height: fn.showLabel ? 92 : 68,
        isSwitchBus: false,
        isMultiVlanSwitch: false,
        singleSlotPerSide: true,
      });

      allObstacleBoxes.push({
        id: fn.id,
        x: fPos.x,
        y: fPos.y,
        width: 96,
        height: fn.showLabel ? 92 : 68,
      });
    }

    const tempPositions = new Map<string, { x: number; y: number }>();
    let ungroupedCounter = 0;
    const groupMemberCounter = new Map<string, number>();

    for (const dev of visibleDevices) {
      const isLockedNew = lockedUnconfSet.has(dev.id);
      const rootHostId = isLockedNew
        ? dev.id
        : resolveRootHostDeviceId(dev.id, visibleDevMap);
      if (rootHostId !== dev.id) continue;

      if (!isLockedNew) {
        if (dev.groupId && hiddenGroupIds.has(dev.groupId)) continue;
        if (dev.groupId && collapsedGroupIds.has(dev.groupId)) continue;
      }
      if (activeLayoutMap[dev.id]?.hidden) continue;

      const deg = rootDegreeMap.get(dev.id) ?? 0;
      if (!isLockedNew && !showUnconnectedDevices && deg === 0) continue;

      const saved = activeLayoutMap[dev.id];
      if (saved) {
        tempPositions.set(dev.id, { x: saved.x, y: saved.y });
      } else if (
        !isLockedNew &&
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
      } else if (
        isInterconnectedView &&
        activePlantIds.length > 1 &&
        activeLayoutMap[`plant::${dev.installationId}`]
      ) {
        const pfBox = activeLayoutMap[`plant::${dev.installationId}`];
        const colInPlant = ungroupedCounter % 2;
        const rowInPlant = Math.floor(ungroupedCounter / 2);
        tempPositions.set(dev.id, {
          x: pfBox.x + 56 + colInPlant * 280,
          y: pfBox.y + 96 + rowInPlant * 170,
        });
        ungroupedCounter += 1;
      } else {
        if (deg === 0 || isLockedNew) {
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
    const connectedChildIds = new Set<string>();

    for (const conn of connections) {
      if (
        !activeModeFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }
      if (
        lockedUnconfSet.has(conn.sourceDeviceId) ||
        lockedUnconfSet.has(conn.targetDeviceId)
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
        connectedChildIds.add(conn.sourceDeviceId);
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
        connectedChildIds.add(conn.targetDeviceId);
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
      const swZones = multiVlanContext.switchZonesMap.get(dev.id);
      const isSwitchBus =
        dev.role === 'switch' &&
        (deg >= 2 || Boolean(swZones && swZones.length >= 2));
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

      const isSimpleView = activeViewMode === 'simple';
      const isMultiVlanSwitch =
        !isSimpleView && Boolean(swZones && swZones.length >= 2);
      const linkedChildrenInSimple = isSimpleView
        ? childrenList.filter((ch) => connectedChildIds.has(ch.id)).length
        : 0;
      const defaultSwW = isMultiVlanSwitch ? 620 : 480;
      const estWidth = isSimpleView
        ? isSwitchBus
          ? 124
          : 92 + linkedChildrenInSimple * 92
        : pureIconOnly && !isSwitchBus
          ? 64
          : saved?.width ?? (isSwitchBus ? defaultSwW : 245);
      const estHeight = isSimpleView
        ? showDeviceNames || showDeviceIps
          ? 104
          : 72
        : pureIconOnly && !isSwitchBus
          ? 64
          : saved?.height ?? (isSwitchBus ? 88 : 138 + childrenList.length * 72);

      rootNodePositions.set(dev.id, {
        x: position.x,
        y: position.y,
        width: estWidth,
        height: estHeight,
        isSwitchBus,
        isMultiVlanSwitch,
        singleSlotPerSide:
          isSimpleView &&
          !isSwitchBus &&
          dev.role !== 'switch' &&
          dev.role !== 'embedded_switch' &&
          dev.role !== 'embedded_server' &&
          dev.role !== 'router' &&
          dev.role !== 'firewall' &&
          !(
            dev.role === 'lonwork' &&
            dev.realisticIconOverride !== 'real_lon_u60' &&
            dev.iconOverride !== 'lon_u60'
          ),
        forbiddenSides:
          isSimpleView && linkedChildrenInSimple > 0
            ? (new Set(['right']) as ReadonlySet<PerimeterSide>)
            : undefined,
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
            realisticIconOverride: ch.realisticIconOverride,
            textColor: getDeviceEffectiveTextColor(
              ch.role,
              ch.textColorOverride,
              roleTextColors,
              customDeviceTypes
            ),
            hasLeftCable: sides?.left ?? false,
            hasRightCable: sides?.right ?? false,
            hasAnyConnection: connectedChildIds.has(ch.id),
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
        realisticIconOverride: isClusterBox
          ? (diagram.clusterRealisticIcons?.[dev.id] ??
            (dev.role === 'device_cluster' ? dev.realisticIconOverride : undefined))
          : dev.realisticIconOverride,
        textColor: getDeviceEffectiveTextColor(
          dev.role,
          dev.textColorOverride,
          roleTextColors,
          customDeviceTypes
        ),
        roleDefaultIcons: roleIcons,
        realisticRoleIcons: appSettings?.realisticRoleIcons,
        realisticCatalogCustomImages: appSettings?.realisticCatalogCustomImages,
        customRealisticIcons: appSettings?.customRealisticIcons,
        isSimpleDiagramMode: isSimpleView,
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
        customWidth: estWidth,
        editMode: canMoveTopology,
        showDeviceNames,
        showDeviceIps,
        showTechnicalIds,
        duplicateNameCount: nameFreq.get(normalizeForSearch(dev.name)) ?? 1,
        ipLines: ipsByDevice.get(dev.id) ?? [],
        portHandles: ifacesByDevice.get(dev.id) ?? [],
        embeddedChildren,
        showInterfaces: activeModeFlags.showInterfaces,
        showVlans: activeModeFlags.showVlans,
        showNatIps: activeModeFlags.showNatIps,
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
        // Fijar siempre width (y height si es manual) en el wrapper de ReactFlow del Switch Barra para poder estirarlo libremente a lo ANCHO y a lo alto!
        style:
          isSwitchBus && !isSimpleView
            ? { width: estWidth, height: saved?.height ?? 88 }
            : undefined,
        draggable: canMoveTopology,
        zIndex: 2,
        data: devData,
      });
    }

    // 4. Construir aristas (omitiendo dispositivos sin configurar de un modo bloqueado y forzando siempre la zona VLAN propia!)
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
    const usedSwitchZonesByDevPair = new Map<string, Set<string>>();
    const usedSimpleChildHandles = new Set<string>();

    const isInvalidSimpleInteriorHandle = (
      handleId: string | undefined,
      rootDevId: string
    ): boolean => {
      if (!handleId || activeViewMode !== 'simple') return false;
      const linkedKids = (childrenByRootId.get(rootDevId) ?? []).filter((ch) =>
        connectedChildIds.has(ch.id)
      );
      if (linkedKids.length === 0) return false;

      // En el anfitrión (izquierda del recuadro), su lado derecho es interior
      if (
        handleId.startsWith('perim-in-right-') ||
        handleId.startsWith('perim-out-right-')
      ) {
        return true;
      }
      // En cualquier equipo alojado, su lado izquierdo es siempre interior
      if (
        handleId.startsWith('child-in-left-') ||
        handleId.startsWith('child-out-left-')
      ) {
        return true;
      }
      // En equipos alojados intermedios (no el último de la derecha), su lado derecho también es interior
      const mRight = /^child-(?:in|out)-right-(.+)$/.exec(handleId);
      if (mRight) {
        const kidId = mRight[1];
        const lastKidId = linkedKids[linkedKids.length - 1]?.id;
        if (kidId !== lastKidId) return true;
      }
      return false;
    };

    const pickExteriorSimpleChildHandle = (
      dir: 'in' | 'out',
      rootDevId: string,
      childDevId: string,
      dxToPeer: number,
      dyToPeer: number
    ): string => {
      const linkedKids = (childrenByRootId.get(rootDevId) ?? []).filter((ch) =>
        connectedChildIds.has(ch.id)
      );
      const isRightmostKid =
        linkedKids.length > 0 &&
        linkedKids[linkedKids.length - 1]?.id === childDevId;

      const primaryVert: 'top' | 'bottom' = dyToPeer < 0 ? 'top' : 'bottom';
      const secondaryVert: 'top' | 'bottom' = dyToPeer < 0 ? 'bottom' : 'top';

      const candidateSides: Array<'top' | 'bottom' | 'right'> = isRightmostKid
        ? dxToPeer > 0 && Math.abs(dxToPeer) > Math.abs(dyToPeer) * 1.15
          ? ['right', primaryVert, secondaryVert]
          : dxToPeer >= 0
            ? [primaryVert, 'right', secondaryVert]
            : [primaryVert, secondaryVert, 'right']
        : [primaryVert, secondaryVert];

      for (const s of candidateSides) {
        const slotKey = `${childDevId}::${s}`;
        if (!usedSimpleChildHandles.has(slotKey)) {
          usedSimpleChildHandles.add(slotKey);
          return `child-${dir}-${s}-${childDevId}`;
        }
      }
      return `child-${dir}-${candidateSides[0]}-${childDevId}`;
    };

    for (const conn of connections) {
      if (
        !activeModeFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }
      if (
        lockedUnconfSet.has(conn.sourceDeviceId) ||
        lockedUnconfSet.has(conn.targetDeviceId) ||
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

      if (
        sourceRootId === targetRootId ||
        lockedUnconfSet.has(sourceRootId) ||
        lockedUnconfSet.has(targetRootId)
      ) {
        continue;
      }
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

      const savedEdgeLayout = activeEdgeLayoutMap[conn.id];
      const srcBox = rootNodePositions.get(sourceRootId);
      const tgtBox = rootNodePositions.get(targetRootId);

      const isSimpleModeEdges = activeViewMode === 'simple';

      const cleanSavedSrcHandle = isInvalidSimpleInteriorHandle(
        savedEdgeLayout?.manualSourceHandle,
        sourceRootId
      )
        ? undefined
        : savedEdgeLayout?.manualSourceHandle;

      const cleanSavedTgtHandle = isInvalidSimpleInteriorHandle(
        savedEdgeLayout?.manualTargetHandle,
        targetRootId
      )
        ? undefined
        : savedEdgeLayout?.manualTargetHandle;

      if (isSimpleModeEdges && cleanSavedSrcHandle?.startsWith('child-')) {
        const m = /^child-(?:in|out)-(top|bottom|right)-(.+)$/.exec(
          cleanSavedSrcHandle
        );
        if (m) usedSimpleChildHandles.add(`${m[2]}::${m[1]}`);
      }
      if (isSimpleModeEdges && cleanSavedTgtHandle?.startsWith('child-')) {
        const m = /^child-(?:in|out)-(top|bottom|right)-(.+)$/.exec(
          cleanSavedTgtHandle
        );
        if (m) usedSimpleChildHandles.add(`${m[2]}::${m[1]}`);
      }

      let childSourceHandle: string | undefined;
      if (conn.sourceDeviceId !== sourceRootId) {
        if (isSimpleModeEdges) {
          if (!cleanSavedSrcHandle) {
            const dyChild = (tgtBox?.y ?? 0) - (srcBox?.y ?? 0);
            const dxChild = (tgtBox?.x ?? 0) - (srcBox?.x ?? 0);
            childSourceHandle = pickExteriorSimpleChildHandle(
              'out',
              sourceRootId,
              conn.sourceDeviceId,
              dxChild,
              dyChild
            );
          }
        } else {
          const peerRight = (tgtBox?.x ?? 0) > (srcBox?.x ?? 0) + 110;
          childSourceHandle = `child-out-${peerRight ? 'right' : 'left'}-${conn.sourceDeviceId}`;
        }
      }

      let childTargetHandle: string | undefined;
      if (conn.targetDeviceId !== targetRootId) {
        if (isSimpleModeEdges) {
          if (!cleanSavedTgtHandle) {
            const dyChild = (srcBox?.y ?? 0) - (tgtBox?.y ?? 0);
            const dxChild = (srcBox?.x ?? 0) - (tgtBox?.x ?? 0);
            childTargetHandle = pickExteriorSimpleChildHandle(
              'in',
              targetRootId,
              conn.targetDeviceId,
              dxChild,
              dyChild
            );
          }
        } else {
          const peerRight = (srcBox?.x ?? 0) > (tgtBox?.x ?? 0) + 110;
          childTargetHandle = `child-in-${peerRight ? 'right' : 'left'}-${conn.targetDeviceId}`;
        }
      }

      const devPairKey =
        conn.sourceDeviceId < conn.targetDeviceId
          ? `${conn.sourceDeviceId}::${conn.targetDeviceId}`
          : `${conn.targetDeviceId}::${conn.sourceDeviceId}`;
      const alreadyUsedZones = usedSwitchZonesByDevPair.get(devPairKey) ?? new Set<string>();

      const srcZoneMatch = isSimpleModeEdges
        ? undefined
        : multiVlanContext.matchDeviceToSwitchZone(
            sourceRootId,
            conn.targetDeviceId,
            conn,
            alreadyUsedZones
          );
      const tgtZoneMatch = isSimpleModeEdges
        ? undefined
        : multiVlanContext.matchDeviceToSwitchZone(
            targetRootId,
            conn.sourceDeviceId,
            conn,
            alreadyUsedZones
          );

      if (srcZoneMatch?.zoneKey) {
        alreadyUsedZones.add(srcZoneMatch.zoneKey);
        usedSwitchZonesByDevPair.set(devPairKey, alreadyUsedZones);
      }
      if (tgtZoneMatch?.zoneKey) {
        alreadyUsedZones.add(tgtZoneMatch.zoneKey);
        usedSwitchZonesByDevPair.set(devPairKey, alreadyUsedZones);
      }

      const explicitIpColor =
        !isSimpleModeEdges && (conn.sourceIpId || conn.targetIpId)
          ? (conn.sourceIpId
              ? multiVlanContext.ipSubnetById.get(conn.sourceIpId)?.colorHex
              : undefined) ??
            (conn.targetIpId
              ? multiVlanContext.ipSubnetById.get(conn.targetIpId)?.colorHex
              : undefined)
          : undefined;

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
          cleanSavedSrcHandle ??
          childSourceHandle ??
          preferredPeerHandleForChildSrc,
        fixedTargetHandle:
          cleanSavedTgtHandle ??
          childTargetHandle ??
          preferredPeerHandleForChildTgt,
        preferredSourceSlotRange: srcZoneMatch?.slotRange,
        preferredTargetSlotRange: tgtZoneMatch?.slotRange,
        matchedVlanColor: srcZoneMatch?.colorHex ?? tgtZoneMatch?.colorHex ?? explicitIpColor,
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

    const interPlantPairCounts = new Map<string, number>();
    const interPlantPairSeen = new Map<string, number>();
    if (isInterconnectedView && activePlantIds.length > 1) {
      for (const s of rawSpecs) {
        const sInst = visibleDevMap.get(s.sourceRootId)?.installationId ?? '';
        const tInst = visibleDevMap.get(s.targetRootId)?.installationId ?? '';
        if (sInst && tInst && sInst !== tInst) {
          const pk = sInst < tInst ? `${sInst}::${tInst}` : `${tInst}::${sInst}`;
          interPlantPairCounts.set(pk, (interPlantPairCounts.get(pk) ?? 0) + 1);
        }
      }
    }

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
      if (isInterconnectedView && activePlantIds.length > 1) {
        if (srcRootDev?.installationId) {
          ownAllowedIds.add(`plant::${srcRootDev.installationId}`);
        }
        if (tgtRootDev?.installationId) {
          ownAllowedIds.add(`plant::${tgtRootDev.installationId}`);
        }
      }

      const selfCoreObstacles: ObstacleBox[] = [];
      for (const selfId of [spec.sourceRootId, spec.targetRootId]) {
        const sb = rootNodePositions.get(selfId);
        if (sb && (sb.width ?? 0) > 44 && (sb.height ?? 0) > 44) {
          selfCoreObstacles.push({
            id: `core::${selfId}`,
            x: sb.x + 16,
            y: sb.y + 16,
            width: (sb.width ?? 245) - 32,
            height: (sb.height ?? 88) - 32,
          });
        }
      }
      const obstaclesForEdge = autoAdjustEnabled
        ? [
            ...allObstacleBoxes.filter((ob) => !ownAllowedIds.has(ob.id)),
            ...selfCoreObstacles,
          ]
        : selfCoreObstacles;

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

      const cleanedLabel =
        spec.isClusterEdge ||
        (conn.label && /^\d+\s*eq\.?$/i.test(conn.label.trim()))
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
        isInterPlantLink: Boolean(
          conn.isInterPlantLink ||
            (conn.targetInstallationId &&
              conn.targetInstallationId !== conn.installationId)
        ),
        interPlantDefaultColor:
          appSettings?.interPlantLinkDefaultColorHex ?? '#ec4899',
        interPlantDefaultDash:
          appSettings?.interPlantLinkDefaultDashStyle ?? 'solid',
        interPlantDefaultLabel:
          appSettings?.interPlantLinkDefaultLabel ?? 'enlace',
        isNonNetworkElementLink,
        segmentColorOverride: spec.matchedVlanColor,
        styleOverride: activeEdgeLayoutMap[conn.id]?.styleOverride,
        canDragLabels: canEditLinesOrLabels,
        routeLaneOffset: (() => {
          const baseOffset = routing?.routeLaneOffset ?? 0;
          if (!isInterconnectedView || activePlantIds.length <= 1) {
            return baseOffset;
          }
          const sInst = srcRootDev?.installationId ?? '';
          const tInst = tgtRootDev?.installationId ?? '';
          if (sInst && tInst && sInst !== tInst) {
            const pk = sInst < tInst ? `${sInst}::${tInst}` : `${tInst}::${sInst}`;
            const total = interPlantPairCounts.get(pk) ?? 1;
            if (total > 1) {
              const idx = interPlantPairSeen.get(pk) ?? 0;
              interPlantPairSeen.set(pk, idx + 1);
              return Math.round((idx - (total - 1) / 2) * 30);
            }
          }
          return baseOffset;
        })(),
        obstacles: obstaclesForEdge,
        mediumType: conn.mediumType,
        validationState: conn.validationState,
        showInterfaces: activeModeFlags.showInterfaces,
        showLineLabels,
        onSelectConnection: handleSelectConnection,
        onConfirmSuggested: canMoveTopology ? handleConfirmSuggested : undefined,
        onUpdateLabelPosition: handleUpdateEdgeLabelPosition,
      };

      return {
        id: conn.id,
        source: spec.sourceRootId,
        target: spec.targetRootId,
        sourceHandle: routing?.sourceHandle ?? 'default-out',
        targetHandle: routing?.targetHandle ?? 'default-in',
        type: 'portEdge',
        reconnectable: canMoveTopology,
        data: edgeData,
      };
    });

    const validEndpointSet = new Set<string>([
      ...visibleRootDeviceIds,
      ...activeFreeNodeIds,
    ]);
    const freeEdgesToRoute = (diagram.freeRealisticLinks ?? []).filter(
      (lk) =>
        validEndpointSet.has(lk.sourceId) && validEndpointSet.has(lk.targetId)
    );
    const freeDist = chooseDistributedHandlesForEdges({
      edges: freeEdgesToRoute.map((lk) => ({
        id: lk.id,
        sourceId: lk.sourceId,
        targetId: lk.targetId,
        fixedSourceHandle: lk.sourceHandle,
        fixedTargetHandle: lk.targetHandle,
      })),
      nodePositions: rootNodePositions,
    });

    for (const lk of freeEdgesToRoute) {
      const fRoute = freeDist.get(lk.id);
      const allowed = new Set<string>([lk.sourceId, lk.targetId]);
      const srcDevForGrp = visibleDevMap.get(lk.sourceId);
      const tgtDevForGrp = visibleDevMap.get(lk.targetId);
      if (srcDevForGrp?.groupId) allowed.add(`group::${srcDevForGrp.groupId}`);
      if (tgtDevForGrp?.groupId) allowed.add(`group::${tgtDevForGrp.groupId}`);
      if (isInterconnectedView && activePlantIds.length > 1) {
        if (srcDevForGrp?.installationId) {
          allowed.add(`plant::${srcDevForGrp.installationId}`);
        }
        if (tgtDevForGrp?.installationId) {
          allowed.add(`plant::${tgtDevForGrp.installationId}`);
        }
      }

      const freeEdgeData: TopologyEdgeData = {
        connectionId: lk.id,
        label: lk.label,
        mediumType: lk.mediumType ?? 'ethernet',
        validationState: 'confirmed',
        segmentColorOverride: appSettings?.freeLinkDefaultColorHex ?? '#0ea5e9',
        styleOverride: lk.styleByMode?.[activeViewMode],
        canDragLabels: canEditLinesOrLabels,
        routeLaneOffset: fRoute?.routeLaneOffset ?? 0,
        obstacles: autoAdjustEnabled
          ? allObstacleBoxes.filter((ob) => !allowed.has(ob.id))
          : [],
        showInterfaces: false,
        showLineLabels,
        onSelectConnection: handleSelectConnection,
        onUpdateLabelPosition: handleUpdateEdgeLabelPosition,
      };

      builtEdges.push({
        id: lk.id,
        source: lk.sourceId,
        target: lk.targetId,
        sourceHandle: lk.sourceHandle ?? fRoute?.sourceHandle ?? 'perim-out-bottom-3',
        targetHandle: lk.targetHandle ?? fRoute?.targetHandle ?? 'perim-in-top-3',
        type: 'portEdge',
        reconnectable: canMoveTopology,
        data: freeEdgeData,
      });
    }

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
    activeModeFlags,
    autoAdjustEnabled,
    showDeviceNames,
    showDeviceIps,
    showLineLabels,
    showUnconnectedDevices,
    canMoveTopology,
    lockedUnconfiguredIdsForMode,
    multiVlanContext,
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
    handleCompactSingleCabinet,
    handleOpenCabinetStyle,
    allInstallations,
    isInterconnectedView,
    activePlantIds,
    handleRenamePlantFrame,
    handleOpenPlantFrameStyle,
    handleCompactPlantFrame,
    isCurrentModeLocked,
    readOnly,
    handleDeleteBus,
    handleDeleteFreeNode,
    handleNodeResizeEnd,
    canEditLinesOrLabels,
    handleSelectConnection,
    handleUpdateEdgeLabelPosition,
    handleConfirmSuggested,
    setNodes,
    setEdges,
  ]);

  const persistDraggedNodes = useCallback(
    async (movedNodes: Node[]) => {
      if (!canMoveTopology || !diagram || movedNodes.length === 0) return;

      const updates = movedNodes.map((n) => {
        if (n.id.startsWith('plant::')) {
          return {
            entityId: n.id,
            entityKind: 'plant_frame' as const,
            x: n.position.x,
            y: n.position.y,
          };
        }
        if (n.id.startsWith('group::')) {
          return {
            entityId: n.id.replace('group::', ''),
            entityKind: 'group' as const,
            x: n.position.x,
            y: n.position.y,
          };
        }
        if (n.id.startsWith('free-')) {
          return {
            entityId: n.id,
            entityKind: 'free' as const,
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
      setDiagram(updatedDiagram);

      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(updatedDiagram)) : null
      );
    },
    [activeViewMode, canMoveTopology, diagram]
  );

  const handleConnect = useCallback(
    (params: FlowConnection) => {
      if (!canMoveTopology || !params.source || !params.target) return;
      if (
        params.source.startsWith('group::') ||
        params.target.startsWith('group::') ||
        params.source.startsWith('plant::') ||
        params.target.startsWith('plant::') ||
        params.source.startsWith('bus-') ||
        params.target.startsWith('bus-')
      ) {
        return;
      }

      if (
        diagram &&
        (params.source.startsWith('free-') || params.target.startsWith('free-'))
      ) {
        void (async () => {
          const upd = await diagramRepository.addFreeRealisticLink(diagram.id, {
            sourceId: params.source!,
            targetId: params.target!,
            sourceHandle: params.sourceHandle ?? undefined,
            targetHandle: params.targetHandle ?? undefined,
            mediumType: 'ethernet',
          });
          setDiagram(upd);
          setUndoState((prev) =>
            prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
          );
          setFeedback('Icono libre unido manualmente.');
        })();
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
    [canMoveTopology, diagram]
  );

  const handleReconnectEdge = useCallback(
    async (oldEdge: Edge, newConnection: FlowConnection) => {
      if (
        !canMoveTopology ||
        !diagram ||
        !newConnection.source ||
        !newConnection.target
      ) {
        return;
      }
      if (
        newConnection.source.startsWith('group::') ||
        newConnection.target.startsWith('group::') ||
        newConnection.source.startsWith('plant::') ||
        newConnection.target.startsWith('plant::')
      ) {
        return;
      }

      if (oldEdge.id.startsWith('freelink-')) {
        const upd = await diagramRepository.reconnectFreeRealisticLink(
          diagram.id,
          oldEdge.id,
          {
            sourceId: newConnection.source,
            targetId: newConnection.target,
            sourceHandle: newConnection.sourceHandle ?? undefined,
            targetHandle: newConnection.targetHandle ?? undefined,
          }
        );
        setDiagram(upd);
        setUndoState((prev) =>
          prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
        );
        setFeedback('Enlace de icono libre actualizado.');
        return;
      }

      const existingConn = connections.find((c) => c.id === oldEdge.id);
      if (!existingConn) return;

      // 1) Impedir pisar un punto ya ocupado por otra línea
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
          'Ese punto de unión ya está ocupado por otra conexión. Elige un punto libre.'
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

      // 2) Impedir mover una línea de unión a un punto del Switch que NO corresponda a la VLAN del dispositivo!
      if (newConnection.sourceHandle && activeViewMode !== 'simple') {
        const reqSrcZone = multiVlanContext.matchDeviceToSwitchZone(
          newConnection.source,
          nextTgtDev,
          existingConn
        );
        if (
          reqSrcZone &&
          !isHandleCompatibleWithVlanSlotRange(
            newConnection.sourceHandle,
            reqSrcZone.slotRange
          )
        ) {
          setFeedback(
            `No puedes conectar este dispositivo en esa zona del Switch: su IP pertenece a «${reqSrcZone.vlanTitle}». Usa un punto dentro de su color de VLAN.`
          );
          return;
        }
      }

      if (newConnection.targetHandle && activeViewMode !== 'simple') {
        const reqTgtZone = multiVlanContext.matchDeviceToSwitchZone(
          newConnection.target,
          nextSrcDev,
          existingConn
        );
        if (
          reqTgtZone &&
          !isHandleCompatibleWithVlanSlotRange(
            newConnection.targetHandle,
            reqTgtZone.slotRange
          )
        ) {
          setFeedback(
            `No puedes conectar este dispositivo en esa zona del Switch: su IP pertenece a «${reqTgtZone.vlanTitle}». Usa un punto dentro de su color de VLAN.`
          );
          return;
        }
      }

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
        },
        activeViewMode
      );

      setUndoState((prev) =>
        prev ? pushUndoSnapshot(prev, extractSnapshot(updatedDiagram)) : null
      );
      setFeedback('Punto de unión actualizado dentro de su VLAN.');
    },
    [
      activeViewMode,
      canMoveTopology,
      connections,
      diagram,
      edges,
      multiVlanContext,
    ]
  );

  const handleClickSnapAlignButton = () => {
    if (!canMoveTopology || !diagram) return;
    if (activeViewMode === 'with_cabinets' && hasCabinetsAvailable) {
      setSnapAdjustDialogOpen(true);
    } else {
      void executeSnapAlign(false);
    }
  };

  const executeSnapAlign = async (adjustCabinetsToo: boolean) => {
    setSnapAdjustDialogOpen(false);
    if (!canMoveTopology || !diagram) return;
    const updated = await diagramRepository.runSnapAlignAdjustment(
      diagram.id,
      activeViewMode,
      adjustCabinetsToo
    );
    setUndoState((prev) =>
      prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
    );
    setFeedback(
      adjustCabinetsToo
        ? 'Dispositivos centrados proporcionalmente y armarios ceñidos.'
        : 'Dispositivos alineados conservando el tamaño de los armarios.'
    );
  };

  const handleGenerateAutoConnections = async () => {
    if (!canMoveTopology || !diagram) return;
    const { createdCount } =
      await connectionRepository.generateSuggestedTopologyConnections(
        installationId
      );
    const updated = await diagramRepository.runAutoLayout(diagram.id, {
      viewMode: activeViewMode,
      preserveManualHandles: false,
    });
    setUndoState((prev) =>
      prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
    );
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.12, duration: 350 });
    }, 80);

    setFeedback(
      createdCount > 0
        ? `Generadas ${createdCount} sugerencias y ordenado este modo por VLAN.`
        : 'Modo actual reordenado en horizontal respetando las zonas VLAN.'
    );
  };

  const handleRunAutoOrderChoice = async (preserveManualHandles: boolean) => {
    setAutoOrderDialogOpen(false);
    if (!diagram || isCurrentModeLocked) return;
    const updated = await diagramRepository.runAutoLayout(diagram.id, {
      viewMode: activeViewMode,
      preserveManualHandles,
    });
    setDiagram(updated);
    setUndoState((prev) =>
      prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
    );
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.12, duration: 350 });
    }, 70);
    setFeedback(
      'Modo actual ordenado automáticamente.'
    );
  };

  const handleOptimizeConnectionsKeepingPositions = async () => {
    setAutoOrderDialogOpen(false);
    if (!diagram || isCurrentModeLocked) return;
    const updated =
      await diagramRepository.optimizeConnectionsKeepingPositions(
        diagram.id,
        activeViewMode
      );
    setDiagram(updated);
    setUndoState((prev) =>
      prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
    );
    setFeedback(
      'Puntos de unión y rutas optimizados sin cruzar líneas, respetando tus posiciones actuales.'
    );
  };

  const handleValidateAllSuggested = async () => {
    if (isCurrentModeLocked) return;
    const confirmed = await connectionRepository.confirmAllSuggestedConnections(
      installationId
    );
    setFeedback(
      confirmed > 0
        ? `Validadas y confirmadas ${confirmed} unión(es) sugeridas.`
        : 'No había conexiones en estado Sugerido pendientes de validar.'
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
      await new Promise((r) => setTimeout(r, 120));
      await exportDiagramSinglePageLandscapePdf({
        canvasContainerEl: canvasWrapperRef.current,
        installation,
        viewModeLabel:
          activeViewMode === 'simple'
            ? 'Simple'
            : activeViewMode === 'with_cabinets'
              ? 'Con Armarios'
              : 'Sin Armarios',
        visibleDevicesCount: devices.filter((d) => !d.isHidden).length,
        visibleLinksCount: edges.length,
        pdfTheme: chosenPdfTheme,
      });
      setFeedback(
        `PDF descargado (${chosenPdfTheme === 'light' ? 'Fondo claro neutro profesional' : 'Fondo oscuro'}).`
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

  // Cambiar entre los 3 modos independientes (`with_cabinets`, `without_cabinets`, `simple`):
  // Si el modo destino aún no tenía ninguna posición calculada y no está bloqueado, calcula su auto-layout inicial sin tocar los otros 2 modos!
  const handleSwitchIndependentMode = async (
    nextMode: DiagramCabinetViewMode
  ) => {
    if (!diagram || nextMode === activeViewMode) return;
    const updatedModeDiag = await diagramRepository.setViewMode(
      diagram.id,
      nextMode
    );
    const existingLayoutsInTarget = getDiagramModeNodeLayouts(
      updatedModeDiag,
      nextMode
    );
    const isTargetLocked = Boolean(updatedModeDiag.lockedModes?.[nextMode]);

    if (
      !readOnly &&
      !isTargetLocked &&
      devices.length > 0 &&
      Object.keys(existingLayoutsInTarget).length === 0
    ) {
      await diagramRepository.runAutoLayout(diagram.id, {
        viewMode: nextMode,
        preserveManualHandles: true,
      });
    }
    setTimeout(() => {
      void reactFlow.fitView({ padding: 0.12, duration: 280 });
    }, 80);
  };

  const handleUndo = useCallback(async () => {
    if (!canMoveTopology || !diagram || !undoState || undoState.past.length === 0) {
      return;
    }
    const nextUndo = stepUndo(undoState);
    setUndoState(nextUndo);
    await diagramRepository.applyLayoutStateSnapshot(
      diagram.id,
      nextUndo.present
    );
  }, [canMoveTopology, diagram, undoState]);

  const handleRedo = useCallback(async () => {
    if (!canMoveTopology || !diagram || !undoState || undoState.future.length === 0) {
      return;
    }
    const nextRedo = stepRedo(undoState);
    setUndoState(nextRedo);
    await diagramRepository.applyLayoutStateSnapshot(
      diagram.id,
      nextRedo.present
    );
  }, [canMoveTopology, diagram, undoState]);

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
    if (!canMoveTopology || !diagram || !clipboard || clipboard.items.length === 0) {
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
      prev ? pushUndoSnapshot(prev, extractSnapshot(refreshed)) : null
    );
    setFeedback(`Pegados ${pasted.length} dispositivo(s) en esquema e inventario.`);
  }, [canMoveTopology, clipboard, diagram, installationId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (canMoveTopology && (e.key === 'Delete' || e.key === 'Backspace')) {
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
    canMoveTopology,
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

  useEffect(() => {
    if (!focusDeviceId || nodes.length === 0 || devices.length === 0) return;
    const visMap = new Map(
      devices.filter((d) => !d.isHidden).map((d) => [d.id, d])
    );
    const rootId = resolveRootHostDeviceId(focusDeviceId, visMap);
    const targetNode = nodes.find((n) => n.id === rootId);
    if (!targetNode) return;
    setHighlightedDeviceId(rootId);
    const t = window.setTimeout(() => {
      void reactFlow.setCenter(
        targetNode.position.x + 130,
        targetNode.position.y + 70,
        { zoom: 1.12, duration: 420 }
      );
      onFocusDeviceConsumed?.();
    }, 90);
    return () => window.clearTimeout(t);
  }, [devices, focusDeviceId, nodes, onFocusDeviceConsumed, reactFlow]);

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
    if (readOnly || isCurrentModeLocked) return;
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

  const selectedDeviceNodeForToolbar = canMoveTopology
    ? nodes.find((n) => n.selected && n.type === 'deviceNode')
    : undefined;

  const selectedGroupNodeForToolbar = canMoveTopology
    ? nodes.find((n) => n.selected && n.type === 'groupNode')
    : undefined;

  const selectedPlantFrameNodeForToolbar = canMoveTopology
    ? nodes.find((n) => n.selected && n.type === 'plantFrameNode')
    : undefined;

  const showLockedUnconfBanner =
    isCurrentModeLocked &&
    lockedUnconfiguredIdsForMode.length > 0 &&
    !dismissedLockedBannerModes[activeViewMode];

  return (
    <div className="space-y-3">
      {/* BARRA PRINCIPAL: VISUALIZACIÓN / EDICIÓN + 3 MODOS INDEPENDIENTES (CON ARMARIOS / SIN ARMARIOS / SIMPLE) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-[#2a3a4e] dark:bg-[#182230]">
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

          {/* Conmutador de los 3 modos 100% independientes entre sí */}
          <div className="inline-flex rounded-xl border border-slate-300 bg-slate-100 p-1 dark:border-[#2a3a4e] dark:bg-[#182230]">
            <button
              type="button"
              disabled={!hasCabinetsAvailable}
              title={
                hasCabinetsAvailable
                  ? 'Modo independiente Con armarios'
                  : 'Esta instalación no dispone de armarios'
              }
              onClick={() => {
                if (hasCabinetsAvailable) {
                  void handleSwitchIndependentMode('with_cabinets');
                }
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                !hasCabinetsAvailable
                  ? 'cursor-not-allowed bg-slate-300/60 text-slate-400 opacity-50 dark:bg-[#182230] dark:text-slate-600'
                  : activeViewMode === 'with_cabinets'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-[#212e40] dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <FolderTree
                className={`h-3.5 w-3.5 ${
                  hasCabinetsAvailable ? 'text-purple-500' : 'text-slate-500'
                }`}
              />
              <span>Con armarios</span>
              {diagram?.lockedModes?.with_cabinets && (
                <Lock className="h-3 w-3 text-amber-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSwitchIndependentMode('without_cabinets')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                activeViewMode === 'without_cabinets'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-[#212e40] dark:text-white'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <NetworkIcon className="h-3.5 w-3.5 text-emerald-500" />
              <span>Sin armarios</span>
              {diagram?.lockedModes?.without_cabinets && (
                <Lock className="h-3 w-3 text-amber-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSwitchIndependentMode('simple')}
              title="Modo independiente Simple (sus checks y posiciones son propios y no afectan a los otros modos)"
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                activeViewMode === 'simple'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Simple</span>
              {diagram?.lockedModes?.simple && (
                <Lock className="h-3 w-3 text-amber-300" />
              )}
            </button>
          </div>

          {/* Conmutador compacto Individual | Interconectado (solo visible cuando existen plantas interconectadas) */}
          {interconnectedClusterIds.length > 1 && (
            <div className="relative flex items-center gap-1">
              <div className="inline-flex rounded-xl border border-pink-500/40 bg-slate-100 p-1 dark:border-pink-500/35 dark:bg-[#182230]">
                <button
                  type="button"
                  onClick={() => {
                    setIsInterconnectedView(false);
                    setSharedPlantsMenuOpen(false);
                  }}
                  title="Ver y editar únicamente el esquema individual de esta planta (independiente del conjunto)"
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    !isInterconnectedView
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-[#212e40] dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  Individual
                </button>
                <button
                  type="button"
                  onClick={() => setIsInterconnectedView(true)}
                  title="Ver y editar el esquema interconectado conjunto (sus posiciones son independientes de los esquemas individuales)"
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    isInterconnectedView
                      ? 'bg-pink-500 text-white shadow-sm'
                      : 'text-pink-700 hover:text-pink-800 dark:text-pink-300'
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Interconectado</span>
                </button>
              </div>

              {isInterconnectedView && interconnectedClusterIds.length >= 3 && (
                <>
                  <button
                    type="button"
                    onClick={() => setSharedPlantsMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-xl border border-pink-500/40 bg-white px-2.5 py-1.5 text-xs font-bold text-pink-700 shadow-sm hover:bg-pink-500/10 dark:border-pink-500/35 dark:bg-[#182230] dark:text-pink-300"
                  >
                    <span>
                      Plantas ({activePlantIds.length}/
                      {interconnectedClusterIds.length})
                    </span>
                    <span>▾</span>
                  </button>

                  {sharedPlantsMenuOpen && (
                    <div className="absolute top-11 left-0 z-40 w-64 space-y-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs shadow-xl dark:border-[#2a3a4e] dark:bg-[#182230]">
                      <span className="block px-1 text-[10.5px] font-bold text-slate-500 uppercase dark:text-slate-400">
                        Plantas visibles en vista conjunta
                      </span>
                      {interconnectedClusterIds.map((cId) => {
                        const instItem = allInstallations.find(
                          (i) => i.id === cId
                        );
                        const isBase = cId === installationId;
                        const checked = activePlantIds.includes(cId);
                        return (
                          <label
                            key={cId}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-[#212e40] ${
                              isBase ? 'opacity-75' : ''
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={isBase}
                                checked={checked}
                                onChange={(e) => {
                                  const on = e.target.checked;
                                  setEnabledSharedPlantIds((prev) => {
                                    const baseSet = new Set(prev);
                                    if (on) baseSet.add(cId);
                                    else baseSet.delete(cId);
                                    baseSet.add(installationId);
                                    return Array.from(baseSet);
                                  });
                                }}
                                className="h-3.5 w-3.5 rounded text-pink-500"
                              />
                              <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                                {instItem?.name ?? cId}
                              </span>
                            </div>
                            {isBase && (
                              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                Actual
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Botón permanente de Validación / Bloqueo por modo (siempre visible en los 3 modos hasta que lo quites manualmente) */}
          {!readOnly && diagram && (
            <button
              type="button"
              onClick={() => void handleToggleModeValidationLock()}
              title={
                isCurrentModeLocked
                  ? 'Este modo está validado y bloqueado permanentemente. Pulsa para retirar el bloqueo.'
                  : 'Validar y bloquear únicamente este modo para que ningún elemento se mueva'
              }
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold shadow-sm transition ${
                isCurrentModeLocked
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'border border-slate-300 bg-white text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200'
              }`}
            >
              {isCurrentModeLocked ? (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>Bloqueado (Desbloquear)</span>
                </>
              ) : (
                <>
                  <LockOpen className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Validar / Bloquear modo</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Buscador */}
        <div className="relative min-w-[185px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Localizar equipo o IP…"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          />
          {matchingDevices.length > 0 && (
            <div className="absolute top-10 left-0 z-30 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-[#2a3a4e] dark:bg-[#121a24]">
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

        {/* Tabla + PDF (Claro neutro / Oscuro sin parpadeo) */}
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
                  : 'border-slate-300 text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300'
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
              className="rounded-r-xl border-l border-sky-400/40 px-2 py-1.5 text-xs font-bold hover:bg-sky-500"
            >
              ▾
            </button>
          </div>

          {pdfChoiceMenuOpen && (
            <div className="absolute top-10 right-0 z-40 w-60 rounded-xl border border-slate-200 bg-white p-1.5 text-xs shadow-xl dark:border-[#2a3a4e] dark:bg-[#182230]">
              <button
                type="button"
                onClick={() => void handleExportSinglePagePdf('light')}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left font-semibold text-slate-800 hover:bg-sky-500/15 dark:text-slate-100"
              >
                <span>PDF Fondo Claro neutro</span>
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

      {/* BARRA DEL MODO EDICIÓN CON OPCIÓN DE VALIDACIÓN / BLOQUEO INDEPENDIENTE POR MODO */}
      {canEdit && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] dark:bg-[#182230] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Botón de Validación / Bloqueo independiente para el modo actual */}
            <button
              type="button"
              onClick={() => void handleToggleModeValidationLock()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold shadow-sm transition ${
                isCurrentModeLocked
                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                  : 'border border-emerald-500/50 bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300'
              }`}
            >
              {isCurrentModeLocked ? (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>Validado y Bloqueado (Quitar validación)</span>
                </>
              ) : (
                <>
                  <LockOpen className="h-3.5 w-3.5" />
                  <span>Validar y bloquear este modo</span>
                </>
              )}
            </button>

            <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />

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
              disabled={devices.length < 1 || isCurrentModeLocked}
              onClick={() => {
                setEditingConnection(null);
                setDraftConnection(null);
                setConnectionModalOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 font-semibold text-sky-800 disabled:opacity-40 dark:text-sky-200"
            >
              <Cable className="h-3.5 w-3.5" />
              <span>Enlace</span>
            </button>

            <button
              type="button"
              disabled={isCurrentModeLocked}
              onClick={() => setShowBusAdder((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 font-semibold text-emerald-800 disabled:opacity-40 dark:text-emerald-200"
            >
              <Box className="h-3.5 w-3.5" />
              <span>Barra LAN</span>
            </button>

            <button
              type="button"
              disabled={isCurrentModeLocked}
              onClick={() => setRealisticManagerOpen(true)}
              title={
                activeViewMode === 'simple'
                  ? 'Cambiar iconos realistas de los equipos de esta instalación o añadir iconos libres sin dispositivo (ej. Nube WAN)'
                  : 'Incluir iconos realistas sin dispositivo asignado (ej. Nube WAN / Operador) para unirlos manualmente'
              }
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/45 bg-sky-500/15 px-2.5 py-1.5 font-bold text-sky-800 hover:bg-sky-500/25 disabled:opacity-40 dark:text-sky-200"
            >
              <Shapes className="h-3.5 w-3.5" />
              <span>
                {activeViewMode === 'simple'
                  ? 'Iconos 3D / Libres'
                  : 'Icono libre (WAN/3D)'}
              </span>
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

            {selectedGroupNodeForToolbar && (
              <button
                type="button"
                onClick={() =>
                  void handleCompactSingleCabinet(
                    selectedGroupNodeForToolbar.id.replace('group::', '')
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl bg-purple-600 px-2.5 py-1.5 font-bold text-white hover:bg-purple-500"
              >
                <AlignCenterHorizontal className="h-3.5 w-3.5" />
                <span>Ceñir y centrar armario</span>
              </button>
            )}

            {selectedPlantFrameNodeForToolbar && (
              <button
                type="button"
                onClick={() =>
                  void handleCompactPlantFrame(
                    selectedPlantFrameNodeForToolbar.id.replace('plant::', '')
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-500"
              >
                <AlignCenterHorizontal className="h-3.5 w-3.5" />
                <span>Ceñir recuadro de instalación</span>
              </button>
            )}

            <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" />

            <button
              type="button"
              disabled={devices.length === 0 || isCurrentModeLocked}
              onClick={handleClickSnapAlignButton}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              <AlignCenterHorizontal className="h-3.5 w-3.5" />
              <span>Ajustar</span>
            </button>

            <button
              type="button"
              disabled={devices.length === 0 || isCurrentModeLocked}
              onClick={() => setAutoOrderDialogOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-sky-500/50 bg-sky-500/15 px-2.5 py-1.5 font-semibold text-sky-900 transition hover:bg-sky-500/25 disabled:opacity-40 dark:text-sky-200"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Auto-ordenar</span>
            </button>

            <button
              type="button"
              disabled={devices.length < 2 || isCurrentModeLocked}
              onClick={() => void handleGenerateAutoConnections()}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 font-semibold text-amber-900 transition hover:bg-amber-500/25 disabled:opacity-40 dark:text-amber-200"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Unir red auto</span>
            </button>

            {suggestedLinksCount > 0 && !isCurrentModeLocked && (
              <>
                <button
                  type="button"
                  onClick={() => void handleValidateAllSuggested()}
                  title="Confirmar y validar todas las sugerencias automáticas de unión"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1.5 font-semibold text-emerald-900 transition hover:bg-emerald-500/25 dark:text-emerald-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Validar sugerencias ({suggestedLinksCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmClearSuggestedOpen(true)}
                  className="inline-flex items-center gap-1 rounded-xl border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 font-semibold text-red-700 transition hover:bg-red-500/25 dark:text-red-300"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span>Quitar sugerencias ({suggestedLinksCount})</span>
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isCurrentModeLocked}
              onClick={() => setBoxSelectMode((v) => !v)}
              title="Selección múltiple por recuadro"
              className={`rounded-lg border p-1.5 disabled:opacity-40 ${
                boxSelectMode
                  ? 'border-purple-500 bg-purple-500/20 text-purple-800 dark:text-purple-200'
                  : 'border-slate-300 bg-white text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300'
              }`}
            >
              <MousePointerSquareDashed className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={
                isCurrentModeLocked || !undoState || undoState.past.length === 0
              }
              onClick={() => void handleUndo()}
              title="Deshacer en esquema (Ctrl+Z)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 disabled:opacity-40 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={
                isCurrentModeLocked ||
                !undoState ||
                undoState.future.length === 0
              }
              onClick={() => void handleRedo()}
              title="Rehacer en esquema (Ctrl+Y)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 disabled:opacity-40 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleCopySelection}
              title="Copiar (Ctrl+C)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!clipboard || isCurrentModeLocked}
              onClick={() => void handlePasteSelection()}
              title="Pegar (Ctrl+V)"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 disabled:opacity-40 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* AVISO CERRABLE CON X CUANDO HAY DISPOSITIVOS CREADOS MIENTRAS ESTE MODO ESTÁ BLOQUEADO */}
      {showLockedUnconfBanner && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              Hay {lockedUnconfiguredIdsForMode.length} dispositivo(s) sin configurar colocados en la parte inferior porque este modo de esquema está bloqueado por validación.
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              setDismissedLockedBannerModes((prev) => ({
                ...prev,
                [activeViewMode]: true,
              }))
            }
            aria-label="Cerrar aviso"
            className="rounded-lg p-1 hover:bg-amber-500/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* AVISO CLICABLE NO BLOQUEANTE DE VIGILANCIA DE IPS REPETIDAS ENTRE PLANTAS INTERCONECTADAS */}
      {crossPlantDuplicateIpSummary.length > 0 && !dismissedSharedIpAlert && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/45 bg-amber-500/10 px-4 py-2 text-xs text-amber-950 transition hover:border-amber-500/75 hover:bg-amber-500/15 dark:text-amber-200"
        >
          <button
            type="button"
            onClick={() => setSharedIpModalOpen(true)}
            title="Haz clic para abrir el detalle de IPs repetidas entre plantas y editarlas si es necesario"
            className="flex flex-1 cursor-pointer items-center gap-2 text-left"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>Vigilancia de red compartida:</strong> detectada(s){' '}
              {crossPlantDuplicateIpSummary.length} IP(s) repetidas entre plantas
              interconectadas ({crossPlantDuplicateIpSummary.slice(0, 3).join(' · ')}
              {crossPlantDuplicateIpSummary.length > 3 ? '…' : ''}). Se permiten en
              el sistema, pero verifica que no colisionen en la misma VLAN.{' '}
              <span className="font-bold underline">
                Revisar / Editar IPs ↗
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setDismissedSharedIpAlert(true)}
            className="rounded-lg p-1 hover:bg-amber-500/20"
            aria-label="Ocultar aviso de IP compartida"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* CHECKS INDEPENDIENTES DEL MODO ACTUAL (jamás cambian a otro modo ni afectan a los otros 2) */}
      {diagram && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              Capas de este modo ({activeViewMode === 'simple' ? 'Simple' : activeViewMode === 'without_cabinets' ? 'Sin armarios' : 'Con armarios'}):
            </span>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showDeviceNames}
                onChange={(e) =>
                  void handleToggleLayerInCurrentMode({
                    showDeviceNames: e.target.checked,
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
                  void handleToggleLayerInCurrentMode({
                    showDeviceIps: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>IPs</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={activeModeFlags.showInterfaces && showLineLabels}
                onChange={(e) =>
                  void handleToggleLayerInCurrentMode({
                    showInterfaces: e.target.checked,
                    showLineLabels: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>ETH / Texto en líneas</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={activeModeFlags.showVlans}
                onChange={(e) =>
                  void handleToggleLayerInCurrentMode({
                    showVlans: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>VLANs</span>
            </label>

            {isInterconnectedView && activePlantIds.length > 1 && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={activeModeFlags.showPlantFrames !== false}
                  onChange={(e) =>
                    void handleToggleLayerInCurrentMode({
                      showPlantFrames: e.target.checked,
                    })
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
                />
                <span>Marcos plantas</span>
              </label>
            )}

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={activeModeFlags.showNatIps}
                onChange={(e) =>
                  void handleToggleLayerInCurrentMode({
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
                checked={activeModeFlags.showSuggestedLinks}
                onChange={(e) =>
                  void handleToggleLayerInCurrentMode({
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
                  void handleToggleLayerInCurrentMode({
                    showUnconnectedDevices: e.target.checked,
                  })
                }
                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-500"
              />
              <span>Sin conexión</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            {isCurrentModeLocked && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-0.5 font-bold text-amber-700 dark:text-amber-300">
                <Lock className="h-3 w-3" />
                <span>Modo validado (bloqueado)</span>
              </span>
            )}

            {hiddenCount > 0 && canMoveTopology && (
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

      {showBusAdder && canMoveTopology && diagram && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-[#182230] p-3 text-xs">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Insertar barra horizontal de segmento VLAN:
          </span>
          <select
            value={selectedBusNetId}
            onChange={(e) => setSelectedBusNetId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
              );
              setShowBusAdder(false);
            }}
            className="rounded-lg bg-emerald-500 px-3 py-1 font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Añadir al plano
          </button>
        </div>
      )}

      <FloatingTopNotice
        message={feedback}
        variant={
          feedback &&
          (feedback.startsWith('No puedes') ||
            feedback.includes('ocupado') ||
            feedback.includes('bloqueado'))
            ? 'warning'
            : 'success'
        }
        durationMs={feedback === 'Restaurado' ? 3000 : 6000}
        onClose={() => setFeedback(null)}
      />

      {devices.length === 0 ? (
        <section className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-[#223042] dark:bg-[#121a24]">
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
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:border-[#2a3a4e] dark:text-slate-200"
            >
              <span>Ir al Inventario de la planta</span>
            </Link>
          </div>
        </section>
      ) : (
        <div
          ref={canvasWrapperRef}
          onPointerDownCapture={(e) => {
            canvasPointerDownPosRef.current = {
              x: e.clientX,
              y: e.clientY,
              dragged: false,
            };
          }}
          onPointerMoveCapture={(e) => {
            const start = canvasPointerDownPosRef.current;
            if (!start || start.dragged) return;
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) {
              start.dragged = true;
            }
          }}
          onPointerUpCapture={() => {
            const start = canvasPointerDownPosRef.current;
            canvasPointerDownPosRef.current = null;
            if (start?.dragged) {
              suppressEdgeClickUntilRef.current = Math.max(
                suppressEdgeClickUntilRef.current,
                Date.now() + 260
              );
            }
          }}
          className="pspnet-diagram-canvas relative h-[68vh] min-h-[530px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100/70 shadow-inner dark:border-[#223042] dark:bg-[#0b1118]"
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={handleConnect}
            nodesDraggable={canMoveTopology}
            nodesConnectable={canMoveTopology}
            edgesReconnectable={canMoveTopology}
            onReconnectStart={() => {
              isReconnectingEdgeRef.current = true;
              suppressEdgeClickUntilRef.current = Date.now() + 700;
            }}
            onReconnect={(oldEdge, newConn) => {
              suppressEdgeClickUntilRef.current = Date.now() + 700;
              void handleReconnectEdge(oldEdge, newConn);
            }}
            onReconnectEnd={() => {
              isReconnectingEdgeRef.current = false;
              suppressEdgeClickUntilRef.current = Date.now() + 450;
            }}
            reconnectRadius={24}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            colorMode={theme}
            selectionOnDrag={canMoveTopology && boxSelectMode}
            panOnDrag={!canMoveTopology || !boxSelectMode}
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
              if (!canMoveTopology) return;
              if (draggedNode.id.startsWith('plant::')) {
                const pId = draggedNode.id.replace('plant::', '');
                const memberIds = new Set<string>([
                  ...devices
                    .filter((d) => d.installationId === pId && !d.isHidden)
                    .map((d) => d.id),
                  ...groups
                    .filter((g) => g.installationId === pId && !g.hidden)
                    .map((g) => `group::${g.id}`),
                ]);
                groupDragStartRef.current = {
                  groupId: draggedNode.id,
                  lastX: draggedNode.position.x,
                  lastY: draggedNode.position.y,
                  memberIds,
                };
              } else if (draggedNode.id.startsWith('group::')) {
                const grpId = draggedNode.id.replace('group::', '');
                const memberIds = new Set(
                  devices
                    .filter((d) => d.groupId === grpId && !d.isHidden)
                    .map((d) => d.id)
                );
                groupDragStartRef.current = {
                  groupId: draggedNode.id,
                  lastX: draggedNode.position.x,
                  lastY: draggedNode.position.y,
                  memberIds,
                };
              } else {
                groupDragStartRef.current = null;
              }
            }}
            onNodeDragStop={(_evt, draggedNode, allDraggedNodes) => {
              if (!canMoveTopology) return;
              const tracker = groupDragStartRef.current;
              groupDragStartRef.current = null;

              if (
                tracker &&
                (draggedNode.id.startsWith('group::') ||
                  draggedNode.id.startsWith('plant::'))
              ) {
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
              if (
                isReconnectingEdgeRef.current ||
                Date.now() < suppressEdgeClickUntilRef.current
              ) {
                return;
              }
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
            <div className="pointer-events-none absolute top-3 right-3 z-20 max-w-xs rounded-xl border border-slate-300 bg-white/95 p-3 text-xs shadow-lg dark:border-[#2a3a4e] dark:bg-[#121a24]">
              <span className="block font-bold text-slate-900 dark:text-white">
                {hoveredDevice.name}
              </span>
              {hoveredDevice.serialNumber && (
                <span className="block font-mono text-[10px] text-slate-500 dark:text-slate-400">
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
            if (isCurrentModeLocked) {
              // Volver a mostrar el banner cerrable informando que el equipo nuevo quedó abajo sin unir
              setDismissedLockedBannerModes((prev) => ({
                ...prev,
                [activeViewMode]: false,
              }));
            } else {
              const updated = await diagramRepository.runAutoLayout(
                diagram.id,
                {
                  viewMode: activeViewMode,
                  preserveManualHandles: true,
                }
              );
              setUndoState((prev) =>
                prev ? pushUndoSnapshot(prev, extractSnapshot(updated)) : null
              );
              setTimeout(() => {
                void reactFlow.fitView({ padding: 0.12, duration: 320 });
              }, 80);
            }
          }
          setFeedback(
            summary ??
              (editingDevice
                ? 'Dispositivo actualizado.'
                : isCurrentModeLocked
                  ? 'Dispositivo creado abajo sin unir porque este modo de esquema está bloqueado.'
                  : 'Nuevo dispositivo incorporado y auto-ordenado en este modo.')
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
        diagramId={diagram?.id}
        activeViewMode={activeViewMode}
        currentEdgeStyle={
          diagram && editingConnection
            ? getDiagramModeEdgeLayouts(diagram, activeViewMode)[
                editingConnection.id
              ]?.styleOverride
            : undefined
        }
        onDiagramUpdated={(upd) => {
          setDiagram(upd);
          setUndoState((prev) =>
            prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
          );
        }}
        readOnly={readOnly}
        onClose={() => {
          setConnectionModalOpen(false);
          setEditingConnection(null);
          setDraftConnection(null);
        }}
        onSaved={(msg) => setFeedback(msg)}
      />

      {snapAdjustDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#223042] dark:bg-[#121a24]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Ajustar alineación del esquema
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              ¿Quieres acercar y centrar proporcionalmente los dispositivos dentro de cada armario y ceñir el recuadro de los armarios a su contenido?
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setSnapAdjustDialogOpen(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void executeSnapAlign(false)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-800 dark:border-[#2a3a4e] dark:text-slate-200"
              >
                No, sólo alinear dispositivos
              </button>
              <button
                type="button"
                onClick={() => void executeSnapAlign(true)}
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Sí, centrar y ceñir armarios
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
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#223042] dark:bg-[#121a24]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Auto-ordenar modo actual ({activeViewMode === 'simple' ? 'Simple' : activeViewMode === 'with_cabinets' ? 'Con Armarios' : 'Sin Armarios'})
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Elige si deseas conservar exactamente las posiciones actuales donde has colocado los equipos (recalculando sólo los puntos de unión más óptimos sin cruces) o recolocar todo el esquema:
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void handleOptimizeConnectionsKeepingPositions()}
                className="w-full rounded-xl bg-sky-600 px-4 py-2.5 text-left text-xs font-bold text-white transition hover:bg-sky-500"
              >
                1. Auto-ordenar uniones respetando las posiciones actuales de los dispositivos
              </button>
              <button
                type="button"
                onClick={() => void handleRunAutoOrderChoice(false)}
                className="w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-left text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                2. Reordenar posiciones de dispositivos y recalcular puntos de unión óptimos
              </button>
              <button
                type="button"
                onClick={() => void handleRunAutoOrderChoice(true)}
                className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-left text-xs font-bold text-emerald-800 transition hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                3. Reordenar posiciones respetando los puntos manuales ya fijados
              </button>
            </div>
            <div className="mt-4 flex justify-end border-t border-slate-200 pt-3 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setAutoOrderDialogOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-1.5 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {deviceToDeleteFromDiagram && (
        <ConfirmDialog
          open
          requireChallengeCode
          title={`Eliminar «${deviceToDeleteFromDiagram.name}» desde el esquema`}
          description={`Se eliminará «${deviceToDeleteFromDiagram.name}» del esquema y del inventario junto con sus enlaces e IPs.`}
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

      {diagram && (
        <DiagramRealisticIconsModal
          open={realisticManagerOpen}
          activeViewMode={activeViewMode}
          diagram={diagram}
          devices={devices}
          parkClusters={parkClustersForSimpleModal}
          suppressedClusterMemberIds={autoClusterInfo.suppressedAutoMemberIds}
          settings={appSettings}
          onDiagramUpdated={(upd) => {
            setDiagram(upd);
            setUndoState((prev) =>
              prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
            );
          }}
          onFeedback={(msg) => setFeedback(msg)}
          onClose={() => setRealisticManagerOpen(false)}
        />
      )}

      <FreeLinkStyleModal
        open={editingFreeLink !== null}
        diagram={diagram}
        freeLink={editingFreeLink}
        activeViewMode={activeViewMode}
        defaultFreeLinkColorHex={appSettings?.freeLinkDefaultColorHex ?? '#0ea5e9'}
        readOnly={readOnly}
        onDiagramUpdated={(upd) => {
          setDiagram(upd);
          setUndoState((prev) =>
            prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
          );
        }}
        onFeedback={(msg) => setFeedback(msg)}
        onClose={() => setEditingFreeLink(null)}
      />

      <SharedIpConflictsModal
        open={sharedIpModalOpen}
        conflictGroups={sharedIpConflictGroups}
        readOnly={readOnly}
        onClose={() => setSharedIpModalOpen(false)}
        onOpenDeviceAddressing={(dev) => setAddressingDevice(dev)}
        onFeedback={(msg) => setFeedback(msg)}
      />

      <CabinetStyleModal
        open={editingCabinetGroup !== null}
        diagram={diagram}
        targetGroup={editingCabinetGroup}
        allGroupsInDiagram={groups.filter((g) => !g.hidden)}
        defaultColorHex={appSettings?.cabinetDefaultColorHex ?? '#a855f7'}
        defaultBorderStyle={appSettings?.cabinetDefaultBorderStyle ?? 'dashed'}
        readOnly={readOnly}
        onDiagramUpdated={(upd) => {
          setDiagram(upd);
          setUndoState((prev) =>
            prev ? pushUndoSnapshot(prev, extractSnapshot(upd)) : null
          );
        }}
        onFeedback={(msg) => setFeedback(msg)}
        onClose={() => setEditingCabinetGroup(null)}
      />

      <ConfirmDialog
        open={confirmClearSuggestedOpen}
        requireChallengeCode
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
            Modos independientes (Con armarios, Sin armarios y Simple), validación con bloqueo por modo y Switch Multi-VLAN.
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
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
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
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-[#223042] dark:bg-[#121a24]">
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
            focusDeviceId={searchParams.get('focusDeviceId') ?? undefined}
            onFocusDeviceConsumed={() => {
              if (searchParams.has('focusDeviceId')) {
                const next = new URLSearchParams(searchParams);
                next.delete('focusDeviceId');
                setSearchParams(next, { replace: true });
              }
            }}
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
