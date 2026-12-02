import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Cable,
  Copy,
  Eye,
  EyeOff,
  FolderTree,
  Network as NetworkIcon,
  Pencil,
  Plus,
  Search,
  Server,
  Settings2,
  Shield,
  Trash2,
  Wind,
} from 'lucide-react';
import {
  DEFAULT_INVENTORY_COLUMNS,
  DEVICE_ROLES,
  DEVICE_ROLE_LABELS,
  INVENTORY_COLUMN_KEYS,
  INVENTORY_COLUMN_LABELS,
  IP_CATEGORY_LABELS,
  type DeviceRole,
  type InventoryColumnKey,
} from '../../domain/models/catalogs';
import type { Device } from '../../domain/models/entities';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { networkRepository } from '../../storage/repositories/networkRepository';
import {
  deviceRepository,
  type DeviceListItem,
  type DeviceSearchFilters,
} from '../../storage/repositories/deviceRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { DeviceIconBadge } from '../../components/ui/DeviceIconBadge';
import { GroupsManagerPanel } from './GroupsManagerPanel';
import { NetworksManagerPanel } from './NetworksManagerPanel';
import { DeviceFormModal } from './DeviceFormModal';
import { DeviceAddressingModal } from './DeviceAddressingModal';
import { InventoryExportModal } from './InventoryExportModal';
import { Download } from 'lucide-react';
import { useAppContext } from '../../app/AppContext';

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

  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<DeviceRole | 'all'>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [networkFilter, setNetworkFilter] = useState<string>('all');
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [visibility, setVisibility] =
    useState<NonNullable<DeviceSearchFilters['visibility']>>('visible_only');

  const [showGroupsPanel, setShowGroupsPanel] = useState(false);
  const [showNetworksPanel, setShowNetworksPanel] = useState(false);
  const [showColumnConfigurator, setShowColumnConfigurator] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  const [deviceModalOpen, setDeviceModalOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Device | null>(null);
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

  const items = useLiveQuery(
    () =>
      deviceRepository.search({
        installationId: selectedInstallationId,
        query,
        role: roleFilter,
        groupId: groupFilter,
        networkId: networkFilter,
        vendor: vendorFilter,
        visibility,
      }),
    [
      selectedInstallationId,
      query,
      roleFilter,
      groupFilter,
      networkFilter,
      vendorFilter,
      visibility,
    ],
    []
  );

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

  const handleDuplicateDevice = async (dev: Device) => {
    setErrorMsg(null);
    try {
      const copy = await deviceRepository.duplicate(dev.id);
      setFeedback(`Dispositivo «${copy.name}» duplicado correctamente.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al duplicar el dispositivo.'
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setErrorMsg(null);
    try {
      const targetName = deleteTarget.name;
      await deviceRepository.deleteCascade(deleteTarget.id);
      setDeleteTarget(null);
      setFeedback(
        `Dispositivo «${targetName}» eliminado (puedes revertirlo con «Deshacer borrado»).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al eliminar el dispositivo.'
      );
      setDeleteTarget(null);
    }
  };

  const handleOpenPeerAddressing = async (peerDeviceId: string) => {
    const peer = await deviceRepository.getById(peerDeviceId);
    if (peer) {
      setAddressingDevice(peer);
    }
  };

  const renderCellContent = (col: InventoryColumnKey, item: DeviceListItem) => {
    const { device: dev } = item;
    const customEntries = Object.entries(dev.customFields);
    const primaryAccent = item.ipBadges[0]?.colorHex ?? '#10b981';

    switch (col) {
      case 'device':
        return (
          <div className="flex items-start gap-2.5">
            {showIcons && (
              <div className="mt-0.5">
                <DeviceIconBadge
                  role={dev.role}
                  iconOverride={dev.iconOverride}
                  roleDefaultIcons={settings?.roleDefaultIcons}
                  accentColor={primaryAccent}
                />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  {dev.name}
                </span>
                {item.duplicateNameCount > 1 && (
                  <span
                    title="Existen varios dispositivos con este mismo nombre"
                    className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300"
                  >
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
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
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
              {item.childDevicesCount > 0 && (
                <div className="mt-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                  Integra {item.childDevicesCount} módulo(s) hijos
                </div>
              )}
            </div>
          </div>
        );

      case 'roleVendor':
        return (
          <div>
            <span className="block font-medium text-slate-800 dark:text-slate-200">
              {DEVICE_ROLE_LABELS[dev.role]}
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
                    className="rounded border border-slate-300/80 bg-slate-50 px-1.5 py-0.5 text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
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
                          : 'border-slate-300/80 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: b.colorHex }}
                      />
                      <span>{b.cidrDisplay}</span>
                      {b.vrfScope && (
                        <span className="rounded bg-slate-200 px-1 text-[9px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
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

                {/* Si hay IP duplicada, mostrar enlace directo al otro dispositivo que tiene esa misma IP */}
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

            {item.interfacesCount > 0 && item.ipBadges.length > 0 && (
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                {item.interfacesCount} puerto(s)/interfaz configurada(s)
              </span>
            )}
          </div>
        );
    }
  };

  const hasActiveFilters =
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
            Dispositivos, iconos personalizables, interfaces Ethernet/virtuales, redes CIDR y direccionamiento IPv4/NAT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {installations.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar Excel / PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setShowColumnConfigurator((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Columnas e iconos</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (ensureSingleInstallationSelected()) {
                    setShowNetworksPanel((prev) => !prev);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <NetworkIcon className="h-4 w-4" />
                <span>Redes CIDR / VLANs</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (ensureSingleInstallationSelected()) {
                    setShowGroupsPanel((prev) => !prev);
                  }
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-purple-500/40 bg-purple-500/10 px-3.5 py-2 text-xs font-semibold text-purple-800 transition hover:bg-purple-500/20 dark:text-purple-300"
              >
                <FolderTree className="h-4 w-4" />
                <span>Ubicaciones / Armarios</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={readOnly || installations.length === 0}
            onClick={() => {
              setEditingDevice(null);
              setDeviceModalOpen(true);
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Nuevo dispositivo</span>
          </button>
        </div>
      </div>

      {/* Configurador de visibilidad de iconos y selección/orden de columnas */}
      {showColumnConfigurator && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm dark:border-slate-800 dark:bg-[#111921]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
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

          <div className="mt-3 space-y-2">
            <span className="block font-semibold text-slate-600 dark:text-slate-400">
              Elige qué columnas mostrar y ordénalas con las flechas:
            </span>
            <div className="flex flex-wrap gap-2">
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
                    title="Mover columna a la izquierda"
                    className="rounded p-0.5 hover:bg-emerald-500/20 disabled:opacity-30"
                  >
                    <ArrowLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === activeColumns.length - 1}
                    onClick={() => handleMoveColumn(col, 1)}
                    title="Mover columna a la derecha"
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
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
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
          </div>
        </section>
      )}

      {installations.length === 0 && (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#111921]">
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
        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
            <div className="lg:col-span-2">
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Todas las instalaciones ({installations.length})</option>
                {installations.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label
                htmlFor="inv-search"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Búsqueda rápida
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  id="inv-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Nombre, IP, VLAN, puerto, serie o proveedor…"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="inv-role-filter"
                className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400"
              >
                Tipo / Rol
              </label>
              <select
                id="inv-role-filter"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as DeviceRole | 'all')}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Todos los tipos</option>
                {DEVICE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {DEVICE_ROLE_LABELS[r]}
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="visible_only">Solo visibles</option>
                <option value="all">Visibles y ocultos</option>
                <option value="hidden_only">Solo ocultos</option>
              </select>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select
              aria-label="Filtrar por ubicación o armario"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todas las ubicaciones / armarios</option>
              <option value="unassigned">Sin grupo asignado</option>
              {groupsForFilter.map((grp) => (
                <option key={grp.id} value={grp.id}>
                  {grp.name}
                </option>
              ))}
            </select>

            {selectedInstallationId !== 'all' && (
              <select
                aria-label="Filtrar por subred CIDR o VLAN"
                value={networkFilter}
                onChange={(e) => setNetworkFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Todas las redes CIDR / VLANs</option>
                {networksForFilter.map((net) => (
                  <option key={net.id} value={net.id}>
                    {net.name} ({net.cidr}{net.vlanId ? ` · VLAN ${net.vlanId}` : ''})
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filtrar por proveedor"
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todos los proveedores</option>
              {distinctVendors.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setRoleFilter('all');
                    setGroupFilter('all');
                    setNetworkFilter('all');
                    setVendorFilter('all');
                    setVisibility('visible_only');
                  }}
                  className="text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Restablecer filtros
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {installations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Dispositivos encontrados ({items.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Usa «Columnas e iconos» arriba para personalizar la tabla
            </span>
          </div>

          {items.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-800">
              <Server className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                No hay dispositivos que coincidan con la vista actual.
              </p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    {activeColumns.map((col) => (
                      <th key={col} className="px-3 py-2.5 font-semibold first:pl-0">
                        {INVENTORY_COLUMN_LABELS[col]}
                      </th>
                    ))}
                    <th className="py-2.5 pl-3 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                  {items.map((item) => {
                    const { device: dev } = item;
                    return (
                      <tr
                        key={dev.id}
                        className={`align-top transition ${
                          dev.isHidden
                            ? 'bg-slate-100/60 opacity-75 dark:bg-slate-900/40'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-900/40'
                        }`}
                      >
                        {activeColumns.map((col) => (
                          <td key={col} className="px-3 py-3 first:pl-0">
                            {renderCellContent(col, item)}
                          </td>
                        ))}

                        <td className="py-3 pl-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setAddressingDevice(dev)}
                              title="Gestionar interfaces y direcciones IPv4"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                              aria-label={`Interfaces e IPs de ${dev.name}`}
                            >
                              <Cable className="h-3.5 w-3.5" />
                              <span>IPs</span>
                            </button>

                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => {
                                setEditingDevice(dev);
                                setDeviceModalOpen(true);
                              }}
                              title="Editar ficha de dispositivo"
                              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                              aria-label={`Editar ${dev.name}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>

                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => void handleDuplicateDevice(dev)}
                              title="Duplicar dispositivo"
                              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                              aria-label={`Duplicar ${dev.name}`}
                            >
                              <Copy className="h-4 w-4" />
                            </button>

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
                              onClick={() => setDeleteTarget(dev)}
                              title="Eliminar dispositivo"
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                              aria-label={`Eliminar ${dev.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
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
                ? 'Cambios del dispositivo guardados en IndexedDB.'
                : 'Nuevo dispositivo registrado en IndexedDB.')
          );
        }}
      />

      <InventoryExportModal
        open={exportModalOpen}
        installations={installations}
        currentFilteredItems={items}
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

      <ConfirmDialog
        open={deleteTarget !== null}
        requireChallengeCode
        title="Eliminar dispositivo del inventario"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar «${deleteTarget.name}» junto con sus interfaces, IPs y enlaces directos? Podrás revertirlo desde el aviso «Deshacer borrado».`
            : ''
        }
        confirmLabel="Sí, eliminar dispositivo"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
