import { DEFAULT_AUX_TABLE_COLUMNS } from '../../domain/models/catalogs';
import type {
  BusSegmentVisual,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  EdgeLayoutEntry,
  NodeLayoutEntry,
} from '../../domain/models/entities';
import {
  computeDeterministicAutoLayout,
  computeExpandedGroupEnvelope,
  computeSnapAlignAdjustment,
} from '../../domain/topology/topologyEngine';
import { resolveNetworkColor } from '../../domain/ipv4/ipv4Engine';
import { generateId, nowIso } from '../../utils/id';
import { sanitizeText } from '../../utils/sanitize';
import { db, type PSPnetDatabase } from '../db';
import {
  getSnapshotTransactionTables,
  markPendingReviewIfValidated,
} from './versioningHelper';

export interface ClipboardDeviceItem {
  sourceDeviceId: string;
  offsetX: number;
  offsetY: number;
}

export interface DiagramClipboardPayload {
  copiedAt: string;
  items: ClipboardDeviceItem[];
}

export class DiagramRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async getOrCreatePrimaryDiagram(installationId: string): Promise<Diagram> {
    const existingList = await this.database.diagrams
      .where('installationId')
      .equals(installationId)
      .toArray();

    const primary = existingList.find((d) => d.isPrimary) ?? existingList[0];
    if (primary) {
      return {
        ...primary,
        viewMode: primary.viewMode ?? 'with_cabinets',
        autoAdjustRouting: primary.autoAdjustRouting ?? true,
        nodeLayoutsNoCabinets: primary.nodeLayoutsNoCabinets ?? {},
        layerFlags: {
          ...primary.layerFlags,
          simpleMode: primary.layerFlags.simpleMode ?? false,
          showDeviceNames: primary.layerFlags.showDeviceNames ?? true,
          showDeviceIps: primary.layerFlags.showDeviceIps ?? true,
          showLineLabels: primary.layerFlags.showLineLabels ?? true,
          showUnconnectedDevices:
            primary.layerFlags.showUnconnectedDevices ?? true,
        },
      };
    }

    this.database.assertWritable();
    const inst = await this.database.installations.get(installationId);
    if (!inst) {
      throw new Error('La instalación solicitada no existe.');
    }

    const now = nowIso();
    const created: Diagram = {
      id: generateId(),
      installationId,
      name: `Esquema principal — ${inst.name}`,
      isPrimary: true,
      viewport: { x: 0, y: 0, zoom: 0.85 },
      viewMode: 'with_cabinets',
      autoAdjustRouting: true,
      nodeLayouts: {},
      nodeLayoutsNoCabinets: {},
      busSegments: [],
      edgeLayouts: {},
      auxTableConfig: {
        visible: false,
        x: 40,
        y: 40,
        width: 640,
        height: 270,
        columns: [...DEFAULT_AUX_TABLE_COLUMNS],
      },
      layerFlags: {
        simpleMode: false,
        showDeviceNames: true,
        showDeviceIps: true,
        showLineLabels: true,
        showVlans: true,
        showInterfaces: true,
        showSuggestedLinks: true,
        showNatIps: true,
        showUnconnectedDevices: true,
      },
      createdAt: now,
      updatedAt: now,
    };

    await this.database.diagrams.add(created);
    return created;
  }

  async saveViewport(
    diagramId: string,
    viewport: { x: number; y: number; zoom: number }
  ): Promise<void> {
    if (this.database.isReadOnly()) return;
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) return;

    await this.database.diagrams.put({
      ...existing,
      viewport: {
        x: Math.round(viewport.x * 100) / 100,
        y: Math.round(viewport.y * 100) / 100,
        zoom: Math.round(viewport.zoom * 1000) / 1000,
      },
      updatedAt: nowIso(),
    });
  }

  async setViewMode(
    diagramId: string,
    viewMode: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const updated: Diagram = {
      ...existing,
      viewMode,
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async setAutoAdjustRouting(
    diagramId: string,
    autoAdjustRouting: boolean
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const updated: Diagram = {
      ...existing,
      autoAdjustRouting,
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async saveEdgeManualHandles(
    diagramId: string,
    connectionId: string,
    handles: {
      manualSourceHandle?: string;
      manualTargetHandle?: string;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const prevEdge: EdgeLayoutEntry = existing.edgeLayouts[connectionId] ?? {
      connectionId,
    };

    const updated: Diagram = {
      ...existing,
      edgeLayouts: {
        ...existing.edgeLayouts,
        [connectionId]: {
          ...prevEdge,
          ...(handles.manualSourceHandle !== undefined
            ? { manualSourceHandle: handles.manualSourceHandle }
            : {}),
          ...(handles.manualTargetHandle !== undefined
            ? { manualTargetHandle: handles.manualTargetHandle }
            : {}),
        },
      },
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  /**
   * Guarda posiciones y/o tamaños manuales (armarios rectangulares/cuadrados, ancho de Barra Switch, nodos)
   * en el mapa correspondiente al modo activo (`with_cabinets` vs `without_cabinets`), manteniéndolos independientes.
   */
  async updateNodePositions(
    diagramId: string,
    updates: Array<{
      entityId: string;
      entityKind: NodeLayoutEntry['entityKind'];
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      manualSize?: boolean;
    }>,
    targetViewMode?: DiagramCabinetViewMode
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.diagrams.get(diagramId);
        if (!existing) {
          throw new Error('No se encontró el esquema a actualizar.');
        }

        const mode = targetViewMode ?? existing.viewMode ?? 'with_cabinets';
        const baseMap =
          mode === 'without_cabinets'
            ? { ...(existing.nodeLayoutsNoCabinets ?? {}) }
            : { ...existing.nodeLayouts };

        const nextBuses = existing.busSegments.map((b) => ({ ...b }));

        for (const item of updates) {
          const prev = baseMap[item.entityId];
          const rx = item.x !== undefined ? Math.round(item.x) : prev?.x ?? 120;
          const ry = item.y !== undefined ? Math.round(item.y) : prev?.y ?? 120;
          const rw =
            item.width !== undefined ? Math.round(item.width) : prev?.width;
          const rh =
            item.height !== undefined ? Math.round(item.height) : prev?.height;

          if (item.entityKind === 'bus') {
            const busIdx = nextBuses.findIndex((b) => b.id === item.entityId);
            if (busIdx >= 0) {
              nextBuses[busIdx] = {
                ...nextBuses[busIdx],
                x: rx,
                y: ry,
                ...(rw !== undefined ? { width: rw } : {}),
              };
            }
          }

          const nextManualSize =
            item.manualSize !== undefined
              ? item.manualSize
              : item.width !== undefined || item.height !== undefined
                ? true
                : prev?.manualSize ?? false;

          baseMap[item.entityId] = {
            entityId: item.entityId,
            entityKind: item.entityKind,
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            manualSize: nextManualSize,
            hidden: prev?.hidden ?? false,
          };
        }

        // Si se movió manualmente un dispositivo dentro de un armario en vista Con armarios, ajustar el cuadro del armario para que siga permaneciendo dentro
        if (
          mode === 'with_cabinets' &&
          updates.some((u) => u.entityKind === 'device' && (u.x !== undefined || u.y !== undefined))
        ) {
          const allDevs = await this.database.devices
            .where('installationId')
            .equals(existing.installationId)
            .toArray();
          const touchedGroupIds = new Set<string>();
          for (const u of updates) {
            if (u.entityKind === 'device') {
              const dv = allDevs.find((d) => d.id === u.entityId);
              if (dv?.groupId) touchedGroupIds.add(dv.groupId);
            }
          }
          const allConns = await this.database.connections
            .where('installationId')
            .equals(existing.installationId)
            .toArray();
          const degMap = new Map<string, number>();
          for (const c of allConns) {
            degMap.set(c.sourceDeviceId, (degMap.get(c.sourceDeviceId) ?? 0) + 1);
            degMap.set(c.targetDeviceId, (degMap.get(c.targetDeviceId) ?? 0) + 1);
          }
          const childCountMap = new Map<string, number>();
          for (const d of allDevs) {
            if (d.parentDeviceId) {
              childCountMap.set(
                d.parentDeviceId,
                (childCountMap.get(d.parentDeviceId) ?? 0) + 1
              );
            }
          }

          for (const gId of touchedGroupIds) {
            const grp = await this.database.groups.get(gId);
            if (grp && !grp.collapsed && !grp.hidden) {
              const env = computeExpandedGroupEnvelope({
                groupId: gId,
                devices: allDevs,
                layouts: baseMap,
                degMap,
                childCountMap,
              });
              if (env) {
                baseMap[gId] = env;
              }
            }
          }
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Modificación de disposición o tamaño en esquema'
        );

        updated = {
          ...existing,
          ...(mode === 'without_cabinets'
            ? { nodeLayoutsNoCabinets: baseMap }
            : { nodeLayouts: baseMap }),
          busSegments: nextBuses,
          updatedAt: nowIso(),
        };
        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  async applyLayoutStateSnapshot(
    diagramId: string,
    snapshot: {
      nodeLayouts: Record<string, NodeLayoutEntry>;
      nodeLayoutsNoCabinets?: Record<string, NodeLayoutEntry>;
      edgeLayouts?: Record<string, EdgeLayoutEntry>;
      busSegments: BusSegmentVisual[];
      layerFlags?: Diagram['layerFlags'];
      auxTableConfig?: Diagram['auxTableConfig'];
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.diagrams.get(diagramId);
        if (!existing) {
          throw new Error('Esquema no encontrado.');
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Restauración de paso visual en esquema (Deshacer/Rehacer)'
        );

        updated = {
          ...existing,
          nodeLayouts: snapshot.nodeLayouts,
          nodeLayoutsNoCabinets:
            snapshot.nodeLayoutsNoCabinets ?? existing.nodeLayoutsNoCabinets,
          edgeLayouts: snapshot.edgeLayouts ?? existing.edgeLayouts,
          busSegments: snapshot.busSegments,
          layerFlags: snapshot.layerFlags ?? existing.layerFlags,
          auxTableConfig: snapshot.auxTableConfig ?? existing.auxTableConfig,
          updatedAt: nowIso(),
        };
        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  async updateLayerFlags(
    diagramId: string,
    patch: Partial<Diagram['layerFlags']>
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const updated: Diagram = {
      ...existing,
      layerFlags: { ...existing.layerFlags, ...patch },
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async updateAuxTableConfig(
    diagramId: string,
    patch: Partial<Diagram['auxTableConfig']>
  ): Promise<Diagram> {
    this.database.assertWritable();
    const existing = await this.database.diagrams.get(diagramId);
    if (!existing) throw new Error('Esquema no encontrado.');

    const updated: Diagram = {
      ...existing,
      auxTableConfig: { ...existing.auxTableConfig, ...patch },
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  async addBusSegment(
    diagramId: string,
    params: {
      networkId?: string;
      label?: string;
      color?: string;
      x?: number;
      y?: number;
      width?: number;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      [
        ...getSnapshotTransactionTables(this.database),
        this.database.appSettings,
      ],
      async () => {
        const existing = await this.database.diagrams.get(diagramId);
        if (!existing) throw new Error('Esquema no encontrado.');

        const settings = await this.database.appSettings.get('global');
        const rules = settings?.subnetColorRules ?? [];

        let resolvedLabel = sanitizeText(params.label) || 'Segmento LAN / VLAN';
        let resolvedColor = sanitizeText(params.color) || '#22c55e';

        if (params.networkId) {
          const net = await this.database.networks.get(params.networkId);
          if (net) {
            resolvedLabel =
              sanitizeText(params.label) ||
              `${net.vlanId ? `VLAN ${net.vlanId} · ` : ''}${net.name} (${net.cidr})`;
            resolvedColor =
              sanitizeText(params.color) ||
              resolveNetworkColor(net.cidr, rules, net.colorOverride);
          }
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Adición de barra de segmento «${resolvedLabel}»`
        );

        const busId = `bus-${generateId()}`;
        const busX = params.x ?? 220;
        const busY = params.y ?? 260 + existing.busSegments.length * 140;
        const busWidth = params.width ?? 640;

        const newBus: BusSegmentVisual = {
          id: busId,
          networkId: params.networkId,
          label: resolvedLabel,
          color: resolvedColor,
          x: busX,
          y: busY,
          width: busWidth,
        };

        updated = {
          ...existing,
          busSegments: [...existing.busSegments, newBus],
          nodeLayouts: {
            ...existing.nodeLayouts,
            [busId]: {
              entityId: busId,
              entityKind: 'bus',
              x: busX,
              y: busY,
              width: busWidth,
              height: 44,
            },
          },
          updatedAt: nowIso(),
        };

        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  async removeBusSegment(diagramId: string, busId: string): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.diagrams.get(diagramId);
        if (!existing) throw new Error('Esquema no encontrado.');

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Eliminación de barra de segmento VLAN en esquema'
        );

        const nextLayouts = { ...existing.nodeLayouts };
        delete nextLayouts[busId];

        updated = {
          ...existing,
          busSegments: existing.busSegments.filter((b) => b.id !== busId),
          nodeLayouts: nextLayouts,
          updatedAt: nowIso(),
        };
        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  /**
   * Auto-ordena el esquema de la vista activa (`with_cabinets` o `without_cabinets`) de forma independiente,
   * permitiendo elegir si se respetan los puntos de conexión manuales o se recalculan automáticamente.
   */
  async runAutoLayout(
    diagramId: string,
    opts?: {
      viewMode?: DiagramCabinetViewMode;
      preserveManualHandles?: boolean;
    }
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.diagrams.get(diagramId);
        if (!existing) throw new Error('Esquema no encontrado.');

        const mode = opts?.viewMode ?? existing.viewMode ?? 'with_cabinets';
        const preserveHandles = opts?.preserveManualHandles ?? false;

        const [devices, groups, connections] = await Promise.all([
          this.database.devices
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.groups
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.connections
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
        ]);

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          `Auto-ordenación aplicada en vista «${mode === 'with_cabinets' ? 'Con armarios' : 'Sin armarios'}»`
        );

        const currentMap =
          mode === 'without_cabinets'
            ? existing.nodeLayoutsNoCabinets ?? {}
            : existing.nodeLayouts;

        const rawComputed = computeDeterministicAutoLayout({
          devices,
          groups,
          connections,
          existingLayouts: currentMap,
          options: { viewMode: mode },
        });
        const fineAligned = computeSnapAlignAdjustment({
          devices,
          groups,
          connections,
          currentLayouts: rawComputed.nodeLayouts,
          viewMode: mode,
        });
        const computed = { nodeLayouts: fineAligned };

        let nextEdgeLayouts = { ...existing.edgeLayouts };
        if (!preserveHandles) {
          nextEdgeLayouts = {};
        }

        updated = {
          ...existing,
          viewMode: mode,
          ...(mode === 'without_cabinets'
            ? { nodeLayoutsNoCabinets: computed.nodeLayouts }
            : { nodeLayouts: computed.nodeLayouts }),
          edgeLayouts: nextEdgeLayouts,
          updatedAt: nowIso(),
        };

        await this.database.diagrams.put(updated);
        await this.database.changeLogs.add({
          id: generateId(),
          timestamp: nowIso(),
          installationId: existing.installationId,
          operation: 'update',
          entityType: 'diagram',
          entityId: existing.id,
          summary: `Auto-ordenación aplicada (${mode === 'with_cabinets' ? 'Con armarios' : 'Sin armarios'}, puntos manuales: ${preserveHandles ? 'respetados' : 'recalculados'}).`,
        });
      }
    );

    return updated;
  }

  /**
   * Ejecuta «Ajustar»: endereza líneas y centra puntos de conexión próximos SIN perder
   * la estructura general que el usuario ha organizado manualmente.
   */
  async runSnapAlignAdjustment(
    diagramId: string,
    targetViewMode?: DiagramCabinetViewMode,
    adjustCabinetsToo = true
  ): Promise<Diagram> {
    this.database.assertWritable();
    let updated!: Diagram;

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const existing = await this.database.diagrams.get(diagramId);
        if (!existing) throw new Error('Esquema no encontrado.');

        const mode = targetViewMode ?? existing.viewMode ?? 'with_cabinets';
        const [devices, groups, connections] = await Promise.all([
          this.database.devices
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.groups
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
          this.database.connections
            .where('installationId')
            .equals(existing.installationId)
            .toArray(),
        ]);

        const currentMap =
          mode === 'without_cabinets'
            ? existing.nodeLayoutsNoCabinets ?? {}
            : existing.nodeLayouts;

        const alignedMap = computeSnapAlignAdjustment({
          devices,
          groups,
          connections,
          currentLayouts: currentMap,
          viewMode: mode,
          adjustCabinetsToo,
        });

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Ajuste fino de alineación en esquema'
        );

        updated = {
          ...existing,
          ...(mode === 'without_cabinets'
            ? { nodeLayoutsNoCabinets: alignedMap }
            : { nodeLayouts: alignedMap }),
          edgeLayouts: {}, // Reoptimiza puntos de unión más próximos y rectos
          updatedAt: nowIso(),
        };

        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  async pasteDevicesToDiagram(
    diagramId: string,
    payload: DiagramClipboardPayload,
    anchorOffset = { dx: 48, dy: 48 }
  ): Promise<Device[]> {
    this.database.assertWritable();
    if (payload.items.length === 0) return [];

    const createdDevices: Device[] = [];

    await this.database.transaction(
      'rw',
      getSnapshotTransactionTables(this.database),
      async () => {
        const diagram = await this.database.diagrams.get(diagramId);
        if (!diagram) throw new Error('Esquema no encontrado.');

        await markPendingReviewIfValidated(
          this.database,
          diagram.installationId,
          `Pegado de ${payload.items.length} dispositivo(s) en esquema`
        );

        const now = nowIso();
        const nextLayouts = { ...diagram.nodeLayouts };
        const nextLayoutsNoCab = { ...(diagram.nodeLayoutsNoCabinets ?? {}) };

        for (const item of payload.items) {
          const srcDev = await this.database.devices.get(item.sourceDeviceId);
          if (!srcDev || srcDev.installationId !== diagram.installationId) {
            continue;
          }

          const newId = generateId();
          const cloned: Device = {
            ...srcDev,
            id: newId,
            serialNumber: undefined,
            customFields: { ...srcDev.customFields },
            createdAt: now,
            updatedAt: now,
          };
          await this.database.devices.add(cloned);
          createdDevices.push(cloned);

          const srcIfaces = await this.database.interfaces
            .where('deviceId')
            .equals(srcDev.id)
            .toArray();
          for (const iface of srcIfaces) {
            await this.database.interfaces.add({
              ...iface,
              id: generateId(),
              deviceId: newId,
              createdAt: now,
              updatedAt: now,
            });
          }

          const baseLayout = diagram.nodeLayouts[srcDev.id];
          const baseX = baseLayout?.x ?? 180 + item.offsetX;
          const baseY = baseLayout?.y ?? 160 + item.offsetY;

          nextLayouts[newId] = {
            entityId: newId,
            entityKind: 'device',
            x: Math.round(baseX + anchorOffset.dx),
            y: Math.round(baseY + anchorOffset.dy),
            hidden: false,
          };

          const baseNoCab = (diagram.nodeLayoutsNoCabinets ?? {})[srcDev.id];
          nextLayoutsNoCab[newId] = {
            entityId: newId,
            entityKind: 'device',
            x: Math.round((baseNoCab?.x ?? baseX) + anchorOffset.dx),
            y: Math.round((baseNoCab?.y ?? baseY) + anchorOffset.dy),
            hidden: false,
          };
        }

        await this.database.diagrams.put({
          ...diagram,
          nodeLayouts: nextLayouts,
          nodeLayoutsNoCabinets: nextLayoutsNoCab,
          updatedAt: now,
        });

        if (createdDevices.length > 0) {
          await this.database.changeLogs.add({
            id: generateId(),
            timestamp: now,
            installationId: diagram.installationId,
            operation: 'create',
            entityType: 'device',
            entityId: diagram.id,
            summary: `Pegados ${createdDevices.length} dispositivo(s) en el esquema e inventario.`,
          });
        }
      }
    );

    return createdDevices;
  }
}

export const diagramRepository = new DiagramRepository(db);
