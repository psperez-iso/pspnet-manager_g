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
  type Viewport,
} from '@xyflow/react';
import {
  Box,
  Cable,
  ClipboardPaste,
  Copy,
  Eye,
  LayoutGrid,
  Network as NetworkIcon,
  Plus,
  Redo2,
  Search,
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
  computeFallbackNodePosition,
  createUndoRedoState,
  pushUndoSnapshot,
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
  type GroupNodeData,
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
}> = ({ installationId, readOnly, hoverDelayMs, theme }) => {
  const reactFlow = useReactFlow();

  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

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

  // Modales contextuales sincronizados con el inventario real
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

  // Añadir barra Bus VLAN
  const [selectedBusNetId, setSelectedBusNetId] = useState<string>('');
  const [showBusAdder, setShowBusAdder] = useState(false);

  // Hover contextual con retardo configurable
  const hoverTimerRef = useRef<number | null>(null);
  const [hoveredDevice, setHoveredDevice] = useState<Device | null>(null);

  // Consultas vivas a IndexedDB (fuente única de verdad compartida con Inventario)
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

  // Asegurar que exista el esquema principal al entrar en la instalación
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

  // Callbacks estables para nodos y aristas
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
      setFeedback(
        'Dispositivo ocultado (conservado en inventario; puedes reactivarlo con «Mostrar ocultos»).'
      );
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
      setFeedback('Agrupación ocultada sin eliminar sus dispositivos.');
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

  // Construir grafo React Flow sincronizado con inventario + diagram.nodeLayouts
  useEffect(() => {
    if (!diagram) return;

    const rules = appSettings?.subnetColorRules ?? [];
    const netMap = new Map(networks.map((n) => [n.id, n]));
    const visibleGroups = groups.filter((g) => !g.hidden);
    const groupMap = new Map(groups.map((g) => [g.id, g]));
    const collapsedGroupIds = new Set(
      visibleGroups.filter((g) => g.collapsed).map((g) => g.id)
    );
    const hiddenGroupIds = new Set(
      groups.filter((g) => g.hidden).map((g) => g.id)
    );

    // Contar homónimos en la instalación
    const nameFreq = new Map<string, number>();
    const memberCountByGroup = new Map<string, number>();
    for (const dev of devices) {
      const k = normalizeForSearch(dev.name);
      nameFreq.set(k, (nameFreq.get(k) ?? 0) + 1);
      if (dev.groupId && !dev.isHidden) {
        memberCountByGroup.set(
          dev.groupId,
          (memberCountByGroup.get(dev.groupId) ?? 0) + 1
        );
      }
    }

    // Indexar interfaces e IPs por dispositivo
    const ifacesByDevice = new Map<
      string,
      Array<{ interfaceId: string; label: string; kind: string; vlanId?: number }>
    >();
    for (const iface of interfaces) {
      if (iface.hidden) continue;
      const list = ifacesByDevice.get(iface.deviceId) ?? [];
      list.push({
        interfaceId: iface.id,
        label: iface.portLabel ?? iface.name,
        kind: iface.kind,
        vlanId: iface.nativeVlanId,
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

    // 1. Nodos contenedor de grupos visibles (al fondo zIndex: -1)
    visibleGroups.forEach((grp, gIdx) => {
      const saved = diagram.nodeLayouts[grp.id];
      const x = saved?.x ?? 80 + (gIdx % 3) * 520;
      const y = saved?.y ?? 90 + Math.floor(gIdx / 3) * 340;
      const width = grp.collapsed ? 280 : saved?.width ?? 480;
      const height = grp.collapsed ? 84 : saved?.height ?? 290;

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

    // 2. Segmentos / Buses VLAN visuales (ej. VLAN ENEL / VLAN ISOTROL)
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

    // 3. Nodos de dispositivos visibles (excluyendo ocultos o pertenecientes a grupos ocultos/plegados)
    const visibleDeviceIds = new Set<string>();
    const groupMemberCounter = new Map<string, number>();
    let ungroupedCounter = 0;

    for (const dev of devices) {
      if (dev.isHidden) continue;
      if (dev.groupId && hiddenGroupIds.has(dev.groupId)) continue;
      if (dev.groupId && collapsedGroupIds.has(dev.groupId)) continue;
      if (diagram.nodeLayouts[dev.id]?.hidden) continue;

      visibleDeviceIds.add(dev.id);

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

      const devData: DeviceNodeData = {
        deviceId: dev.id,
        name: dev.name,
        role: dev.role,
        vendor: dev.vendor,
        groupName: dev.groupId ? groupMap.get(dev.groupId)?.name : undefined,
        isVirtual: dev.isVirtual,
        duplicateNameCount: nameFreq.get(normalizeForSearch(dev.name)) ?? 1,
        ipLines: ipsByDevice.get(dev.id) ?? [],
        portHandles: ifacesByDevice.get(dev.id) ?? [],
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

    // 4. Aristas de conexiones explícitas (ocultando sugeridas si showSuggestedLinks === false)
    const builtEdges: Edge[] = [];
    for (const conn of connections) {
      if (
        !diagram.layerFlags.showSuggestedLinks &&
        conn.validationState === 'suggested'
      ) {
        continue;
      }
      if (
        !visibleDeviceIds.has(conn.sourceDeviceId) ||
        !visibleDeviceIds.has(conn.targetDeviceId)
      ) {
        continue;
      }

      const srcHandles = ifacesByDevice.get(conn.sourceDeviceId) ?? [];
      const tgtHandles = ifacesByDevice.get(conn.targetDeviceId) ?? [];

      const hasSrcPortHandle =
        diagram.layerFlags.showInterfaces &&
        conn.sourceInterfaceId &&
        srcHandles.slice(0, 8).some((h) => h.interfaceId === conn.sourceInterfaceId);

      const hasTgtPortHandle =
        diagram.layerFlags.showInterfaces &&
        conn.targetInterfaceId &&
        tgtHandles.slice(0, 8).some((h) => h.interfaceId === conn.targetInterfaceId);

      const edgeData: TopologyEdgeData = {
        connectionId: conn.id,
        sourcePortLabel: conn.sourcePortLabel,
        targetPortLabel: conn.targetPortLabel,
        protocolLabel: conn.protocolLabel,
        label: conn.label,
        mediumType: conn.mediumType,
        validationState: conn.validationState,
        showInterfaces: diagram.layerFlags.showInterfaces,
        onSelectConnection: handleSelectConnection,
        onConfirmSuggested: handleConfirmSuggested,
      };

      builtEdges.push({
        id: conn.id,
        source: conn.sourceDeviceId,
        target: conn.targetDeviceId,
        sourceHandle: hasSrcPortHandle
          ? `out-${conn.sourceInterfaceId}`
          : 'default-out',
        targetHandle: hasTgtPortHandle
          ? `in-${conn.targetInterfaceId}`
          : 'default-in',
        type: 'portEdge',
        data: edgeData,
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
    devices,
    groups,
    interfaces,
    ipAddresses,
    networks,
    connections,
    appSettings,
    highlightedDeviceId,
    hoverDelayMs,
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

  // Guardar arrastre de 1 o múltiples nodos seleccionados y registrar paso Undo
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

  // Conectar arrastrando cable entre dos handles en el lienzo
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

  // Deshacer / Rehacer disposición visual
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

  // Copiar / Pegar selección múltiple de dispositivos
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
      `${selectedDeviceNodes.length} dispositivo(s) copiado(s) al portapapeles del esquema.`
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
    setFeedback(
      `Pegados ${pasted.length} dispositivo(s) con nuevos UUIDs (sincronizados en Inventario).`
    );
  }, [clipboard, diagram, installationId, readOnly]);

  // Atajos de teclado (Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+V) cuando no se está escribiendo en un input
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

  // Búsqueda rápida y centrado en el lienzo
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
          `${d.name} ${d.vendor} ${d.serialNumber ?? ''} ${ips} ${d.id}`
        ).includes(q);
      })
      .slice(0, 8);
  }, [devices, ipAddresses, searchTerm]);

  const handleLocateAndCenter = (devId: string) => {
    const targetNode = nodes.find((n) => n.id === devId);
    setHighlightedDeviceId(devId);
    setSearchTerm('');
    if (targetNode) {
      void reactFlow.setCenter(
        targetNode.position.x + 110,
        targetNode.position.y + 60,
        { zoom: 1.15, duration: 400 }
      );
    } else {
      setFeedback(
        'Ese dispositivo pertenece a un grupo actualmente plegado u oculto.'
      );
    }
  };

  // Mostrar todos los elementos ocultos (dispositivos y grupos)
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
    setFeedback('Todos los dispositivos y agrupaciones ocultos vuelven a mostrarse.');
  };

  // Filas sincronizadas para la tabla auxiliar del plano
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
          .map((i) => i.address)
          .join(', ');
        const nats = devIps
          .filter(
            (i) =>
              i.category === 'nat_corporate' || i.category === 'tso_telecontrol'
          )
          .map((i) => i.address)
          .join(', ');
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
          localIp: locals,
          natIp: nats,
          vlanLabel: vlans,
        };
      });
  }, [devices, groups, ipAddresses]);

  return (
    <div className="space-y-3">
      {/* Barra de herramientas del editor topológico */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-[#111921]">
        {/* Buscador y centrado */}
        <div className="relative min-w-[230px] flex-1 sm:max-w-xs">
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
                  <span className="font-mono text-[10px] text-slate-500">
                    #{dev.id.slice(0, 6)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Acciones de creación y edición topológica */}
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
            disabled={readOnly}
            onClick={() => setShowBusAdder((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
          >
            <Box className="h-3.5 w-3.5" />
            <span>Barra VLAN</span>
          </button>

          <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-800" />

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
            title="Ordenar automáticamente sin sobrescribir sin tu permiso"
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

      {/* Sub-barra de visibilidad de capas (VLANs, Interfaces, Sugeridos, NAT y Restaurar ocultos) */}
      {diagram && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2 text-xs dark:border-slate-800 dark:bg-[#111921]/80">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              Capas visibles (sin borrar datos):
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
              <span>Interfaces / Puertos ETH</span>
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
              <span>Mostrar {hiddenCount} elemento(s) oculto(s)</span>
            </button>
          )}
        </div>
      )}

      {/* Panel rápido para insertar Barra de segmento VLAN */}
      {showBusAdder && diagram && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Insertar barra horizontal de segmento VLAN (estilo Saso Plano):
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
      <div className="relative h-[68vh] min-h-[520px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100/70 shadow-inner dark:border-slate-800 dark:bg-[#090e13]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          colorMode={theme}
          selectionOnDrag={false}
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
          onNodeDragStop={(_evt, draggedNode, allDraggedNodes) => {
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

        {/* Ficha flotante contextual por hover con retardo configurable */}
        {hoveredDevice && (
          <div className="pointer-events-none absolute top-3 right-3 z-20 max-w-xs rounded-xl border border-slate-300 bg-white/95 p-3 text-xs shadow-lg backdrop-blur-sm dark:border-slate-700 dark:bg-[#111921]/95">
            <span className="block font-bold text-slate-900 dark:text-white">
              {hoveredDevice.name}
            </span>
            <span className="block font-mono text-[10px] text-slate-500">
              UUID: {hoveredDevice.id.slice(0, 12)}…
              {hoveredDevice.serialNumber
                ? ` · S/N: ${hoveredDevice.serialNumber}`
                : ''}
            </span>
            {hoveredDevice.notes && (
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {hoveredDevice.notes}
              </p>
            )}
            <span className="mt-1 block text-[10px] text-emerald-600 dark:text-emerald-400">
              Doble clic en el nodo para editar su ficha completa
            </span>
          </div>
        )}

        {/* Tabla auxiliar incrustada opcional (sincronizada y editable) */}
        {diagram && installation && (
          <div className="pointer-events-none absolute bottom-3 left-3 z-20">
            <DiagramAuxiliaryTable
              installationName={installation.name}
              config={diagram.auxTableConfig}
              rows={auxTableRows}
              readOnly={readOnly}
              onToggleColumn={(colId) => {
                const current = diagram.auxTableConfig.columns;
                const nextCols = current.includes(colId)
                  ? current.filter((c) => c !== colId)
                  : [...current, colId];
                void diagramRepository.updateAuxTableConfig(diagram.id, {
                  columns: nextCols,
                });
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

      {/* Pie informativo */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          Consejo: mantén pulsado <strong>Shift + clic</strong> para selección múltiple y movimiento conjunto. Arrastra desde cualquier puerto azul hacia otro verde para tender un enlace.
        </span>
        <span>
          Nodos activos: {nodes.length} · Enlaces visibles: {edges.length}
        </span>
      </div>

      {/* Modales compartidos con Inventario (100% misma entidad IndexedDB) */}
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
        onSaved={() => {
          setFeedback(
            editingDevice
              ? 'Dispositivo actualizado simultáneamente en esquema e inventario.'
              : 'Nuevo dispositivo creado en inventario e incorporado al esquema.'
          );
        }}
      />

      <DeviceAddressingModal
        open={addressingDevice !== null}
        device={addressingDevice}
        readOnly={readOnly}
        onClose={() => setAddressingDevice(null)}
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
        title="Aplicar auto-ordenación jerárquica"
        description="Se recalcularán las posiciones de los dispositivos y agrupaciones visibles según su jerarquía técnica (Routers/WAN → Firewalls → Switches → Servidores/SCADA → Equipos de campo). Podrás revertirlo inmediatamente con Deshacer (Ctrl+Z)."
        confirmLabel="Sí, auto-ordenar esquema"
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
          setFeedback('Auto-layout aplicado. Usa Deshacer si prefieres volver a las posiciones previas.');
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
            Topología interactiva sincronizada en tiempo real con el inventario local IndexedDB (nunca inventa enlaces por subred).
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
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Crea primero una instalación para inicializar su esquema principal de comunicaciones.
          </p>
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
          />
        </ReactFlowProvider>
      )}
    </div>
  );
};
