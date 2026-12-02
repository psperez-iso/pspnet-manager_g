import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Cable,
  ImagePlus,
  Plus,
  RotateCcw,
  Shield,
  X,
} from 'lucide-react';
import {
  BUILTIN_ICON_KEYS,
  BUILTIN_ICON_LABELS,
  CONNECTION_STATES,
  CONNECTION_STATE_LABELS,
  DEVICE_ROLES,
  DEVICE_ROLE_LABELS,
  type ConnectionValidationState,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type { Device, Installation } from '../../domain/models/entities';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { interfaceRepository } from '../../storage/repositories/interfaceRepository';
import { connectionRepository } from '../../storage/repositories/connectionRepository';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';
import {
  CustomFieldsEditor,
  customFieldRowsToRecord,
  recordToCustomFieldRows,
  type CustomFieldRow,
} from '../../components/ui/CustomFieldsEditor';
import {
  DeviceIconBadge,
  readAndResizeIconImageFile,
} from '../../components/ui/DeviceIconBadge';
import { useAppContext } from '../../app/AppContext';

const SUGGESTED_VENDORS = [
  'Cisco',
  'Fortinet',
  'Siemens',
  'GE/SIEMSA',
  'Ingeteam',
  'Gamesa',
  'Isotrol',
  'SDI',
  'Moxa',
  'Hirschmann',
  'Teltonika',
  'Phoenix Contact',
  'Schneider Electric',
  'ABB',
  'Huawei',
  'SMA',
  'Fujitsu / IBM',
];

interface InlineCableDraft {
  id: string;
  localPortName: string;
  remoteDeviceQuery: string;
  remotePortName: string;
  validationState: ConnectionValidationState;
}

interface DeviceFormModalProps {
  open: boolean;
  installations: Installation[];
  defaultInstallationId?: string;
  editingDevice: Device | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (summaryMessage?: string) => void;
}

export const DeviceFormModal: React.FC<DeviceFormModalProps> = ({
  open,
  installations,
  defaultInstallationId,
  editingDevice,
  readOnly,
  onClose,
  onSaved,
}) => {
  const { settings } = useAppContext();
  const showIds = Boolean(settings?.showTechnicalIds);

  const [installationId, setInstallationId] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<DeviceRole>('switch');
  const [vendor, setVendor] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [groupId, setGroupId] = useState('');
  const [parentDeviceId, setParentDeviceId] = useState('');
  const [natFirewallDeviceId, setNatFirewallDeviceId] = useState('');
  const [iconOverride, setIconOverride] = useState<string>('');
  const [isVirtual, setIsVirtual] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [incomingPorts, setIncomingPorts] = useState('');
  const [outgoingPorts, setOutgoingPorts] = useState('');
  const [externalAccess, setExternalAccess] = useState(false);
  const [notes, setNotes] = useState('');
  const [customRows, setCustomRows] = useState<CustomFieldRow[]>([]);

  const [cableDrafts, setCableDrafts] = useState<InlineCableDraft[]>([]);
  const [localPortInput, setLocalPortInput] = useState('');
  const [remoteDevInput, setRemoteDevInput] = useState('');
  const [remotePortInput, setRemotePortInput] = useState('');
  const [cableStateInput, setCableStateInput] =
    useState<ConnectionValidationState>('confirmed');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCableDrafts([]);
    setLocalPortInput('');
    setRemoteDevInput('');
    setRemotePortInput('');
    setCableStateInput('confirmed');

    if (editingDevice) {
      setInstallationId(editingDevice.installationId);
      setName(editingDevice.name);
      setRole(editingDevice.role);
      setVendor(editingDevice.vendor);
      setModel(editingDevice.model ?? '');
      setSerialNumber(editingDevice.serialNumber ?? '');
      setGroupId(editingDevice.groupId ?? '');
      setParentDeviceId(editingDevice.parentDeviceId ?? '');
      setNatFirewallDeviceId(editingDevice.natFirewallDeviceId ?? '');
      setIconOverride(editingDevice.iconOverride ?? '');
      setIsVirtual(editingDevice.isVirtual);
      setIsHidden(editingDevice.isHidden);
      setIncomingPorts(editingDevice.incomingPorts ?? '');
      setOutgoingPorts(editingDevice.outgoingPorts ?? '');
      setExternalAccess(Boolean(editingDevice.externalAccess));
      setNotes(editingDevice.notes);
      setCustomRows(recordToCustomFieldRows(editingDevice.customFields));
    } else {
      const initialInst =
        defaultInstallationId && defaultInstallationId !== 'all'
          ? defaultInstallationId
          : installations[0]?.id ?? '';
      setInstallationId(initialInst);
      setName('');
      setRole('switch');
      setVendor('');
      setModel('');
      setSerialNumber('');
      setGroupId('');
      setParentDeviceId('');
      setNatFirewallDeviceId('');
      setIconOverride('');
      setIsVirtual(false);
      setIsHidden(false);
      setIncomingPorts('');
      setOutgoingPorts('');
      setExternalAccess(false);
      setNotes('');
      setCustomRows([]);
    }
  }, [open, editingDevice, defaultInstallationId, installations]);

  const availableGroups = useLiveQuery(
    () =>
      installationId
        ? groupRepository.listByInstallation(installationId)
        : Promise.resolve([]),
    [installationId],
    []
  );

  const installationDevices = useLiveQuery(
    () =>
      installationId
        ? deviceRepository.listByInstallation(installationId, true)
        : Promise.resolve([]),
    [installationId],
    []
  );

  const existingDeviceInterfaces = useLiveQuery(
    () =>
      editingDevice
        ? interfaceRepository.listByDevice(editingDevice.id)
        : Promise.resolve([]),
    [editingDevice?.id],
    []
  );

  const existingVendors = useLiveQuery(
    () => deviceRepository.listDistinctVendors(),
    [],
    []
  );

  if (!open) return null;

  const vendorOptions = Array.from(
    new Set([...SUGGESTED_VENDORS, ...existingVendors])
  ).sort((a, b) => a.localeCompare(b, 'es'));

  const firewallCandidates = installationDevices.filter(
    (d) =>
      d.id !== editingDevice?.id &&
      (d.role === 'firewall' || d.role === 'router')
  );

  const cleanLocalPort = sanitizeText(localPortInput);
  const cleanRemoteQuery = sanitizeText(remoteDevInput);

  const matchedRemoteDevice = cleanRemoteQuery
    ? installationDevices.find(
        (d) =>
          d.id !== editingDevice?.id &&
          (d.id === cleanRemoteQuery ||
            normalizeForSearch(d.name) === normalizeForSearch(cleanRemoteQuery))
      )
    : undefined;

  const duplicateLocalPortWarning =
    cleanLocalPort.length > 0 &&
    (existingDeviceInterfaces.some(
      (i) => normalizeForSearch(i.name) === normalizeForSearch(cleanLocalPort)
    ) ||
      cableDrafts.some(
        (c) =>
          normalizeForSearch(c.localPortName) ===
          normalizeForSearch(cleanLocalPort)
      ));

  const missingRemoteDeviceWarning =
    cleanRemoteQuery.length > 0 && !matchedRemoteDevice;

  const handleAddCableDraft = () => {
    if (!cleanLocalPort) {
      setError('Indica la boca Ethernet local (ej. ETH 2).');
      return;
    }
    if (!cleanRemoteQuery) {
      setError('Indica el dispositivo remoto con el que conecta el cable.');
      return;
    }
    setError(null);
    setCableDrafts((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        localPortName: cleanLocalPort,
        remoteDeviceQuery: cleanRemoteQuery,
        remotePortName: sanitizeText(remotePortInput) || 'ETH1',
        validationState: cableStateInput,
      },
    ]);
    setLocalPortInput('');
    setRemoteDevInput('');
    setRemotePortInput('');
  };

  const handleUploadCustomIcon = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readAndResizeIconImageFile(file);
      setIconOverride(dataUrl);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cargar el icono.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleInstallationChange = (nextInstId: string) => {
    setInstallationId(nextInstId);
    setGroupId('');
    setParentDeviceId('');
    setNatFirewallDeviceId('');
    setCableDrafts([]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const customFields = customFieldRowsToRecord(customRows);
      let savedDevice: Device;

      if (editingDevice) {
        savedDevice = await deviceRepository.update(editingDevice.id, {
          name,
          role,
          vendor,
          model,
          serialNumber,
          groupId: groupId || undefined,
          parentDeviceId: parentDeviceId || undefined,
          natFirewallDeviceId: natFirewallDeviceId || undefined,
          iconOverride: iconOverride || undefined,
          isVirtual,
          isHidden,
          incomingPorts,
          outgoingPorts,
          externalAccess,
          customFields,
          notes,
        });
      } else {
        savedDevice = await deviceRepository.create({
          installationId,
          name,
          role,
          vendor,
          model,
          serialNumber,
          groupId: groupId || undefined,
          parentDeviceId: parentDeviceId || undefined,
          natFirewallDeviceId: natFirewallDeviceId || undefined,
          iconOverride: iconOverride || undefined,
          isVirtual,
          isHidden,
          incomingPorts,
          outgoingPorts,
          externalAccess,
          customFields,
          notes,
        });
      }

      const warnings: string[] = [];
      for (const draft of cableDrafts) {
        const localRes = await interfaceRepository.findOrCreateByName({
          deviceId: savedDevice.id,
          portName: draft.localPortName,
          validationState: draft.validationState,
        });
        if (localRes.alreadyExisted) {
          warnings.push(
            `Aviso: el puerto «${draft.localPortName}» ya existía en «${savedDevice.name}» (posible duplicidad de boca).`
          );
        }

        const latestDevices = await deviceRepository.listByInstallation(
          savedDevice.installationId,
          true
        );
        const peer = latestDevices.find(
          (d) =>
            d.id !== savedDevice.id &&
            normalizeForSearch(d.name) ===
              normalizeForSearch(draft.remoteDeviceQuery)
        );

        if (!peer) {
          await interfaceRepository.update(localRes.iface.id, {
            validationState: 'pending_validation',
            notes: `Pendiente de conectar con equipo «${draft.remoteDeviceQuery}» [${draft.remotePortName}] (aún no dado de alta).`,
          });
          warnings.push(
            `Aviso: el equipo destino «${draft.remoteDeviceQuery}» no existe todavía; la boca «${draft.localPortName}» quedó en Pendiente de validar.`
          );
        } else {
          const remoteRes = await interfaceRepository.findOrCreateByName({
            deviceId: peer.id,
            portName: draft.remotePortName,
            validationState: draft.validationState,
          });
          if (remoteRes.alreadyExisted) {
            warnings.push(
              `Aviso: la boca «${draft.remotePortName}» ya estaba registrada en «${peer.name}».`
            );
          }

          await connectionRepository.create({
            installationId: savedDevice.installationId,
            sourceDeviceId: savedDevice.id,
            sourceInterfaceId: localRes.iface.id,
            sourcePortLabel: localRes.iface.name,
            targetDeviceId: peer.id,
            targetInterfaceId: remoteRes.iface.id,
            targetPortLabel: remoteRes.iface.name,
            mediumType: 'ethernet',
            validationState: draft.validationState,
          });
        }
      }

      onSaved(
        warnings.length > 0
          ? `Dispositivo guardado con avisos: ${warnings.join(' ')}`
          : undefined
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el dispositivo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <DeviceIconBadge
              role={role}
              iconOverride={iconOverride}
              roleDefaultIcons={settings?.roleDefaultIcons}
            />
            <div>
              <h2
                id="device-modal-title"
                className="text-lg font-bold text-slate-900 dark:text-white"
              >
                {editingDevice
                  ? `Editar dispositivo — ${editingDevice.name}`
                  : 'Nuevo dispositivo de inventario'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {editingDevice && showIds
                  ? `UUID interno: ${editingDevice.id}`
                  : 'Se permiten nombres repetidos (ej. múltiples SWITCH, Reserva o RTU Meters).'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Cerrar formulario de dispositivo"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="dev-installation"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Instalación *
              </label>
              <select
                id="dev-installation"
                required
                disabled={readOnly || submitting || Boolean(editingDevice)}
                value={installationId}
                onChange={(e) => handleInstallationChange(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {installations.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="dev-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Nombre del dispositivo *
              </label>
              <input
                id="dev-name"
                type="text"
                required
                disabled={readOnly || submitting}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Switch, Firewall, Servidor OPC…"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="dev-role"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Tipo / Rol técnico *
              </label>
              <select
                id="dev-role"
                disabled={readOnly || submitting}
                value={role}
                onChange={(e) => setRole(e.target.value as DeviceRole)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {DEVICE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {DEVICE_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="dev-vendor"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Proveedor / Fabricante
              </label>
              <input
                id="dev-vendor"
                type="text"
                list="pspnet-vendors-list"
                disabled={readOnly || submitting}
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="Ej. Cisco, Gamesa, Ingeteam"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <datalist id="pspnet-vendors-list">
                {vendorOptions.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="dev-model"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Modelo (opcional)
              </label>
              <input
                id="dev-model"
                type="text"
                disabled={readOnly || submitting}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Ej. Catalyst 2960 / FortiGate"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="dev-serial"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Número de serie
              </label>
              <input
                id="dev-serial"
                type="text"
                disabled={readOnly || submitting}
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="Ej. FTX123456"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="dev-group"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Ubicación / Armario / Grupo
              </label>
              <select
                id="dev-group"
                disabled={readOnly || submitting}
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="">Sin grupo asignado</option>
                {availableGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="dev-parent"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Unificar dentro de equipo físico (VMs / iRMC)
              </label>
              <select
                id="dev-parent"
                disabled={readOnly || submitting}
                value={parentDeviceId}
                onChange={(e) => setParentDeviceId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="">Equipo independiente (no alojado dentro de otro)</option>
                {installationDevices
                  .filter((d) => d.id !== editingDevice?.id && !d.parentDeviceId)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({DEVICE_ROLE_LABELS[d.role]})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="dev-nat-fw"
                className="flex items-center gap-1 text-xs font-semibold text-sky-800 dark:text-sky-300"
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Firewall que le hace NAT (enlace externo)</span>
              </label>
              <select
                id="dev-nat-fw"
                disabled={readOnly || submitting}
                value={natFirewallDeviceId}
                onChange={(e) => setNatFirewallDeviceId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:bg-slate-900 dark:text-white"
              >
                <option value="">Sin enlace NAT directo a Firewall</option>
                {firewallCandidates.map((fw) => (
                  <option key={fw.id} value={fw.id}>
                    {fw.name} ({DEVICE_ROLE_LABELS[fw.role]})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Selector manual de Icono o subida de imagen personalizada */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <DeviceIconBadge
                  role={role}
                  iconOverride={iconOverride}
                  roleDefaultIcons={settings?.roleDefaultIcons}
                />
                <div>
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Icono del dispositivo (en Esquemas e Inventario)
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Usa el icono por defecto de su rol en Administración, elige otro o sube tu propia imagen.
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Seleccionar icono manual"
                  disabled={readOnly || submitting}
                  value={iconOverride.startsWith('data:image/') ? '__custom__' : iconOverride}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val !== '__custom__') {
                      setIconOverride(val);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="">Por defecto según rol ({DEVICE_ROLE_LABELS[role]})</option>
                  {BUILTIN_ICON_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {BUILTIN_ICON_LABELS[k]}
                    </option>
                  ))}
                  {iconOverride.startsWith('data:image/') && (
                    <option value="__custom__">Imagen personalizada subida</option>
                  )}
                </select>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Subir imagen</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={readOnly || submitting}
                    onChange={(e) => void handleUploadCustomIcon(e)}
                    className="hidden"
                  />
                </label>

                {iconOverride && (
                  <button
                    type="button"
                    onClick={() => setIconOverride('')}
                    title="Restaurar icono por defecto del rol"
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:text-slate-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Unión directa de cable Ethernet desde la creación/edición del dispositivo */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-3.5">
            <div className="flex items-center gap-2">
              <Cable className="h-4 w-4 text-emerald-500" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Conectar bocas Ethernet directamente (ej. mi ETH 2 ↔ Switch ETH 15)
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <input
                  type="text"
                  disabled={readOnly || submitting}
                  value={localPortInput}
                  onChange={(e) => setLocalPortInput(e.target.value)}
                  placeholder="Mi boca (ej. ETH 2)"
                  aria-label="Boca Ethernet local"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="sm:col-span-4">
                <input
                  type="text"
                  list="inline-remote-devices-list"
                  disabled={readOnly || submitting}
                  value={remoteDevInput}
                  onChange={(e) => setRemoteDevInput(e.target.value)}
                  placeholder="Equipo destino (ej. Switch)"
                  aria-label="Equipo destino del cable"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <datalist id="inline-remote-devices-list">
                  {installationDevices
                    .filter((d) => d.id !== editingDevice?.id)
                    .map((d) => (
                      <option key={d.id} value={d.name} />
                    ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <input
                  type="text"
                  disabled={readOnly || submitting}
                  value={remotePortInput}
                  onChange={(e) => setRemotePortInput(e.target.value)}
                  placeholder="Su boca (ETH 15)"
                  aria-label="Boca Ethernet destino"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <select
                  aria-label="Estado de validación del cable y puerto"
                  disabled={readOnly || submitting}
                  value={cableStateInput}
                  onChange={(e) =>
                    setCableStateInput(e.target.value as ConnectionValidationState)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {CONNECTION_STATES.map((st) => (
                    <option key={st} value={st}>
                      {CONNECTION_STATE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end sm:col-span-1">
                <button
                  type="button"
                  disabled={readOnly || submitting}
                  onClick={handleAddCableDraft}
                  title="Añadir cable a la lista"
                  className="inline-flex w-full items-center justify-center rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            {duplicateLocalPortWarning && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Aviso de duplicidad: la boca «{cleanLocalPort}» ya figura en este dispositivo.
                </span>
              </p>
            )}

            {missingRemoteDeviceWarning && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Aviso: el dispositivo «{cleanRemoteQuery}» no existe aún en esta instalación. Si lo añades, tu boca quedará guardada como «Pendiente de validar» con esa referencia.
                </span>
              </p>
            )}

            {cableDrafts.length > 0 && (
              <div className="mt-2.5 space-y-1.5">
                {cableDrafts.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <span className="font-mono">
                      <strong>{c.localPortName}</strong> ↔ {c.remoteDeviceQuery} [
                      <strong>{c.remotePortName}</strong>] ·{' '}
                      <span className="text-[11px] text-slate-500">
                        {CONNECTION_STATE_LABELS[c.validationState]}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCableDrafts((prev) => prev.filter((x) => x.id !== c.id))
                      }
                      className="text-red-500 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/40">
            <div>
              <label
                htmlFor="dev-in-ports"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Puertos TCP/UDP entrantes (opcional)
              </label>
              <input
                id="dev-in-ports"
                type="text"
                disabled={readOnly || submitting}
                value={incomingPorts}
                onChange={(e) => setIncomingPorts(e.target.value)}
                placeholder="Ej. 80/443/2404/3389"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="dev-out-ports"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Puertos TCP/UDP salientes (opcional)
              </label>
              <input
                id="dev-out-ports"
                type="text"
                disabled={readOnly || submitting}
                value={outgoingPorts}
                onChange={(e) => setOutgoingPorts(e.target.value)}
                placeholder="Ej. 123, 502, 2404"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={isVirtual}
                  onChange={(e) => setIsVirtual(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500"
                />
                <span>Dispositivo virtual / lógico</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={externalAccess}
                  onChange={(e) => setExternalAccess(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500"
                />
                <span>Requiere acceso externo / corporativo</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={isHidden}
                  onChange={(e) => setIsHidden(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500"
                />
                <span>Ocultar en listados principales y esquemas (sin borrarlo)</span>
              </label>
            </div>
          </div>

          <CustomFieldsEditor
            rows={customRows}
            onChange={setCustomRows}
            disabled={readOnly || submitting}
          />

          <div>
            <label
              htmlFor="dev-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Observaciones
            </label>
            <textarea
              id="dev-notes"
              rows={2}
              disabled={readOnly || submitting}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas operativas, función en planta o referencias de armario…"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={readOnly || submitting}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {editingDevice ? 'Guardar cambios' : 'Crear dispositivo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
