import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Cable,
  Eye,
  EyeOff,
  Layers,
  Network as NetworkIcon,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  INTERFACE_KINDS,
  INTERFACE_KIND_LABELS,
  IP_CATEGORIES,
  IP_CATEGORY_LABELS,
  VLAN_MODES,
  VLAN_MODE_LABELS,
  type InterfaceKind,
  type IpCategory,
  type VlanMode,
} from '../../domain/models/catalogs';
import type {
  Device,
  IpAddress,
  NetworkInterface,
} from '../../domain/models/entities';
import {
  parsePrefixOrMask,
  prefixToMask,
} from '../../domain/ipv4/ipv4Engine';
import { interfaceRepository } from '../../storage/repositories/interfaceRepository';
import { ipAddressRepository } from '../../storage/repositories/ipAddressRepository';
import { networkRepository } from '../../storage/repositories/networkRepository';

interface DeviceAddressingModalProps {
  open: boolean;
  device: Device | null;
  readOnly: boolean;
  onClose: () => void;
}

export const DeviceAddressingModal: React.FC<DeviceAddressingModalProps> = ({
  open,
  device,
  readOnly,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'ips' | 'interfaces'>('ips');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingIp, setEditingIp] = useState<IpAddress | null>(null);
  const [ipCategory, setIpCategory] = useState<IpCategory>('local');
  const [ipAddress, setIpAddress] = useState('');
  const [prefixOrMask, setPrefixOrMask] = useState('24');
  const [gateway, setGateway] = useState('');
  const [selectedInterfaceId, setSelectedInterfaceId] = useState('');
  const [selectedNetworkId, setSelectedNetworkId] = useState('');
  const [linkedLocalIpId, setLinkedLocalIpId] = useState('');
  const [ipVlanId, setIpVlanId] = useState('');
  const [vrfScope, setVrfScope] = useState('');
  const [ipNotes, setIpNotes] = useState('');

  const [editingIface, setEditingIface] = useState<NetworkInterface | null>(null);
  const [ifaceName, setIfaceName] = useState('');
  const [ifaceKind, setIfaceKind] = useState<InterfaceKind>('physical');
  const [portNumber, setPortNumber] = useState('');
  const [vlanMode, setVlanMode] = useState<VlanMode | ''>('access');
  const [nativeVlanId, setNativeVlanId] = useState('');
  const [protocolLabel, setProtocolLabel] = useState('');
  const [ifaceNotes, setIfaceNotes] = useState('');

  const [bulkPrefix, setBulkPrefix] = useState('ETH');
  const [bulkStart, setBulkStart] = useState(1);
  const [bulkEnd, setBulkEnd] = useState(8);

  const deviceId = device?.id ?? '';
  const installationId = device?.installationId ?? '';

  const interfaces = useLiveQuery(
    () =>
      deviceId
        ? interfaceRepository.listByDevice(deviceId)
        : Promise.resolve([]),
    [deviceId],
    []
  );

  const detailedIps = useLiveQuery(
    () =>
      deviceId
        ? ipAddressRepository.listDetailedByDevice(deviceId)
        : Promise.resolve([]),
    [deviceId],
    []
  );

  const networks = useLiveQuery(
    () =>
      installationId
        ? networkRepository.listByInstallation(installationId)
        : Promise.resolve([]),
    [installationId],
    []
  );

  if (!open || !device) return null;

  const parsedPreviewPrefix = parsePrefixOrMask(prefixOrMask);

  const resetIpForm = () => {
    setEditingIp(null);
    setIpCategory('local');
    setIpAddress('');
    setPrefixOrMask('24');
    setGateway('');
    setSelectedInterfaceId('');
    setSelectedNetworkId('');
    setLinkedLocalIpId('');
    setIpVlanId('');
    setVrfScope('');
    setIpNotes('');
    setErrorMsg(null);
  };

  const startEditIp = (ip: IpAddress) => {
    setEditingIp(ip);
    setIpCategory(ip.category);
    setIpAddress(ip.address);
    setPrefixOrMask(String(ip.prefixLength));
    setGateway(ip.gateway ?? '');
    setSelectedInterfaceId(ip.interfaceId ?? '');
    setSelectedNetworkId(ip.networkId ?? '');
    setLinkedLocalIpId(ip.linkedLocalIpId ?? '');
    setIpVlanId(ip.vlanId !== undefined ? String(ip.vlanId) : '');
    setVrfScope(ip.vrfScope ?? '');
    setIpNotes(ip.notes);
    setErrorMsg(null);
  };

  const handleSelectNetworkPreset = (nextNetId: string) => {
    setSelectedNetworkId(nextNetId);
    if (!nextNetId) return;
    const net = networks.find((n) => n.id === nextNetId);
    if (net) {
      setPrefixOrMask(String(net.prefixLength));
      if (net.defaultGateway && !gateway) {
        setGateway(net.defaultGateway);
      }
      if (net.vlanId !== undefined && !ipVlanId) {
        setIpVlanId(String(net.vlanId));
      }
    }
  };

  const handleSaveIp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    try {
      const parsedVlan =
        ipVlanId.trim().length > 0 ? Number(ipVlanId.trim()) : undefined;

      if (editingIp) {
        await ipAddressRepository.update(editingIp.id, {
          category: ipCategory,
          address: ipAddress,
          prefixOrMask,
          gateway: gateway || undefined,
          interfaceId: selectedInterfaceId || undefined,
          networkId: selectedNetworkId || undefined,
          linkedLocalIpId: linkedLocalIpId || undefined,
          vlanId: parsedVlan,
          vrfScope: vrfScope || undefined,
          notes: ipNotes,
        });
        setFeedback('Dirección IP actualizada correctamente.');
      } else {
        await ipAddressRepository.create({
          deviceId: device.id,
          category: ipCategory,
          address: ipAddress,
          prefixOrMask,
          gateway: gateway || undefined,
          interfaceId: selectedInterfaceId || undefined,
          networkId: selectedNetworkId || undefined,
          linkedLocalIpId: linkedLocalIpId || undefined,
          vlanId: parsedVlan,
          vrfScope: vrfScope || undefined,
          notes: ipNotes,
        });
        setFeedback('Dirección IP registrada en IndexedDB.');
      }
      resetIpForm();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al guardar la dirección IP.'
      );
    }
  };

  const handleDeleteIp = async (id: string) => {
    setErrorMsg(null);
    try {
      await ipAddressRepository.delete(id);
      if (editingIp?.id === id) resetIpForm();
      setFeedback('Dirección IP eliminada.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al eliminar la dirección IP.'
      );
    }
  };

  const resetIfaceForm = () => {
    setEditingIface(null);
    setIfaceName('');
    setIfaceKind('physical');
    setPortNumber('');
    setVlanMode('access');
    setNativeVlanId('');
    setProtocolLabel('');
    setIfaceNotes('');
    setErrorMsg(null);
  };

  const startEditIface = (iface: NetworkInterface) => {
    setEditingIface(iface);
    setIfaceName(iface.name);
    setIfaceKind(iface.kind);
    setPortNumber(iface.portNumber !== undefined ? String(iface.portNumber) : '');
    setVlanMode(iface.vlanMode ?? '');
    setNativeVlanId(
      iface.nativeVlanId !== undefined ? String(iface.nativeVlanId) : ''
    );
    setProtocolLabel(iface.protocolLabel ?? '');
    setIfaceNotes(iface.notes);
    setErrorMsg(null);
  };

  const handleSaveIface = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);
    try {
      const parsedPort =
        portNumber.trim().length > 0 ? Number(portNumber.trim()) : undefined;
      const parsedNativeVlan =
        nativeVlanId.trim().length > 0
          ? Number(nativeVlanId.trim())
          : undefined;

      if (editingIface) {
        await interfaceRepository.update(editingIface.id, {
          name: ifaceName,
          kind: ifaceKind,
          portNumber: parsedPort,
          portLabel: ifaceName,
          vlanMode: vlanMode || undefined,
          nativeVlanId: parsedNativeVlan,
          protocolLabel: protocolLabel || undefined,
          notes: ifaceNotes,
        });
        setFeedback('Interfaz actualizada.');
      } else {
        await interfaceRepository.create({
          deviceId: device.id,
          name: ifaceName,
          kind: ifaceKind,
          portNumber: parsedPort,
          portLabel: ifaceName,
          vlanMode: vlanMode || undefined,
          nativeVlanId: parsedNativeVlan,
          protocolLabel: protocolLabel || undefined,
          notes: ifaceNotes,
        });
        setFeedback('Interfaz añadida al dispositivo.');
      }
      resetIfaceForm();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al guardar la interfaz.'
      );
    }
  };

  const handleGenerateBulkPorts = async () => {
    setErrorMsg(null);
    setFeedback(null);
    try {
      const generated = await interfaceRepository.createBulkEthernetPorts({
        deviceId: device.id,
        prefix: bulkPrefix,
        startPort: bulkStart,
        endPort: bulkEnd,
      });
      setFeedback(
        generated.length > 0
          ? `Se generaron ${generated.length} interfaces físicas (${bulkPrefix}${bulkStart}–${bulkPrefix}${bulkEnd}).`
          : 'Esos nombres de puerto ya existían en este dispositivo.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al generar puertos en lote.'
      );
    }
  };

  const handleToggleHideIface = async (iface: NetworkInterface) => {
    await interfaceRepository.update(iface.id, { hidden: !iface.hidden });
  };

  const handleDeleteIface = async (id: string) => {
    setErrorMsg(null);
    try {
      await interfaceRepository.deleteSafe(id);
      if (editingIface?.id === id) resetIfaceForm();
      setFeedback('Interfaz eliminada (sus IPs asociadas se conservan en el equipo).');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al eliminar la interfaz.'
      );
    }
  };

  const localCandidateIps = detailedIps.filter(
    (d) =>
      d.ip.id !== editingIp?.id &&
      (d.ip.category === 'local' ||
        d.ip.category === 'additional' ||
        d.ip.category === 'management')
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="addr-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2
              id="addr-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Interfaces y Direccionamiento IP — {device.name}
            </h2>
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
              UUID: {device.id} · Soporta múltiples IPs por interfaz e IPs corporativas/NAT sin boca física ficticia
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Cerrar ventana de direccionamiento"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('ips')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'ips'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <NetworkIcon className="h-4 w-4" />
            <span>Direcciones IPv4 ({detailedIps.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('interfaces')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'interfaces'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Cable className="h-4 w-4" />
            <span>Interfaces físicas y virtuales ({interfaces.length})</span>
          </button>
        </div>

        {feedback && (
          <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            {feedback}
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
          >
            {errorMsg}
          </div>
        )}

        {activeTab === 'ips' && (
          <div className="mt-4 space-y-5">
            <form
              onSubmit={handleSaveIp}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <h3 className="text-xs font-bold tracking-wider text-slate-700 uppercase dark:text-slate-300">
                {editingIp ? 'Editar dirección IP' : 'Añadir dirección IPv4'}
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label
                    htmlFor="ip-cat"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Tipo de dirección *
                  </label>
                  <select
                    id="ip-cat"
                    disabled={readOnly}
                    value={ipCategory}
                    onChange={(e) => setIpCategory(e.target.value as IpCategory)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {IP_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {IP_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ip-addr"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Dirección IPv4 *
                  </label>
                  <input
                    id="ip-addr"
                    type="text"
                    required
                    disabled={readOnly}
                    value={ipAddress}
                    onChange={(e) => setIpAddress(e.target.value)}
                    placeholder="Ej. 172.16.208.11 o 10.61.231.168"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ip-mask"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Prefijo CIDR o Máscara *
                  </label>
                  <input
                    id="ip-mask"
                    type="text"
                    required
                    disabled={readOnly}
                    value={prefixOrMask}
                    onChange={(e) => setPrefixOrMask(e.target.value)}
                    placeholder="Ej. 24, /26 o 255.255.255.0"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  {parsedPreviewPrefix !== null && (
                    <span className="mt-0.5 block font-mono text-[10px] text-slate-500">
                      /{parsedPreviewPrefix} ({prefixToMask(parsedPreviewPrefix)})
                    </span>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="ip-gw"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Gateway (opcional)
                  </label>
                  <input
                    id="ip-gw"
                    type="text"
                    disabled={readOnly}
                    value={gateway}
                    onChange={(e) => setGateway(e.target.value)}
                    placeholder="Ej. 172.16.208.254"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ip-iface"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Interfaz asociada (opcional)
                  </label>
                  <select
                    id="ip-iface"
                    disabled={readOnly}
                    value={selectedInterfaceId}
                    onChange={(e) => setSelectedInterfaceId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="">Sin interfaz específica (asociación lógica)</option>
                    {interfaces.map((iface) => (
                      <option key={iface.id} value={iface.id}>
                        {iface.name} ({INTERFACE_KIND_LABELS[iface.kind]})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ip-net"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Subred CIDR de planta (opcional)
                  </label>
                  <select
                    id="ip-net"
                    disabled={readOnly}
                    value={selectedNetworkId}
                    onChange={(e) => handleSelectNetworkPreset(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="">Auto-detectar por rango CIDR o ninguna</option>
                    {networks.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.cidr}{n.vlanId ? ` · VLAN ${n.vlanId}` : ''})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ip-vlan"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    VLAN ID (opcional)
                  </label>
                  <input
                    id="ip-vlan"
                    type="number"
                    min={1}
                    max={4094}
                    disabled={readOnly}
                    value={ipVlanId}
                    onChange={(e) => setIpVlanId(e.target.value)}
                    placeholder="Ej. 208"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                {(ipCategory === 'nat_corporate' ||
                  ipCategory === 'tso_telecontrol') && (
                  <>
                    <div>
                      <label
                        htmlFor="ip-vrf-scope"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Ámbito VRF / Destino
                      </label>
                      <input
                        id="ip-vrf-scope"
                        type="text"
                        disabled={readOnly}
                        value={vrfScope}
                        onChange={(e) => setVrfScope(e.target.value)}
                        placeholder={ipCategory === 'nat_corporate' ? 'EXP' : 'TSO'}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="ip-linked-local"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Traduce (NAT) hacia IP local
                      </label>
                      <select
                        id="ip-linked-local"
                        disabled={readOnly}
                        value={linkedLocalIpId}
                        onChange={(e) => setLinkedLocalIpId(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        <option value="">Sin vínculo explícito</option>
                        {localCandidateIps.map((cand) => (
                          <option key={cand.ip.id} value={cand.ip.id}>
                            {cand.ip.address}/{cand.ip.prefixLength}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label
                    htmlFor="ip-notes"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Observaciones de la IP
                  </label>
                  <input
                    id="ip-notes"
                    type="text"
                    disabled={readOnly}
                    value={ipNotes}
                    onChange={(e) => setIpNotes(e.target.value)}
                    placeholder="Ej. Acceso EXP / DCOM OPC / Reserva…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                {editingIp && (
                  <button
                    type="button"
                    onClick={resetIpForm}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancelar edición
                  </button>
                )}
                <button
                  type="submit"
                  disabled={readOnly}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{editingIp ? 'Guardar IP' : 'Añadir dirección IP'}</span>
                </button>
              </div>
            </form>

            {detailedIps.length === 0 ? (
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                Este dispositivo aún no tiene direcciones IP registradas.
              </p>
            ) : (
              <div className="space-y-2.5">
                {detailedIps.map((item) => (
                  <div
                    key={item.ip.id}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full border border-black/15"
                            style={{ backgroundColor: item.effectiveColor }}
                          />
                          <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                            {item.ip.address}/{item.ip.prefixLength}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            ({item.subnetMask})
                          </span>
                          <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                            {IP_CATEGORY_LABELS[item.ip.category]}
                          </span>
                          {item.ip.vrfScope && (
                            <span className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:text-slate-300">
                              {item.ip.vrfScope}
                            </span>
                          )}
                          {item.interfaceName ? (
                            <span className="rounded bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-800 dark:text-sky-300">
                              Interfaz: {item.interfaceName}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              Asociación lógica (sin interfaz física)
                            </span>
                          )}
                          {item.ip.vlanId !== undefined && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                              VLAN {item.ip.vlanId}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.ip.gateway && (
                            <span>
                              GW: <strong className="font-mono">{item.ip.gateway}</strong>
                            </span>
                          )}
                          {item.networkName && (
                            <span>
                              Red: <strong>{item.networkName}</strong> ({item.networkCidr})
                            </span>
                          )}
                          {item.linkedLocalIpAddress && (
                            <span>
                              NAT → IP local{' '}
                              <strong className="font-mono">
                                {item.linkedLocalIpAddress}
                              </strong>
                            </span>
                          )}
                          {item.ip.notes && <span>Nota: {item.ip.notes}</span>}
                        </div>

                        {item.issues.length > 0 && (
                          <div className="mt-1.5 space-y-1">
                            {item.issues.map((iss, idx) => (
                              <div
                                key={`${iss.code}-${idx}`}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                                  iss.severity === 'error'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>{iss.message}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => startEditIp(item.ip)}
                          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                          aria-label={`Editar IP ${item.ip.address}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => void handleDeleteIp(item.ip.id)}
                          className="rounded-md p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                          aria-label={`Eliminar IP ${item.ip.address}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'interfaces' && (
          <div className="mt-4 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-sky-500/25 bg-sky-500/5 p-3.5 text-xs">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-sky-500" />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Generación rápida de puertos físicos (switches/routers/firewalls):
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  disabled={readOnly}
                  value={bulkPrefix}
                  onChange={(e) => setBulkPrefix(e.target.value)}
                  aria-label="Prefijo de puerto"
                  className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <span>del</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  disabled={readOnly}
                  value={bulkStart}
                  onChange={(e) => setBulkStart(Number(e.target.value))}
                  aria-label="Puerto inicial"
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <span>al</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  disabled={readOnly}
                  value={bulkEnd}
                  onChange={(e) => setBulkEnd(Number(e.target.value))}
                  aria-label="Puerto final"
                  className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => void handleGenerateBulkPorts()}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  Generar lote
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSaveIface}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <h3 className="text-xs font-bold tracking-wider text-slate-700 uppercase dark:text-slate-300">
                {editingIface
                  ? 'Editar interfaz'
                  : 'Añadir interfaz individual (física, virtual SVI, gestión o serie)'}
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label
                    htmlFor="if-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Nombre / Etiqueta *
                  </label>
                  <input
                    id="if-name"
                    type="text"
                    required
                    disabled={readOnly}
                    value={ifaceName}
                    onChange={(e) => setIfaceName(e.target.value)}
                    placeholder="Ej. ETH1, VLAN208, iRMC, COM1"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="if-kind"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Clase de interfaz *
                  </label>
                  <select
                    id="if-kind"
                    disabled={readOnly}
                    value={ifaceKind}
                    onChange={(e) => setIfaceKind(e.target.value as InterfaceKind)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {INTERFACE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {INTERFACE_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="if-portnum"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Nº de boca (opcional)
                  </label>
                  <input
                    id="if-portnum"
                    type="number"
                    min={0}
                    max={512}
                    disabled={readOnly}
                    value={portNumber}
                    onChange={(e) => setPortNumber(e.target.value)}
                    placeholder="Ej. 1"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="if-vlanmode"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Modo VLAN (opcional)
                  </label>
                  <select
                    id="if-vlanmode"
                    disabled={readOnly}
                    value={vlanMode}
                    onChange={(e) => setVlanMode(e.target.value as VlanMode | '')}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    <option value="">No aplica</option>
                    {VLAN_MODES.map((m) => (
                      <option key={m} value={m}>
                        {VLAN_MODE_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="if-nativevlan"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    VLAN nativa / Access
                  </label>
                  <input
                    id="if-nativevlan"
                    type="number"
                    min={1}
                    max={4094}
                    disabled={readOnly}
                    value={nativeVlanId}
                    onChange={(e) => setNativeVlanId(e.target.value)}
                    placeholder="Ej. 208"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="if-proto"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Protocolo (ej. DLMS, Modbus)
                  </label>
                  <input
                    id="if-proto"
                    type="text"
                    disabled={readOnly}
                    value={protocolLabel}
                    onChange={(e) => setProtocolLabel(e.target.value)}
                    placeholder="Ej. DLMS / IEC-104"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="if-notes"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Notas de interfaz
                  </label>
                  <input
                    id="if-notes"
                    type="text"
                    disabled={readOnly}
                    value={ifaceNotes}
                    onChange={(e) => setIfaceNotes(e.target.value)}
                    placeholder="Ej. Uplink hacia Firewall Eth 1…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                {editingIface && (
                  <button
                    type="button"
                    onClick={resetIfaceForm}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancelar edición
                  </button>
                )}
                <button
                  type="submit"
                  disabled={readOnly}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{editingIface ? 'Guardar interfaz' : 'Añadir interfaz'}</span>
                </button>
              </div>
            </form>

            {interfaces.length === 0 ? (
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                No hay interfaces registradas en este equipo.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {interfaces.map((iface) => (
                  <div
                    key={iface.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      iface.hidden
                        ? 'border-dashed border-slate-300 bg-slate-100/60 opacity-75 dark:border-slate-700 dark:bg-slate-900/30'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60'
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {iface.name}
                        </span>
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {INTERFACE_KIND_LABELS[iface.kind]}
                        </span>
                        {iface.nativeVlanId !== undefined && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                            VLAN {iface.nativeVlanId}
                          </span>
                        )}
                        {iface.protocolLabel && (
                          <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800 dark:text-purple-300">
                            {iface.protocolLabel}
                          </span>
                        )}
                      </div>
                      {iface.notes && (
                        <span className="block text-[11px] text-slate-500">
                          {iface.notes}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => void handleToggleHideIface(iface)}
                        title={
                          iface.hidden
                            ? 'Mostrar interfaz en esquemas'
                            : 'Ocultar interfaz en esquemas sin borrarla'
                        }
                        className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                        aria-label={
                          iface.hidden
                            ? `Mostrar ${iface.name}`
                            : `Ocultar ${iface.name}`
                        }
                      >
                        {iface.hidden ? (
                          <Eye className="h-3.5 w-3.5 text-amber-500" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => startEditIface(iface)}
                        className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                        aria-label={`Editar ${iface.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => void handleDeleteIface(iface.id)}
                        className="rounded-md p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                        aria-label={`Eliminar ${iface.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
