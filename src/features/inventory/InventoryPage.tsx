import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Cable,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderTree,
  Layers,
  Network as NetworkIcon,
  Pencil,
  Plus,
  Search,
  Server,
  Settings2,
  Shield,
  Stethoscope,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  DEFAULT_INVENTORY_COLUMNS,
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  INVENTORY_COLUMN_KEYS,
  INVENTORY_COLUMN_LABELS,
  IP_CATEGORY_LABELS,
  type DeviceRole,
  type InstallationType,
  type InventoryColumnKey,
} from '../../domain/models/catalogs';
import type { Device } from '../../domain/models/entities';
import { parseIpv4ToInt } from '../../domain/ipv4/ipv4Engine';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { networkRepository } from '../../storage/repositories/networkRepository';
import {
  deviceRepository,
  type DeviceListItem,
  type DeviceSearchFilters,
} from '../../storage/repositories/deviceRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { TablePaginationBar } from '../../components/ui/TablePaginationBar';
import { StatusBadge } from '../../components/ui/StatusBadge';
import {
  buildSortedRoleOptions,
  DeviceIconBadge,
  getDeviceEffectiveTextColor,
  getRoleDisplayLabel,
} from '../../components/ui/DeviceIconBadge';
import { GroupsManagerPanel } from './GroupsManagerPanel';
import { NetworksManagerPanel } from './NetworksManagerPanel';
import { DeviceFormModal } from './DeviceFormModal';
import { DeviceAddressingModal } from './DeviceAddressingModal';
import { InventoryExportModal } from './InventoryExportModal';
import { ClusterMembersModal } from './ClusterMembersModal';
import {
  InventorySummaryModals,
  type InventorySummaryModalKind,
} from './InventorySummaryModals';
import { db } from '../../storage/db';
import { useAppContext } from '../../app/AppContext';

type InventorySortField = 'name' | 'role' | 'location' | 'ip' | 'updatedAt';
type SortDirection = 'asc' | 'desc';

export const InventoryPage: React.FC = () => {
  const { readOnly, settings, updateVisualPreferences } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const showIds = Boolean(settings?.showTechnicalIds);
  const showIcons = settings?.showInventoryIcons ?? true;
  const activeColumns: InventoryColumnKey[] =
    settings?.inventoryColumns && settings.inventoryColumns.length > 0
      ? settings.inventoryColumns
      : DEFAULT_INVENTORY_COLUMNS;

  const selectedInstallationId = searchParams.get('installationId') ?? 'all';

  const urlQueryParam = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(urlQueryParam);
  useEffect(() => {
    if (urlQueryParam) setQuery(urlQueryParam);
  }, [urlQueryParam]);
  const [instTypeFilter, setInstTypeFilter] = useState<InstallationType | 'all'>('all');
  const [roleFilter, setRoleFilter] = useState<DeviceRole | string | 'all'>('all');
  const [summaryModalKind, setSummaryModalKind] = useState<InventorySummaryModalKind>(null);
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [networkFilter, setNetworkFilter] = useState<string>('all');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [visibility, setVisibility] =
    useState<NonNullable<DeviceSearchFilters['visibility']>>('visible_only');

  // Ordenación en Inventario
  const [sortField, setSortField] = useState<InventorySortField>('name');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  // Modo selección múltiple OCULTO por defecto (sin cuadraditos blancos salvo cuando se habilita)
  const [selectionModeEnabled, setSelectionModeEnabled] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Desplegado inline con flechita para contenedores de equipos combinados (ej. Trackers)
  const [expandedClusters, setExpandedClusters] = useState<Set<string>>(
    new Set()
  );

  const [showGroupsPanel, setShowGroupsPanel] = useState(false);
  const [showNetworksPanel, setShowNetworksPanel] = useState(false);
  const [showColumnConfigurator, setShowColumnConfigurator] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);

  // Borrado individual, borrado de contenedor combinado y borrado múltiple
  const [deleteTarget, setDeleteTarget] = useState<DeviceListItem | null>(null);
  const [clusterDeleteChoice, setClusterDeleteChoice] =
    useState<DeviceListItem | null>(null);
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);

  const [duplicateTarget, setDuplicateTarget] = useState<Device | null>(null);
  const [duplicateCount, setDuplicateCount] = useState<number>(1);
  const [duplicateAutoNum, setDuplicateAutoNum] = useState<boolean>(true);

  const [combineModalOpen, setCombineModalOpen] = useState(false);
  const [combineClusterName, setCombineClusterName] = useState('Trackers');
  const [combineHubDeviceId, setCombineHubDeviceId] = useState('');
  const [inspectingCluster, setInspectingCluster] = useState<Device | null>(
    null
  );

  const [invPage, setInvPage] = useState<number>(1);
  const [invPageSize, setInvPageSize] = useState<number>(100);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const installations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const selectedInstallation =
    selectedInstallationId !== 'all'
      ? installations.find((i) => i.id === selectedInstallationId) ?? null
      : null;

  const groupsForFilter = useLiveQuery(
    () =>
      selectedInstallationId !== 'all'
        ? groupRepository.listByInstallation(selectedInstallationId)
        : groupRepository.listAll(),
    [selectedInstallationId],
    []
  );

  const networksForFilter = useLiveQuery(
    () =>
      selectedInstallationId !== 'all'
        ? networkRepository.listByInstallation(selectedInstallationId)
        : Promise.resolve([]),
    [selectedInstallationId],
    []
  );

  const distinctVendors = useLiveQuery(
    () =>
      deviceRepository.listDistinctVendors(
        selectedInstallationId !== 'all' ? selectedInstallationId : undefined
      ),
    [selectedInstallationId],
    []
  );

  const rawItems = useLiveQuery(
    () =>
      deviceRepository.search({
        installationId: selectedInstallationId,
        installationType: instTypeFilter,
        query,
        role: roleFilter,
        groupId: groupFilter,
        networkId: networkFilter,
        vendor: vendorFilter,
        visibility,
      }),
    [
      selectedInstallationId,
      instTypeFilter,
      query,
      roleFilter,
      groupFilter,
      networkFilter,
      vendorFilter,
      visibility,
    ],
    []
  );

  // Ordenar registros y agrupar miembros combinados debajo de su dispositivo contenedor (con flecha desplegable)
  const { visibleTopRows, membersByClusterId } = useMemo(() => {
    const compareItems = (a: DeviceListItem, b: DeviceListItem): number => {
      let res = 0;
      if (sortField === 'name') {
        res = a.device.name.localeCompare(b.device.name, 'es', {
          numeric: true,
        });
      } else if (sortField === 'role') {
        const ra = getRoleDisplayLabel(
          a.device.role,
          settings?.roleCustomLabels,
          settings?.customDeviceTypes
        );
        const rb = getRoleDisplayLabel(
          b.device.role,
          settings?.roleCustomLabels,
          settings?.customDeviceTypes
        );
        res =
          ra.localeCompare(rb, 'es') ||
          a.device.name.localeCompare(b.device.name, 'es', { numeric: true });
      } else if (sortField === 'location') {
        const la = `${a.installationName} ${a.groupName ?? ''}`;
        const lb = `${b.installationName} ${b.groupName ?? ''}`;
        res =
          la.localeCompare(lb, 'es') ||
          a.device.name.localeCompare(b.device.name, 'es', { numeric: true });
      } else if (sortField === 'ip') {
        const ipA = a.ipBadges[0]
          ? (parseIpv4ToInt(a.ipBadges[0].address) ?? Number.MAX_SAFE_INTEGER)
          : Number.MAX_SAFE_INTEGER;
        const ipB = b.ipBadges[0]
          ? (parseIpv4ToInt(b.ipBadges[0].address) ?? Number.MAX_SAFE_INTEGER)
          : Number.MAX_SAFE_INTEGER;
        res =
          ipA - ipB ||
          a.device.name.localeCompare(b.device.name, 'es', { numeric: true });
      } else {
        res = a.device.updatedAt.localeCompare(b.device.updatedAt);
      }
      return sortDir === 'asc' ? res : -res;
    };

    const sortedAll = [...rawItems].sort(compareItems);
    const presentIds = new Set(sortedAll.map((i) => i.device.id));
    const mapMembers = new Map<string, DeviceListItem[]>();
    const topRows: DeviceListItem[] = [];

    for (const item of sortedAll) {
      const cParent = item.device.clusterParentId;
      // Si pertenece a un contenedor presente en la vista, se oculta en nivel raíz y cuelga de la flechita del contenedor
      if (cParent && presentIds.has(cParent)) {
        const list = mapMembers.get(cParent) ?? [];
        list.push(item);
        mapMembers.set(cParent, list);
      } else {
        topRows.push(item);
      }
    }

    return { visibleTopRows: topRows, membersByClusterId: mapMembers };
  }, [rawItems, settings?.roleCustomLabels, sortDir, sortField]);

  const toggleHeaderSort = (col: InventoryColumnKey) => {
    const mappedField: InventorySortField | null =
      col === 'device'
        ? 'name'
        : col === 'roleVendor'
          ? 'role'
          : col === 'location'
            ? 'location'
            : col === 'addressing'
              ? 'ip'
              : null;
    if (!mappedField) return;
    if (sortField === mappedField) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(mappedField);
      setSortDir('asc');
    }
  };

  const toggleExpandClusterRow = (clusterId: string) => {
    setExpandedClusters((prev) => {
      const next = new Set(prev);
      if (next.has(clusterId)) next.delete(clusterId);
      else next.add(clusterId);
      return next;
    });
  };

  const handleSelectInstallation = (nextId: string) => {
    setGroupFilter('all');
    setNetworkFilter('all');
    if (nextId === 'all') {
      setSearchParams({});
      setShowGroupsPanel(false);
      setShowNetworksPanel(false);
    } else {
      setSearchParams({ installationId: nextId });
    }
  };

  const ensureSingleInstallationSelected = (): boolean => {
    if (selectedInstallation) return true;
    if (installations[0]) {
      handleSelectInstallation(installations[0].id);
      return true;
    }
    return false;
  };

  const handleToggleColumn = (col: InventoryColumnKey) => {
    if (activeColumns.includes(col)) {
      if (activeColumns.length <= 1) return;
      void updateVisualPreferences({
        inventoryColumns: activeColumns.filter((c) => c !== col),
      });
    } else {
      void updateVisualPreferences({
        inventoryColumns: [...activeColumns, col],
      });
    }
  };

  const handleMoveColumn = (col: InventoryColumnKey, dir: -1 | 1) => {
    const idx = activeColumns.indexOf(col);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= activeColumns.length) return;
    const copy = [...activeColumns];
    const [removed] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, removed);
    void updateVisualPreferences({ inventoryColumns: copy });
  };

  const handleOpenDuplicateModal = (dev: Device) => {
    setDuplicateTarget(dev);
    setDuplicateCount(1);
    setDuplicateAutoNum(true);
  };

  const handleConfirmDuplicateMany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!duplicateTarget) return;
    setErrorMsg(null);
    try {
      const copies = await deviceRepository.duplicateMany(
        duplicateTarget.id,
        duplicateCount,
        duplicateAutoNum
      );
      setDuplicateTarget(null);
      setFeedback(
        copies.length === 1
          ? `Dispositivo «${copies[0].name}» creado.`
          : `Creados ${copies.length} dispositivos de una sola vez (${copies[0].name} … ${copies[copies.length - 1].name}).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al duplicar dispositivos.'
      );
    }
  };

  const toggleDeviceCheckbox = (devId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(devId)) next.delete(devId);
      else next.add(devId);
      return next;
    });
  };

  const handleConfirmCombineCluster = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const selectedDevs = rawItems
        .map((i) => i.device)
        .filter((d) => selectedIds.has(d.id) && d.role !== 'device_cluster');
      if (selectedDevs.length < 2) {
        throw new Error(
          'Selecciona al menos 2 dispositivos individuales de la misma planta para combinarlos.'
        );
      }
      const instId = selectedDevs[0].installationId;
      const cluster = await deviceRepository.combineDevicesIntoCluster({
        installationId: instId,
        deviceIds: selectedDevs.map((d) => d.id),
        clusterName: combineClusterName,
        connectToPeerDeviceId: combineHubDeviceId || undefined,
      });
      setCombineModalOpen(false);
      setSelectedIds(new Set());
      setSelectionModeEnabled(false);
      setFeedback(
        `Combinados ${selectedDevs.length} dispositivos dentro de «${cluster.name}» (pulsa su flecha ▸ para desplegarlos).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudieron combinar los equipos.'
      );
    }
  };

  const handleRequestDeleteItem = (item: DeviceListItem) => {
    if (
      item.device.role === 'device_cluster' ||
      item.clusteredMembersCount > 0
    ) {
      setClusterDeleteChoice(item);
    } else {
      setDeleteTarget(item);
    }
  };

  const handleExecuteClusterDelete = async (deleteMembersToo: boolean) => {
    if (!clusterDeleteChoice) return;
    const target = clusterDeleteChoice;
    setClusterDeleteChoice(null);
    setErrorMsg(null);
    try {
      await deviceRepository.deleteCascade(target.device.id, {
        deleteClusterMembers: deleteMembersToo,
      });
      setFeedback(
        deleteMembersToo
          ? `Eliminado «${target.device.name}» junto con sus ${target.clusteredMembersCount} dispositivos combinados.`
          : `Eliminada solo la agrupación «${target.device.name}»; sus ${target.clusteredMembersCount} dispositivos vuelven a estar sueltos.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al eliminar la agrupación.'
      );
    }
  };

  const handleConfirmSingleDelete = async () => {
    if (!deleteTarget) return;
    setErrorMsg(null);
    try {
      const targetName = deleteTarget.device.name;
      await deviceRepository.deleteCascade(deleteTarget.device.id);
      setDeleteTarget(null);
      setFeedback(`Dispositivo «${targetName}» eliminado.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al eliminar el dispositivo.'
      );
      setDeleteTarget(null);
    }
  };

  const handleConfirmBulkDelete = async () => {
    setConfirmBulkDeleteOpen(false);
    setErrorMsg(null);
    try {
      const removed = await deviceRepository.deleteManyCascade(
        Array.from(selectedIds)
      );
      setSelectedIds(new Set());
      setSelectionModeEnabled(false);
      setFeedback(`Eliminados ${removed} dispositivos seleccionados.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error en el borrado múltiple.'
      );
    }
  };

  const handleToggleHidden = async (dev: Device) => {
    setErrorMsg(null);
    try {
      const updated = await deviceRepository.setHidden(dev.id, !dev.isHidden);
      setFeedback(
        updated.isHidden
          ? `«${updated.name}» se ha ocultado sin eliminar sus datos.`
          : `«${updated.name}» vuelve a estar visible.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al cambiar la visibilidad.'
      );
    }
  };

  const handleOpenPeerAddressing = async (peerDeviceId: string) => {
    const peer = await deviceRepository.getById(peerDeviceId);
    if (peer) {
      setAddressingDevice(peer);
    }
  };

  const renderCellContent = (
    col: InventoryColumnKey,
    item: DeviceListItem,
    isChildRow = false
  ) => {
    const { device: dev } = item;
    const customEntries = Object.entries(dev.customFields);
    const primaryAccent = item.ipBadges[0]?.colorHex ?? '#10b981';
    const isContainer =
      dev.role === 'device_cluster' || item.clusteredMembersCount > 0;
    const isExpanded = expandedClusters.has(dev.id);

    switch (col) {
      case 'device': {
        const customTextCol = getDeviceEffectiveTextColor(
          dev.role,
          dev.textColorOverride,
          settings?.roleTextColors
        );
        return (
          <div
            className={`flex items-start gap-2 ${
              isChildRow ? 'pl-6 border-l-2 border-emerald-500/40' : ''
            }`}
          >
            {selectionModeEnabled && (
              <input
                type="checkbox"
                disabled={readOnly}
                checked={selectedIds.has(dev.id)}
                onChange={() => toggleDeviceCheckbox(dev.id)}
                className="mt-1.5 h-3.5 w-3.5 rounded border-slate-400 text-emerald-500"
              />
            )}

            {/* Flechita desplegable para mostrar u ocultar los dispositivos albergados en una combinación */}
            {isContainer && (
              <button
                type="button"
                onClick={() => toggleExpandClusterRow(dev.id)}
                title={
                  isExpanded
                    ? 'Ocultar dispositivos combinados'
                    : `Desplegar los ${item.clusteredMembersCount} dispositivos combinados`
                }
                className="mt-0.5 rounded-md p-1 text-amber-600 hover:bg-amber-500/15 dark:text-amber-400"
              >
                {isExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
              </button>
            )}

            {showIcons && (
              <div className="mt-0.5">
                <DeviceIconBadge
                  role={dev.role}
                  iconOverride={dev.iconOverride}
                  roleDefaultIcons={settings?.roleDefaultIcons}
                  customDeviceTypes={settings?.customDeviceTypes}
                  accentColor={customTextCol || primaryAccent}
                  size={isChildRow ? 'sm' : 'md'}
                />
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  style={customTextCol ? { color: customTextCol } : undefined}
                  className="text-sm font-semibold text-slate-900 dark:text-white"
                >
                  {dev.name}
                </span>

                {isContainer && (
                  <button
                    type="button"
                    onClick={() => toggleExpandClusterRow(dev.id)}
                    className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
                  >
                    <Layers className="h-3 w-3" />
                    <span>
                      {isExpanded ? 'Ocultar' : 'Mostrar'} ({item.clusteredMembersCount})
                    </span>
                  </button>
                )}

                {item.duplicateNameCount > 1 && (
                  <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                    Homónimo (×{item.duplicateNameCount})
                  </span>
                )}
                {dev.isVirtual && (
                  <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300">
                    Virtual
                  </span>
                )}
                {dev.isHidden && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Oculto
                  </span>
                )}
              </div>

              {showIds && (
                <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                  ID: {dev.id.slice(0, 8)}…
                </div>
              )}

              {item.parentDeviceName && (
                <div className="mt-1 text-[11px] text-purple-700 dark:text-purple-300">
                  Unificado en: <strong>{item.parentDeviceName}</strong>
                </div>
              )}
              {item.natFirewallName && (
                <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                  <Shield className="h-3 w-3" />
                  <span>
                    NAT vía: <strong>{item.natFirewallName}</strong>
                  </span>
                </div>
              )}
            </div>
          </div>
        );
      }

      case 'roleVendor':
        return (
          <div>
            <span className="block font-medium text-slate-800 dark:text-slate-200">
              {getRoleDisplayLabel(dev.role, settings?.roleCustomLabels, settings?.customDeviceTypes)}
            </span>
            <span className="block text-slate-500 dark:text-slate-400">
              {dev.vendor || 'Sin proveedor'}
              {dev.model ? ` · ${dev.model}` : ''}
            </span>
          </div>
        );

      case 'location':
        return (
          <div>
            <span className="block font-medium text-slate-800 dark:text-slate-200">
              {item.installationName}
            </span>
            <span className="block text-slate-500 dark:text-slate-400">
              {item.groupName ? `Ubicación: ${item.groupName}` : 'Sin armario/grupo'}
            </span>
          </div>
        );

      case 'serial':
        return (
          <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
            <span className="block">{dev.model || '—'}</span>
            <span className="block text-slate-500">
              {dev.serialNumber ? `S/N: ${dev.serialNumber}` : 'Sin S/N'}
            </span>
          </div>
        );

      case 'customNotes':
        return (
          <div className="space-y-1">
            {customEntries.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {customEntries.map(([k, v]) => (
                  <span
                    key={k}
                    className="rounded border border-slate-300/80 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                  >
                    <strong>{k}:</strong> {v}
                  </span>
                ))}
              </div>
            )}
            {dev.notes ? (
              <p className="line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                {dev.notes}
              </p>
            ) : (
              customEntries.length === 0 && <span className="text-slate-400">—</span>
            )}
          </div>
        );

      case 'addressing':
      default:
        if (isContainer) {
          return (
            <button
              type="button"
              onClick={() => setInspectingCluster(dev)}
              className="text-[11px] font-semibold text-amber-700 hover:underline dark:text-amber-300"
            >
              Ver resumen de IPs de los {item.clusteredMembersCount} equipos ↗
            </button>
          );
        }
        return (
          <div className="space-y-1.5">
            {item.ipBadges.length > 0 ? (
              <div className="space-y-1">
                <div className="flex flex-wrap gap-1.5">
                  {item.ipBadges.map((b) => (
                    <span
                      key={b.id}
                      title={
                        b.issueTooltip ??
                        `${IP_CATEGORY_LABELS[b.category]}${b.interfaceName ? ` (${b.interfaceName})` : ''}`
                      }
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                        b.hasWarningOrError
                          ? 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-300'
                          : 'border-slate-300/80 bg-white text-slate-800 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: b.colorHex }}
                      />
                      <span>{b.cidrDisplay}</span>
                      {b.vrfScope && (
                        <span className="rounded bg-slate-200 px-1 text-[9px] font-bold text-slate-700 dark:bg-[#212e40] dark:text-slate-300">
                          {b.vrfScope}
                        </span>
                      )}
                      {b.vlanId !== undefined && (
                        <span className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          V{b.vlanId}
                        </span>
                      )}
                      {b.hasWarningOrError && (
                        <AlertTriangle className="h-3 w-3 text-red-500" />
                      )}
                    </span>
                  ))}
                </div>

                {item.ipBadges
                  .filter((b) => b.duplicatePeers.length > 0)
                  .map((b) => (
                    <div
                      key={`dup-${b.id}`}
                      className="flex flex-wrap items-center gap-1 text-[10px] text-red-700 dark:text-red-300"
                    >
                      <span className="font-semibold">
                        IP {b.address} repetida en:
                      </span>
                      {b.duplicatePeers.map((peer) => (
                        <button
                          key={peer.deviceId}
                          type="button"
                          onClick={() =>
                            void handleOpenPeerAddressing(peer.deviceId)
                          }
                          className="inline-flex items-center gap-0.5 rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.2 font-bold hover:bg-red-500/20"
                        >
                          <span>{peer.deviceName}</span>
                          <ArrowUpRight className="h-2.5 w-2.5" />
                        </button>
                      ))}
                    </div>
                  ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAddressingDevice(dev)}
                className="text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
              >
                + Asignar IP / puertos ({item.interfacesCount} int.)
              </button>
            )}
          </div>
        );
    }
  };

  const renderRowActions = (item: DeviceListItem) => {
    const { device: dev } = item;
    const isContainer =
      dev.role === 'device_cluster' || item.clusteredMembersCount > 0;

    return (
      <div className="inline-flex items-center justify-end gap-1">
        {isContainer ? (
          <button
            type="button"
            onClick={() => setInspectingCluster(dev)}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Equipos</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAddressingDevice(dev)}
            title="Gestionar interfaces y direcciones IPv4"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <Cable className="h-3.5 w-3.5" />
            <span>IPs</span>
          </button>
        )}

        <button
          type="button"
          disabled={readOnly}
          onClick={() => {
            setEditingDevice(dev);
            setDeviceModalOpen(true);
          }}
          title="Editar ficha"
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Pencil className="h-4 w-4" />
        </button>

        {!isContainer && (
          <Link
            to={`/asistente?tab=diagnostics&installationId=${dev.installationId}&deviceId=${dev.id}`}
            title="Diagnosticar este dispositivo en Asistente Técnico Local"
            className="rounded-lg p-1.5 text-sky-600 hover:bg-sky-500/15 dark:text-sky-400"
          >
            <Stethoscope className="h-4 w-4" />
          </Link>
        )}

        {!isContainer && (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => handleOpenDuplicateModal(dev)}
            title="Duplicar uno o varios dispositivos"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Copy className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          disabled={readOnly}
          onClick={() => void handleToggleHidden(dev)}
          title={dev.isHidden ? 'Mostrar' : 'Ocultar'}
          className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {dev.isHidden ? (
            <Eye className="h-4 w-4 text-amber-500" />
          ) : (
            <EyeOff className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          disabled={readOnly}
          onClick={() => handleRequestDeleteItem(item)}
          title="Eliminar"
          className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    );
  };

  const kpiSummaryCounts = useLiveQuery(
    async () => {
      const [devs, grps, ips, nets] = await Promise.all([
        db.devices.toArray(),
        db.groups.toArray(),
        db.ipAddresses.toArray(),
        db.networks.toArray(),
      ]);
      const matchInst = (instId: string) =>
        selectedInstallationId === 'all' || instId === selectedInstallationId;
      return {
        devices: devs.filter((d) => !d.isHidden && matchInst(d.installationId)).length,
        cabinets: grps.filter((g) => !g.hidden && matchInst(g.installationId)).length,
        ips: ips.filter((ip) => matchInst(ip.installationId)).length,
        networks: nets.filter((n) => matchInst(n.installationId)).length,
      };
    },
    [selectedInstallationId],
    { devices: 0, cabinets: 0, ips: 0, networks: 0 }
  );

  const hasActiveFilters =
    instTypeFilter !== 'all' ||
    query.trim().length > 0 ||
    roleFilter !== 'all' ||
    groupFilter !== 'all' ||
    networkFilter !== 'all' ||
    vendorFilter !== 'all' ||
    visibility !== 'visible_only';

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Inventario y Direccionamiento
            </h1>
            {selectedInstallation && (
              <StatusBadge status={selectedInstallation.status} />
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Dispositivos ordenables, contenedores desplegables, selección múltiple bajo demanda y exportación Excel/PDF.
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          {installations.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 dark:border-[#223042] dark:bg-[#182230]">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setSelectionModeEnabled((prev) => {
                    if (prev) setSelectedIds(new Set());
                    return !prev;
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                  selectionModeEnabled
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>
                  {selectionModeEnabled ? 'Salir selección' : 'Seleccionar varios'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-white dark:text-sky-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar Excel / PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setShowColumnConfigurator((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Columnas</span>
              </button>
            </div>
          )}

          {installations.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] dark:bg-[#182230] p-1.5">
              <button
                type="button"
                onClick={() => {
                  if (ensureSingleInstallationSelected()) {
                    setShowNetworksPanel((prev) => !prev);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <NetworkIcon className="h-3.5 w-3.5" />
                <span>Redes CIDR</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (ensureSingleInstallationSelected()) {
                    setShowGroupsPanel((prev) => !prev);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-1.5 text-xs font-semibold text-purple-800 hover:bg-purple-500/20 dark:text-purple-300"
              >
                <FolderTree className="h-3.5 w-3.5" />
                <span>Armarios</span>
              </button>

              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setEditingDevice(null);
                  setDeviceModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>Nuevo dispositivo</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {installations.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => setSummaryModalKind('devices')}
            className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-sky-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                Dispositivos
              </span>
              <span className="mt-1 block text-2xl font-bold text-slate-900 dark:text-white">
                {kpiSummaryCounts.devices}
              </span>
            </div>
            <span className="rounded-xl bg-sky-500/15 p-2.5 text-sky-500">
              <Server className="h-5 w-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSummaryModalKind('cabinets')}
            className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-purple-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                Armarios
              </span>
              <span className="mt-1 block text-2xl font-bold text-slate-900 dark:text-white">
                {kpiSummaryCounts.cabinets}
              </span>
            </div>
            <span className="rounded-xl bg-purple-500/15 p-2.5 text-purple-500">
              <FolderTree className="h-5 w-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSummaryModalKind('ips')}
            className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                Direcciones IP
              </span>
              <span className="mt-1 block text-2xl font-bold text-slate-900 dark:text-white">
                {kpiSummaryCounts.ips}
              </span>
            </div>
            <span className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-500">
              <Cable className="h-5 w-5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSummaryModalKind('networks')}
            className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-amber-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                Redes CIDR
              </span>
              <span className="mt-1 block text-2xl font-bold text-slate-900 dark:text-white">
                {kpiSummaryCounts.networks}
              </span>
            </div>
            <span className="rounded-xl bg-amber-500/15 p-2.5 text-amber-500">
              <NetworkIcon className="h-5 w-5" />
            </span>
          </button>
        </div>
      )}

            {/* Barra contextual cuando el modo de selección múltiple está activado */}
      {selectionModeEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold text-slate-900 dark:text-white">
              Seleccionados: {selectedIds.size} dispositivo(s)
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(new Set(visibleTopRows.map((r) => r.device.id)))
              }
              className="font-semibold text-emerald-700 underline dark:text-emerald-300"
            >
              Marcar visibles
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-slate-600 underline dark:text-slate-300"
              >
                Desmarcar todos
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectedIds.size < 2 || readOnly}
              onClick={() => setCombineModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Combinar seleccionados en cuadro</span>
            </button>

            <button
              type="button"
              disabled={selectedIds.size === 0 || readOnly}
              onClick={() => setConfirmBulkDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 font-bold text-white hover:bg-red-500 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Eliminar seleccionados ({selectedIds.size})</span>
            </button>
          </div>
        </div>
      )}

      {showColumnConfigurator && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-[#223042]">
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={showIcons}
                onChange={(e) =>
                  void updateVisualPreferences({
                    showInventoryIcons: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-emerald-500"
              />
              <span>Mostrar icono del dispositivo a la izquierda del nombre</span>
            </label>

            <button
              type="button"
              onClick={() =>
                void updateVisualPreferences({
                  inventoryColumns: [...DEFAULT_INVENTORY_COLUMNS],
                })
              }
              className="text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Restaurar columnas por defecto
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {activeColumns.map((col, idx) => (
              <div
                key={col}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white"
              >
                <input
                  type="checkbox"
                  checked
                  disabled={readOnly || activeColumns.length <= 1}
                  onChange={() => handleToggleColumn(col)}
                  className="h-3.5 w-3.5 rounded text-emerald-500"
                />
                <span>{INVENTORY_COLUMN_LABELS[col]}</span>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMoveColumn(col, -1)}
                  className="rounded p-0.5 hover:bg-emerald-500/20 disabled:opacity-30"
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === activeColumns.length - 1}
                  onClick={() => handleMoveColumn(col, 1)}
                  className="rounded p-0.5 hover:bg-emerald-500/20 disabled:opacity-30"
                >
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}

            {INVENTORY_COLUMN_KEYS.filter((k) => !activeColumns.includes(k)).map(
              (hiddenCol) => (
                <label
                  key={hiddenCol}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-400"
                >
                  <input
                    type="checkbox"
                    checked={false}
                    disabled={readOnly}
                    onChange={() => handleToggleColumn(hiddenCol)}
                    className="h-3.5 w-3.5 rounded"
                  />
                  <span>{INVENTORY_COLUMN_LABELS[hiddenCol]}</span>
                </label>
              )
            )}
          </div>
        </section>
      )}

      {installations.length === 0 && (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-[#223042] dark:bg-[#121a24]">
          <Wind className="mx-auto h-9 w-9 text-emerald-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            Primero necesitas crear al menos una instalación
          </h2>
          <Link
            to="/instalaciones"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            <span>Ir a Instalaciones</span>
          </Link>
        </section>
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="ml-4 underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {showNetworksPanel && selectedInstallation && (
        <NetworksManagerPanel
          installation={selectedInstallation}
          readOnly={readOnly}
          onClose={() => setShowNetworksPanel(false)}
        />
      )}

      {showGroupsPanel && selectedInstallation && (
        <GroupsManagerPanel
          installation={selectedInstallation}
          readOnly={readOnly}
          onClose={() => setShowGroupsPanel(false)}
        />
      )}

      {installations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="inv-plant-type-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Tipo de planta
              </label>
              <select
                id="inv-plant-type-filter"
                value={instTypeFilter}
                onChange={(e) =>
                  setInstTypeFilter(e.target.value as InstallationType | 'all')
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="all">Todos los tipos de planta</option>
                {[...INSTALLATION_TYPES]
                  .sort((a, b) =>
                    INSTALLATION_TYPE_LABELS[a].localeCompare(
                      INSTALLATION_TYPE_LABELS[b],
                      'es'
                    )
                  )
                  .map((t) => (
                    <option key={t} value={t}>
                      {INSTALLATION_TYPE_LABELS[t]}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-inst-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Instalación
              </label>
              <select
                id="inv-inst-filter"
                value={selectedInstallationId}
                onChange={(e) => handleSelectInstallation(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="all">Todas las instalaciones ({installations.length})</option>
                {[...installations]
                  .filter(
                    (inst) =>
                      instTypeFilter === 'all' || inst.type === instTypeFilter
                  )
                  .sort((a, b) =>
                    a.name.localeCompare(b.name, 'es', { numeric: true })
                  )
                  .map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-search"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Búsqueda rápida
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="inv-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Nombre, IP, VLAN, puerto, serie…"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="inv-role-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Tipo de dispositivo
              </label>
              <select
                id="inv-role-filter"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="all">Todos los tipos</option>
                {buildSortedRoleOptions(
                  settings?.roleCustomLabels,
                  settings?.customDeviceTypes,
                  settings?.roleTextColors,
                  settings?.removedDefaultDeviceRoles
                ).map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-visibility-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Visibilidad
              </label>
              <select
                id="inv-visibility-filter"
                value={visibility}
                onChange={(e) =>
                  setVisibility(
                    e.target.value as NonNullable<DeviceSearchFilters['visibility']>
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="visible_only">Solo visibles</option>
                <option value="all">Visibles y ocultos</option>
                <option value="hidden_only">Solo ocultos</option>
              </select>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label
                htmlFor="inv-group-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Ubicación / Armario
              </label>
              <select
                id="inv-group-filter"
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="all">Todas las ubicaciones / armarios</option>
                <option value="unassigned">Sin grupo asignado</option>
                {[...groupsForFilter]
                  .sort((a, b) =>
                    a.name.localeCompare(b.name, 'es', { numeric: true })
                  )
                  .map((grp) => (
                  <option key={grp.id} value={grp.id}>
                    {grp.name}
                  </option>
                ))}
              </select>
            </div>

            {selectedInstallationId !== 'all' && (
              <div>
                <label
                  htmlFor="inv-net-filter"
                  className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
                >
                  Subred CIDR / VLAN
                </label>
                <select
                  id="inv-net-filter"
                  value={networkFilter}
                  onChange={(e) => setNetworkFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todas las redes CIDR / VLANs</option>
                  {[...networksForFilter]
                    .sort((a, b) =>
                      a.name.localeCompare(b.name, 'es', { numeric: true })
                    )
                    .map((net) => (
                    <option key={net.id} value={net.id}>
                      {net.name} ({net.cidr}{net.vlanId ? ` · VLAN ${net.vlanId}` : ''})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="inv-vendor-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Proveedor
              </label>
              <select
                id="inv-vendor-filter"
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="all">Todos los proveedores</option>
                {[...distinctVendors]
                  .sort((a, b) =>
                    a.localeCompare(b, 'es', { numeric: true })
                  )
                  .map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div className={selectedInstallationId !== 'all' ? 'lg:col-span-2' : 'lg:col-span-3'}>
              <label
                htmlFor="inv-sort-select"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Ordenación de tabla
              </label>
              <div className="mt-1 flex items-center gap-1.5">
                <ArrowDownAZ className="h-4 w-4 shrink-0 text-emerald-500" />
                <select
                  id="inv-sort-select"
                  value={`${sortField}:${sortDir}`}
                  onChange={(e) => {
                    const [f, d] = e.target.value.split(':') as [
                      InventorySortField,
                      SortDirection,
                    ];
                    setSortField(f);
                    setSortDir(d);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="name:asc">Nombre (A → Z)</option>
                  <option value="name:desc">Nombre (Z → A)</option>
                  <option value="ip:asc">Dirección IP (Menor → Mayor)</option>
                  <option value="ip:desc">Dirección IP (Mayor → Menor)</option>
                  <option value="role:asc">Tipo / Rol (A → Z)</option>
                  <option value="location:asc">Ubicación / Armario (A → Z)</option>
                  <option value="updatedAt:desc">Editados más recientes</option>
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setInstTypeFilter('all');
                      setRoleFilter('all');
                      setGroupFilter('all');
                      setNetworkFilter('all');
                      setVendorFilter('all');
                      setVisibility('visible_only');
                    }}
                    className="shrink-0 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

            {installations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Dispositivos en vista ({visibleTopRows.length} filas principales · {rawItems.length} equipos totales)
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Haz clic en las cabeceras de columna o en el desplegable para cambiar el orden
            </span>
          </div>

          {visibleTopRows.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-[#223042]">
              <Server className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                No hay dispositivos que coincidan con la vista actual.
              </p>
            </div>
          ) : (
            <div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] tracking-wider text-slate-500 uppercase dark:border-[#223042] dark:text-slate-400">
                    {activeColumns.map((col) => (
                      <th
                        key={col}
                        onClick={() => toggleHeaderSort(col)}
                        className="cursor-pointer select-none px-3 py-2.5 font-semibold first:pl-0 hover:text-emerald-500"
                      >
                        <span className="inline-flex items-center gap-1">
                          {INVENTORY_COLUMN_LABELS[col]}
                          {(col === 'device' ||
                            col === 'roleVendor' ||
                            col === 'location' ||
                            col === 'addressing') && (
                            <ArrowUpDown className="h-3 w-3 opacity-60" />
                          )}
                        </span>
                      </th>
                    ))}
                    <th className="py-2.5 pl-3 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                  {visibleTopRows
                    .slice(
                      (Math.min(Math.max(1, invPage), Math.max(1, Math.ceil(visibleTopRows.length / invPageSize))) - 1) * invPageSize,
                      Math.min(Math.max(1, invPage), Math.max(1, Math.ceil(visibleTopRows.length / invPageSize))) * invPageSize
                    )
                    .map((item) => {
                    const { device: dev } = item;
                    const childRows = membersByClusterId.get(dev.id) ?? [];
                    const isExpanded = expandedClusters.has(dev.id);

                    return (
                      <React.Fragment key={dev.id}>
                        <tr
                          className={`align-top transition ${
                            dev.isHidden
                              ? 'bg-slate-100/60 opacity-75 dark:bg-[#182230]'
                              : 'hover:bg-slate-50/80 dark:hover:bg-slate-900/40'
                          }`}
                        >
                          {activeColumns.map((col) => (
                            <td key={col} className="px-3 py-3 first:pl-0">
                              {renderCellContent(col, item, false)}
                            </td>
                          ))}
                          <td className="py-3 pl-3 text-right">
                            {renderRowActions(item)}
                          </td>
                        </tr>

                        {/* Filas hijas desplegadas cuando el usuario pulsa la flechita del dispositivo contenedor */}
                        {isExpanded &&
                          childRows.map((cItem) => (
                            <tr
                              key={cItem.device.id}
                              className="bg-emerald-500/[0.03] align-top dark:bg-[#182230]"
                            >
                              {activeColumns.map((col) => (
                                <td key={col} className="px-3 py-2.5 first:pl-0">
                                  {renderCellContent(col, cItem, true)}
                                </td>
                              ))}
                              <td className="py-2.5 pl-3 text-right">
                                {renderRowActions(cItem)}
                              </td>
                            </tr>
                          ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <TablePaginationBar
            totalItems={visibleTopRows.length}
            page={invPage}
            pageSize={invPageSize}
            itemNoun="filas principales"
            onPageChange={setInvPage}
            onPageSizeChange={setInvPageSize}
          />
            </div>
        </section>
      )}

      <DeviceFormModal
        open={deviceModalOpen}
        installations={installations}
        defaultInstallationId={selectedInstallationId}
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
                ? 'Cambios del dispositivo guardados.'
                : 'Nuevo dispositivo registrado.')
          );
        }}
      />

      <InventoryExportModal
        open={exportModalOpen}
        installations={installations}
        currentFilteredItems={rawItems}
        defaultInstallationId={selectedInstallationId}
        onClose={() => setExportModalOpen(false)}
      />

      <DeviceAddressingModal
        open={addressingDevice !== null}
        device={addressingDevice}
        readOnly={readOnly}
        onClose={() => setAddressingDevice(null)}
        onSwitchDevice={(peerDev) => setAddressingDevice(peerDev)}
      />

      {/* Modal duplicación múltiple */}
      {duplicateTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDuplicateMany}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Duplicar «{duplicateTarget.name}»
            </h3>
            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="dup-count-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Número de copias a crear (1 – 200)
                </label>
                <input
                  id="dup-count-input"
                  type="number"
                  min={1}
                  max={200}
                  autoFocus
                  value={duplicateCount}
                  onChange={(e) => setDuplicateCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>

              {duplicateCount > 1 && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={duplicateAutoNum}
                    onChange={(e) => setDuplicateAutoNum(e.target.checked)}
                    className="h-4 w-4 rounded text-emerald-500"
                  />
                  <span>Numerar correlativamente (ej. Tracker 2, Tracker 3…)</span>
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDuplicateTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Crear {duplicateCount} dispositivo(s)
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal combinar varios seleccionados */}
      {combineModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmCombineCluster}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Combinar {selectedIds.size} equipos en un contenedor
            </h3>
            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="cluster-name-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Nombre del dispositivo contenedor *
                </label>
                <input
                  id="cluster-name-input"
                  type="text"
                  required
                  value={combineClusterName}
                  onChange={(e) => setCombineClusterName(e.target.value)}
                  placeholder="Ej. Trackers"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="cluster-hub-select"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Unir mediante 1 línea con el Switch / Equipo (opcional)
                </label>
                <select
                  id="cluster-hub-select"
                  value={combineHubDeviceId}
                  onChange={(e) => setCombineHubDeviceId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">Auto-detectar o dejar sin línea</option>
                  {rawItems
                    .map((i) => i.device)
                    .filter((d) => !selectedIds.has(d.id) && !d.clusterParentId)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({getRoleDisplayLabel(d.role, settings?.roleCustomLabels, settings?.customDeviceTypes)})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCombineModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                Combinar dispositivos
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Diálogo específico al borrar un dispositivo que combina a otros: elegir si borrar TODOS o SÓLO la agrupación */}
      {clusterDeleteChoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Eliminar agrupación «{clusterDeleteChoice.device.name}»
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Este elemento alberga <strong>{clusterDeleteChoice.clusteredMembersCount} dispositivos combinados</strong> en su interior. ¿Qué deseas eliminar?
            </p>

            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setClusterDeleteChoice(null)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>

              <button
                type="button"
                onClick={() => void handleExecuteClusterDelete(false)}
                className="rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
              >
                Sólo la agrupación (conservar los {clusterDeleteChoice.clusteredMembersCount} equipos)
              </button>

              <button
                type="button"
                onClick={() => void handleExecuteClusterDelete(true)}
                className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-500"
              >
                Eliminar agrupación y todos sus dispositivos
              </button>
            </div>
          </div>
        </div>
      )}

      <ClusterMembersModal
        open={inspectingCluster !== null}
        clusterDevice={inspectingCluster}
        readOnly={readOnly}
        onEditMember={(m) => {
          setInspectingCluster(null);
          setEditingDevice(m);
          setDeviceModalOpen(true);
        }}
        onOpenMemberIps={(m) => {
          setInspectingCluster(null);
          setAddressingDevice(m);
        }}
        onClose={() => setInspectingCluster(null)}
        onUncombined={(cnt) =>
          setFeedback(`Descombinados ${cnt} equipos; vuelven a ser individuales.`)
        }
      />

      <InventorySummaryModals
        activeKind={summaryModalKind}
        selectedInstallationId={selectedInstallationId}
        readOnly={readOnly}
        onEditDevice={(d) => {
          setEditingDevice(d);
          setDeviceModalOpen(true);
        }}
        onEditIps={(d) => setAddressingDevice(d)}
        onClose={() => setSummaryModalKind(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        requireChallengeCode
        title="Eliminar dispositivo del inventario"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar «${deleteTarget.device.name}» junto con sus interfaces, IPs y enlaces directos?`
            : ''
        }
        confirmLabel="Sí, eliminar dispositivo"
        onConfirm={() => void handleConfirmSingleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={confirmBulkDeleteOpen}
        requireChallengeCode
        title={`Eliminar ${selectedIds.size} dispositivos seleccionados`}
        description={`Se eliminarán en bloque los ${selectedIds.size} dispositivos marcados junto con sus IPs e interfaces. Podrás revertirlo desde Deshacer o desde Administración.`}
        confirmLabel="Sí, eliminar seleccionados"
        onConfirm={() => void handleConfirmBulkDelete()}
        onCancel={() => setConfirmBulkDeleteOpen(false)}
      />
    </div>
  );
};
