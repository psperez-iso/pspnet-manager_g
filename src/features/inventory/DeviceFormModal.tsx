import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Info, X } from 'lucide-react';
import {
  DEVICE_ROLES,
  DEVICE_ROLE_LABELS,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type { Device, Installation } from '../../domain/models/entities';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import {
  CustomFieldsEditor,
  customFieldRowsToRecord,
  recordToCustomFieldRows,
  type CustomFieldRow,
} from '../../components/ui/CustomFieldsEditor';

const SUGGESTED_VENDORS = [
  'Cisco',
  'Fortinet',
  'Siemens',
  'GE/SIEMSA',
  'Ingeteam',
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

interface DeviceFormModalProps {
  open: boolean;
  installations: Installation[];
  defaultInstallationId?: string;
  editingDevice: Device | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: () => void;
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
  const [installationId, setInstallationId] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<DeviceRole>('switch');
  const [vendor, setVendor] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [groupId, setGroupId] = useState('');
  const [parentDeviceId, setParentDeviceId] = useState('');
  const [isVirtual, setIsVirtual] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [incomingPorts, setIncomingPorts] = useState('');
  const [outgoingPorts, setOutgoingPorts] = useState('');
  const [externalAccess, setExternalAccess] = useState(false);
  const [notes, setNotes] = useState('');
  const [customRows, setCustomRows] = useState<CustomFieldRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingDevice) {
      setInstallationId(editingDevice.installationId);
      setName(editingDevice.name);
      setRole(editingDevice.role);
      setVendor(editingDevice.vendor);
      setModel(editingDevice.model ?? '');
      setSerialNumber(editingDevice.serialNumber ?? '');
      setGroupId(editingDevice.groupId ?? '');
      setParentDeviceId(editingDevice.parentDeviceId ?? '');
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

  const availableParentDevices = useLiveQuery(
    () =>
      installationId
        ? deviceRepository.listByInstallation(installationId, true)
        : Promise.resolve([]),
    [installationId],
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

  const handleInstallationChange = (nextInstId: string) => {
    setInstallationId(nextInstId);
    setGroupId('');
    setParentDeviceId('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const customFields = customFieldRowsToRecord(customRows);
      if (editingDevice) {
        await deviceRepository.update(editingDevice.id, {
          name,
          role,
          vendor,
          model,
          serialNumber,
          groupId: groupId || undefined,
          parentDeviceId: parentDeviceId || undefined,
          isVirtual,
          isHidden,
          incomingPorts,
          outgoingPorts,
          externalAccess,
          customFields,
          notes,
        });
      } else {
        await deviceRepository.create({
          installationId,
          name,
          role,
          vendor,
          model,
          serialNumber,
          groupId: groupId || undefined,
          parentDeviceId: parentDeviceId || undefined,
          isVirtual,
          isHidden,
          incomingPorts,
          outgoingPorts,
          externalAccess,
          customFields,
          notes,
        });
      }
      onSaved();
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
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
              {editingDevice
                ? `UUID interno único: ${editingDevice.id}`
                : 'Se permiten nombres repetidos (ej. múltiples SWITCH, Reserva o RTU Meters); cada equipo recibe un UUID propio.'}
            </p>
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
            <div className="lg:col-span-1">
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

            <div className="lg:col-span-1">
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
                placeholder="Ej. SWITCH, SCADA A, Inverter 1 Control…"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="lg:col-span-1">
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
                placeholder="Ej. Cisco, GE/SIEMSA, Ingeteam"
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
                placeholder="Ej. Catalyst 2960 / FortiGate 60F"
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

            <div className="sm:col-span-2">
              <label
                htmlFor="dev-parent"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Chasis o equipo físico anfitrión (opcional, para VMs / Hyper-V / iRMC)
              </label>
              <select
                id="dev-parent"
                disabled={readOnly || submitting}
                value={parentDeviceId}
                onChange={(e) => setParentDeviceId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="">Equipo independiente (sin anfitrión)</option>
                {availableParentDevices
                  .filter((d) => d.id !== editingDevice?.id)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({DEVICE_ROLE_LABELS[d.role]} · ID {d.id.slice(0, 6)})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Puertos lógicos TCP/UDP y opciones booleanas */}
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={isVirtual}
                  onChange={(e) => setIsVirtual(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                />
                <span>Dispositivo virtual / lógico</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={externalAccess}
                  onChange={(e) => setExternalAccess(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
                />
                <span>Requiere acceso externo / corporativo</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={isHidden}
                  onChange={(e) => setIsHidden(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-500 focus:ring-emerald-500"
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
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-sky-500/25 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-900 dark:text-sky-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" />
            <span>
              Tras guardar el dispositivo, pulsa el botón <strong>IPs</strong> en la fila del inventario para registrar sus interfaces físicas/virtuales y múltiples direcciones IPv4 (locales, adicionales, NAT corporativas EXP/TSO o gestión).
            </span>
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
