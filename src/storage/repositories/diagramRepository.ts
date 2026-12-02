import type {
  BusSegmentVisual,
  Device,
  Diagram,
  NodeLayoutEntry,
} from '../../domain/models/entities';
import { computeDeterministicAutoLayout } from '../../domain/topology/topologyEngine';
import { DEFAULT_AUX_TABLE_COLUMNS } from '../../domain/models/catalogs';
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
      return primary;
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
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodeLayouts: {},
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
        showVlans: true,
        showInterfaces: true,
        showSuggestedLinks: true,
        showNatIps: true,
      },
      createdAt: now,
      updatedAt: now,
    };

    await this.database.diagrams.add(created);
    return created;
  }

  /**
   * Guarda el viewport (pan/zoom) actual sin degradar el estado documental Validado
   * (desplazarse o hacer zoom para inspeccionar un plano no altera la ingeniería validada).
   */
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

  /**
   * Actualiza posiciones de uno o varios nodos (selección simple o movimiento conjunto múltiple).
   */
  async updateNodePositions(
    diagramId: string,
    updates: Array<{
      entityId: string;
      entityKind: NodeLayoutEntry['entityKind'];
      x: number;
      y: number;
      width?: number;
      height?: number;
    }>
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

        const nextLayouts: Record<string, NodeLayoutEntry> = {
          ...existing.nodeLayouts,
        };
        const nextBuses = existing.busSegments.map((b) => ({ ...b }));

        for (const item of updates) {
          const rx = Math.round(item.x);
          const ry = Math.round(item.y);

          if (item.entityKind === 'bus') {
            const busIdx = nextBuses.findIndex((b) => b.id === item.entityId);
            if (busIdx >= 0) {
              nextBuses[busIdx] = {
                ...nextBuses[busIdx],
                x: rx,
                y: ry,
                ...(item.width !== undefined ? { width: Math.round(item.width) } : {}),
              };
            }
          }

          const prev = nextLayouts[item.entityId];
          nextLayouts[item.entityId] = {
            entityId: item.entityId,
            entityKind: item.entityKind,
            x: rx,
            y: ry,
            width: item.width ?? prev?.width,
            height: item.height ?? prev?.height,
            hidden: prev?.hidden ?? false,
          };
        }

        await markPendingReviewIfValidated(
          this.database,
          existing.installationId,
          'Modificación de disposición topológica en esquema'
        );

        updated = {
          ...existing,
          nodeLayouts: nextLayouts,
          busSegments: nextBuses,
          updatedAt: nowIso(),
        };
        await this.database.diagrams.put(updated);
      }
    );

    return updated;
  }

  /**
   * Reemplaza de forma atómica el estado visual completo del esquema (usado por Deshacer / Rehacer).
   */
  async applyLayoutStateSnapshot(
    diagramId: string,
    snapshot: {
      nodeLayouts: Record<string, NodeLayoutEntry>;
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
    if (!existing) {
      throw new Error('Esquema no encontrado.');
    }

    const updated: Diagram = {
      ...existing,
      layerFlags: {
        ...existing.layerFlags,
        ...patch,
      },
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
    if (!existing) {
      throw new Error('Esquema no encontrado.');
    }

    const updated: Diagram = {
      ...existing,
      auxTableConfig: {
        ...existing.auxTableConfig,
        ...patch,
      },
      updatedAt: nowIso(),
    };
    await this.database.diagrams.put(updated);
    return updated;
  }

  /**
   * Añade una barra visual de segmento / Bus VLAN (al estilo Saso Plano: VLAN ENEL / VLAN ISOTROL).
   */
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
        if (!existing) {
          throw new Error('Esquema no encontrado.');
        }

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
        const busX = params.x ?? 180;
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
        if (!existing) {
          throw new Error('Esquema no encontrado.');
        }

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
   * Ejecuta auto-layout bajo demanda explícita del usuario y guarda las nuevas coordenadas.
   */
  async runAutoLayout(diagramId: string): Promise<Diagram> {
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
          'Aplicación manual de auto-layout en esquema'
        );

        const computed = computeDeterministicAutoLayout({
          devices,
          groups,
          connections,
          existingLayouts: existing.nodeLayouts,
        });

        updated = {
          ...existing,
          nodeLayouts: computed.nodeLayouts,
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
          summary: `Auto-ordenación aplicada manualmente sobre «${existing.name}» (${devices.filter((d) => !d.isHidden).length} dispositivos).`,
        });
      }
    );

    return updated;
  }

  /**
   * Pega dispositivos previamente copiados en el esquema creando registros reales en el inventario
   * (fuente única de verdad) con nuevo UUID, interfaces clonadas sin colisión de IP y desplazamiento visual.
   */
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
        if (!diagram) {
          throw new Error('Esquema no encontrado.');
        }

        await markPendingReviewIfValidated(
          this.database,
          diagram.installationId,
          `Pegado de ${payload.items.length} dispositivo(s) en esquema`
        );

        const now = nowIso();
        const nextLayouts = { ...diagram.nodeLayouts };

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

          // Clonar estructura de interfaces (sin clonar IPs para no provocar colisiones accidentales)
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
        }

        await this.database.diagrams.put({
          ...diagram,
          nodeLayouts: nextLayouts,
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
            summary: `Pegados ${createdDevices.length} dispositivo(s) en el esquema e inventario con nuevos UUIDs.`,
          });
        }
      }
    );

    return createdDevices;
  }
}

export const diagramRepository = new DiagramRepository(db);
