import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Trash2, X } from 'lucide-react';
import {
  CONNECTION_MEDIA,
  CONNECTION_MEDIUM_LABELS,
  CONNECTION_STATES,
  CONNECTION_STATE_LABELS,
  type ConnectionMediumType,
  type ConnectionValidationState,
} from '../../domain/models/catalogs';
import type { Connection, Device } from '../../domain/models/entities';
import { interfaceRepository } from '../../storage/repositories/interfaceRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { getRoleDisplayLabel } from '../../components/ui/DeviceIconBadge';
import { useAppContext } from '../../app/AppContext';
import { connectionRepository } from '../../storage/repositories/connectionRepository';

interface ConnectionFormModalProps {
  open: boolean;
  installationId: string;
  devices: Device[];
  editingConnection: Connection | null;
  initialDraft?: {
    sourceDeviceId: string;
    sourceInterfaceId?: string;
    targetDeviceId: string;
    targetInterfaceId?: string;
  } | null;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export const ConnectionFormModal: React.FC<ConnectionFormModalProps> = ({
  open,
  installationId,
  devices,
  editingConnection,
  initialDraft,
  readOnly,
  onClose,
  onSaved,
}) => {
  const [sourceDeviceId, setSourceDeviceId] = useState('');
  const [sourceInterfaceId, setSourceInterfaceId] = useState('');
  const [sourcePortLabel, setSourcePortLabel] = useState('');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [targetInterfaceId, setTargetInterfaceId] = useState('');
  const [targetPortLabel, setTargetPortLabel] = useState('');
  const [mediumType, setMediumType] = useState<ConnectionMediumType>('ethernet');
  const [protocolLabel, setProtocolLabel] = useState('');
  const [validationState, setValidationState] =
    useState<ConnectionValidationState>('confirmed');
  const { settings } = useAppContext();
  const showIds = Boolean(settings?.showTechnicalIds);
  const [isNatLink, setIsNatLink] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);

    if (editingConnection) {
      setSourceDeviceId(editingConnection.sourceDeviceId);
      setSourceInterfaceId(editingConnection.sourceInterfaceId ?? '');
      setSourcePortLabel(editingConnection.sourcePortLabel ?? '');
      setTargetDeviceId(editingConnection.targetDeviceId);
      setTargetInterfaceId(editingConnection.targetInterfaceId ?? '');
      setTargetPortLabel(editingConnection.targetPortLabel ?? '');
      setMediumType(editingConnection.mediumType);
      setProtocolLabel(editingConnection.protocolLabel ?? '');
      setValidationState(editingConnection.validationState);
      setIsNatLink(Boolean(editingConnection.isNatLink));
      setLabel(editingConnection.label ?? '');
      setNotes(editingConnection.notes);
    } else if (initialDraft) {
      setSourceDeviceId(initialDraft.sourceDeviceId);
      setSourceInterfaceId(initialDraft.sourceInterfaceId ?? '');
      setSourcePortLabel('');
      setTargetDeviceId(initialDraft.targetDeviceId);
      setTargetInterfaceId(initialDraft.targetInterfaceId ?? '');
      setTargetPortLabel('');
      setMediumType('ethernet');
      setProtocolLabel('');
      setValidationState('confirmed');
      setIsNatLink(false);
      setLabel('');
      setNotes('');
    } else {
      setSourceDeviceId(devices[0]?.id ?? '');
      setSourceInterfaceId('');
      setSourcePortLabel('');
      setTargetDeviceId(devices[1]?.id ?? devices[0]?.id ?? '');
      setTargetInterfaceId('');
      setTargetPortLabel('');
      setMediumType('ethernet');
      setProtocolLabel('');
      setValidationState('confirmed');
      setIsNatLink(false);
      setLabel('');
      setNotes('');
    }
  }, [open, editingConnection, initialDraft, devices]);

  const sourceInterfaces = useLiveQuery(
    () =>
      sourceDeviceId
        ? interfaceRepository.listByDevice(sourceDeviceId)
        : Promise.resolve([]),
    [sourceDeviceId],
    []
  );

  const targetInterfaces = useLiveQuery(
    () =>
      targetDeviceId
        ? interfaceRepository.listByDevice(targetDeviceId)
        : Promise.resolve([]),
    [targetDeviceId],
    []
  );

  if (!open) return null;

  const handleSourceIfaceChange = (nextId: string) => {
    setSourceInterfaceId(nextId);
    const found = sourceInterfaces.find((i) => i.id === nextId);
    if (found) {
      setSourcePortLabel(found.portLabel ?? found.name);
      if (found.protocolLabel && !protocolLabel) {
        setProtocolLabel(found.protocolLabel);
      }
    }
  };

  const handleTargetIfaceChange = (nextId: string) => {
    setTargetInterfaceId(nextId);
    const found = targetInterfaces.find((i) => i.id === nextId);
    if (found) {
      setTargetPortLabel(found.portLabel ?? found.name);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (editingConnection) {
        await connectionRepository.update(editingConnection.id, {
          sourceInterfaceId: sourceInterfaceId || undefined,
          sourcePortLabel: sourcePortLabel || undefined,
          targetInterfaceId: targetInterfaceId || undefined,
          targetPortLabel: targetPortLabel || undefined,
          mediumType,
          protocolLabel: protocolLabel || undefined,
          validationState,
          isNatLink,
          label: label || undefined,
          notes,
        });
        onSaved('Enlace topológico actualizado.');
      } else {
        await connectionRepository.create({
          installationId,
          sourceDeviceId,
          sourceInterfaceId: sourceInterfaceId || undefined,
          sourcePortLabel: sourcePortLabel || undefined,
          targetDeviceId,
          targetInterfaceId: targetInterfaceId || undefined,
          targetPortLabel: targetPortLabel || undefined,
          mediumType,
          protocolLabel: protocolLabel || undefined,
          validationState,
          isNatLink,
          label: label || undefined,
          notes,
        });
        onSaved('Nuevo enlace explícito registrado en IndexedDB.');
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el enlace.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingConnection) return;
    setError(null);
    try {
      await connectionRepository.delete(editingConnection.id);
      onSaved('Enlace eliminado del esquema e inventario.');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al eliminar el enlace.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2
              id="conn-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              {editingConnection
                ? 'Editar enlace de comunicaciones'
                : 'Nuevo enlace explícito entre equipos / puertos'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Define los puertos de ambos extremos (ej. ETH1 ↔ ETH3) y el estado de validación del enlace.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Cerrar formulario de enlace"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {/* Extremo A (Origen) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <span className="block text-xs font-bold text-emerald-700 uppercase dark:text-emerald-400">
              Extremo Origen
            </span>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="conn-src-dev"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Dispositivo origen *
                </label>
                <select
                  id="conn-src-dev"
                  disabled={readOnly || submitting || Boolean(editingConnection)}
                  value={sourceDeviceId}
                  onChange={(e) => {
                    setSourceDeviceId(e.target.value);
                    setSourceInterfaceId('');
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({getRoleDisplayLabel(d.role, settings?.roleCustomLabels, settings?.customDeviceTypes)}{showIds ? ` · #${d.id.slice(0, 4)}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="conn-src-if"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Interfaz / Boca origen
                </label>
                <select
                  id="conn-src-if"
                  disabled={readOnly || submitting}
                  value={sourceInterfaceId}
                  onChange={(e) => handleSourceIfaceChange(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="">Sin interfaz específica</option>
                  {sourceInterfaces.map((iface) => (
                    <option key={iface.id} value={iface.id}>
                      {iface.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="conn-src-lbl"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Etiqueta extremo origen
                </label>
                <input
                  id="conn-src-lbl"
                  type="text"
                  disabled={readOnly || submitting}
                  value={sourcePortLabel}
                  onChange={(e) => setSourcePortLabel(e.target.value)}
                  placeholder="Ej. Eth 1 / Gi0/1"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Extremo B (Destino) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50">
            <span className="block text-xs font-bold text-sky-700 uppercase dark:text-sky-400">
              Extremo Destino
            </span>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="conn-tgt-dev"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Dispositivo destino *
                </label>
                <select
                  id="conn-tgt-dev"
                  disabled={readOnly || submitting || Boolean(editingConnection)}
                  value={targetDeviceId}
                  onChange={(e) => {
                    setTargetDeviceId(e.target.value);
                    setTargetInterfaceId('');
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({getRoleDisplayLabel(d.role, settings?.roleCustomLabels, settings?.customDeviceTypes)}{showIds ? ` · #${d.id.slice(0, 4)}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="conn-tgt-if"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Interfaz / Boca destino
                </label>
                <select
                  id="conn-tgt-if"
                  disabled={readOnly || submitting}
                  value={targetInterfaceId}
                  onChange={(e) => handleTargetIfaceChange(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="">Sin interfaz específica</option>
                  {targetInterfaces.map((iface) => (
                    <option key={iface.id} value={iface.id}>
                      {iface.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="conn-tgt-lbl"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Etiqueta extremo destino
                </label>
                <input
                  id="conn-tgt-lbl"
                  type="text"
                  disabled={readOnly || submitting}
                  value={targetPortLabel}
                  onChange={(e) => setTargetPortLabel(e.target.value)}
                  placeholder="Ej. Eth 3 / Port 10"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* Propiedades del enlace */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="conn-medium"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Medio físico / lógico
              </label>
              <select
                id="conn-medium"
                disabled={readOnly || submitting}
                value={mediumType}
                onChange={(e) =>
                  setMediumType(e.target.value as ConnectionMediumType)
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {CONNECTION_MEDIA.map((m) => (
                  <option key={m} value={m}>
                    {CONNECTION_MEDIUM_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="conn-state"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Estado del enlace
              </label>
              <select
                id="conn-state"
                disabled={readOnly || submitting}
                value={validationState}
                onChange={(e) =>
                  setValidationState(e.target.value as ConnectionValidationState)
                }
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {CONNECTION_STATES.map((st) => (
                  <option key={st} value={st}>
                    {CONNECTION_STATE_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="conn-proto"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Protocolo / Etiqueta central
              </label>
              <input
                id="conn-proto"
                type="text"
                disabled={readOnly || submitting}
                value={protocolLabel}
                onChange={(e) => setProtocolLabel(e.target.value)}
                placeholder="Ej. DLMS, Trunk, OPC"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="conn-label"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Nombre / Código de latiguillo (opcional)
              </label>
              <input
                id="conn-label"
                type="text"
                disabled={readOnly || submitting}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ej. FO-SET-01"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-sky-800 dark:text-sky-300">
                <input
                  type="checkbox"
                  disabled={readOnly || submitting}
                  checked={isNatLink}
                  onChange={(e) => setIsNatLink(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-500"
                />
                <span>Marcar este enlace con indicación visual «NAT» (equipo traducido por Firewall)</span>
              </label>
            </div>
            <div>
              <label
                htmlFor="conn-notes"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Observaciones
              </label>
              <input
                id="conn-notes"
                type="text"
                disabled={readOnly || submitting}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notas sobre tendido o estado…"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div>
              {editingConnection && (
                <button
                  type="button"
                  disabled={readOnly || submitting}
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-500/20 dark:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Eliminar enlace</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {editingConnection &&
                editingConnection.validationState !== 'confirmed' && (
                  <button
                    type="button"
                    disabled={readOnly || submitting}
                    onClick={async () => {
                      await connectionRepository.confirmSuggestedConnection(
                        editingConnection.id
                      );
                      onSaved('Enlace confirmado manualmente.');
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Confirmar enlace</span>
                  </button>
                )}

              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>

              <button
                type="submit"
                disabled={readOnly || submitting}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {editingConnection ? 'Guardar cambios' : 'Crear enlace'}
              </button>
            </div>
          </div>
        </form>

        <ConfirmDialog
        requireChallengeCode
          open={confirmDeleteOpen}
          title="Eliminar enlace de comunicaciones"
          description="¿Estás seguro de eliminar este enlace entre equipos/puertos? Podrás deshacerlo inmediatamente desde el aviso inferior."
          confirmLabel="Sí, eliminar enlace"
          onConfirm={() => {
            setConfirmDeleteOpen(false);
            void handleDelete();
          }}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      </div>
    </div>
  );
};
