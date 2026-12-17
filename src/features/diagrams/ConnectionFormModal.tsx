import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Link2, Palette, RotateCcw, Trash2, X } from 'lucide-react';
import {
  CONNECTION_MEDIA,
  CONNECTION_MEDIUM_LABELS,
  CONNECTION_STATES,
  CONNECTION_STATE_LABELS,
  type ConnectionMediumType,
  type ConnectionValidationState,
} from '../../domain/models/catalogs';
import type {
  Connection,
  Device,
  Diagram,
  DiagramCabinetViewMode,
  EdgeLineDashStyle,
  EdgeVisualStyleOverride,
  Installation,
  IpAddress,
  Network,
} from '../../domain/models/entities';
import { interfaceRepository } from '../../storage/repositories/interfaceRepository';
import { db } from '../../storage/db';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { AppColorPalettePicker } from '../../components/ui/AppColorPalettePicker';
import { diagramRepository } from '../../storage/repositories/diagramRepository';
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
  diagramId?: string;
  activeViewMode?: DiagramCabinetViewMode;
  currentEdgeStyle?: EdgeVisualStyleOverride;
  onDiagramUpdated?: (updated: Diagram) => void;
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
  diagramId,
  activeViewMode,
  currentEdgeStyle,
  onDiagramUpdated,
  readOnly,
  onClose,
  onSaved,
}) => {
  const [sourceDeviceId, setSourceDeviceId] = useState('');
  const [sourceInterfaceId, setSourceInterfaceId] = useState('');
  const [sourcePortLabel, setSourcePortLabel] = useState('');
  const [sourceIpId, setSourceIpId] = useState('');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [targetInterfaceId, setTargetInterfaceId] = useState('');
  const [targetPortLabel, setTargetPortLabel] = useState('');
  const [targetIpId, setTargetIpId] = useState('');
  const [associatedVlanIdText, setAssociatedVlanIdText] = useState('');
  const [mediumType, setMediumType] = useState<ConnectionMediumType>('ethernet');
  const [protocolLabel, setProtocolLabel] = useState('');
  const [validationState, setValidationState] =
    useState<ConnectionValidationState>('confirmed');
  const { settings } = useAppContext();
  const showIds = Boolean(settings?.showTechnicalIds);
  const [isNatLink, setIsNatLink] = useState(false);
  const [isInterPlantLink, setIsInterPlantLink] = useState(false);
  const [targetInstallationId, setTargetInstallationId] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');

  const [customStrokeColor, setCustomStrokeColor] = useState<string>('');
  const [customDashStyle, setCustomDashStyle] = useState<
    EdgeLineDashStyle | 'auto'
  >('auto');
  const [customStrokeWidth, setCustomStrokeWidth] = useState<string>('auto');
  const [customAnimated, setCustomAnimated] = useState<boolean>(false);
  const [resetLabelRatiosRequested, setResetLabelRatiosRequested] =
    useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);

    if (editingConnection) {
      setSourceDeviceId(editingConnection.sourceDeviceId);
      setSourceInterfaceId(editingConnection.sourceInterfaceId ?? '');
      setSourcePortLabel(editingConnection.sourcePortLabel ?? '');
      setSourceIpId(editingConnection.sourceIpId ?? '');
      setTargetDeviceId(editingConnection.targetDeviceId);
      setTargetInterfaceId(editingConnection.targetInterfaceId ?? '');
      setTargetPortLabel(editingConnection.targetPortLabel ?? '');
      setTargetIpId(editingConnection.targetIpId ?? '');
      setAssociatedVlanIdText(
        editingConnection.associatedVlanId !== undefined
          ? String(editingConnection.associatedVlanId)
          : ''
      );
      setMediumType(editingConnection.mediumType);
      setProtocolLabel(editingConnection.protocolLabel ?? '');
      setValidationState(editingConnection.validationState);
      setIsNatLink(Boolean(editingConnection.isNatLink));
      const crossPlant = Boolean(
        editingConnection.isInterPlantLink ||
          (editingConnection.targetInstallationId &&
            editingConnection.targetInstallationId !==
              editingConnection.installationId)
      );
      setIsInterPlantLink(crossPlant);
      setTargetInstallationId(
        editingConnection.targetInstallationId ??
          editingConnection.installationId
      );
      setLabel(
        editingConnection.label ??
          (crossPlant
            ? settings?.interPlantLinkDefaultLabel ?? 'enlace'
            : '')
      );
      setNotes(editingConnection.notes);
      setCustomStrokeColor(currentEdgeStyle?.strokeColor ?? '');
      setCustomDashStyle(currentEdgeStyle?.dashStyle ?? 'auto');
      setCustomStrokeWidth(
        currentEdgeStyle?.strokeWidth !== undefined
          ? String(currentEdgeStyle.strokeWidth)
          : 'auto'
      );
      setCustomAnimated(Boolean(currentEdgeStyle?.animated));
      setResetLabelRatiosRequested(false);
    } else if (initialDraft) {
      setSourceDeviceId(initialDraft.sourceDeviceId);
      setSourceInterfaceId(initialDraft.sourceInterfaceId ?? '');
      setSourcePortLabel('');
      setSourceIpId('');
      setTargetDeviceId(initialDraft.targetDeviceId);
      setTargetInterfaceId(initialDraft.targetInterfaceId ?? '');
      setTargetPortLabel('');
      setTargetIpId('');
      setAssociatedVlanIdText('');
      setMediumType('ethernet');
      setProtocolLabel('');
      setValidationState('confirmed');
      setIsNatLink(false);
      const srcObj = devices.find((d) => d.id === initialDraft.sourceDeviceId);
      const tgtObj = devices.find((d) => d.id === initialDraft.targetDeviceId);
      const crossDraft = Boolean(
        srcObj && tgtObj && srcObj.installationId !== tgtObj.installationId
      );
      setIsInterPlantLink(crossDraft);
      setTargetInstallationId(tgtObj?.installationId ?? installationId);
      setLabel(
        crossDraft ? settings?.interPlantLinkDefaultLabel ?? 'enlace' : ''
      );
      setNotes('');
      setCustomStrokeColor('');
      setCustomDashStyle('auto');
      setCustomStrokeWidth('auto');
      setCustomAnimated(false);
      setResetLabelRatiosRequested(false);
    } else {
      setSourceDeviceId(devices[0]?.id ?? '');
      setSourceInterfaceId('');
      setSourcePortLabel('');
      setSourceIpId('');
      setTargetDeviceId(devices[1]?.id ?? devices[0]?.id ?? '');
      setTargetInterfaceId('');
      setTargetPortLabel('');
      setTargetIpId('');
      setAssociatedVlanIdText('');
      setMediumType('ethernet');
      setProtocolLabel('');
      setValidationState('confirmed');
      setIsNatLink(false);
      setIsInterPlantLink(false);
      setTargetInstallationId(installationId);
      setLabel('');
      setNotes('');
      setCustomStrokeColor('');
      setCustomDashStyle('auto');
      setCustomStrokeWidth('auto');
      setCustomAnimated(false);
      setResetLabelRatiosRequested(false);
    }
  }, [open, editingConnection, initialDraft, devices, currentEdgeStyle, installationId, settings?.interPlantLinkDefaultLabel]);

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

  const installationIps = useLiveQuery(
    async (): Promise<IpAddress[]> =>
      installationId
        ? db.ipAddresses.where('installationId').equals(installationId).toArray()
        : [],
    [installationId],
    [] as IpAddress[]
  );

  const installationNetworks = useLiveQuery(
    async (): Promise<Network[]> =>
      installationId
        ? db.networks.where('installationId').equals(installationId).toArray()
        : [],
    [installationId],
    [] as Network[]
  );

  const allInstallationsInDb = useLiveQuery(
    async (): Promise<Installation[]> => db.installations.toArray(),
    [],
    [] as Installation[]
  );

  const peerPlantDevices = useLiveQuery(
    async (): Promise<Device[]> =>
      isInterPlantLink && targetInstallationId
        ? db.devices
            .where('installationId')
            .equals(targetInstallationId)
            .toArray()
        : [],
    [isInterPlantLink, targetInstallationId],
    [] as Device[]
  );

  const peerPlantIps = useLiveQuery(
    async (): Promise<IpAddress[]> =>
      isInterPlantLink && targetInstallationId
        ? db.ipAddresses
            .where('installationId')
            .equals(targetInstallationId)
            .toArray()
        : [],
    [isInterPlantLink, targetInstallationId],
    [] as IpAddress[]
  );

  const effectiveSourceInstallationId =
    editingConnection?.installationId ??
    devices.find((d) => d.id === sourceDeviceId)?.installationId ??
    installationId;

  const selectableTargetDevices = isInterPlantLink
    ? peerPlantDevices.filter((d) => !d.isHidden && d.role !== 'device_cluster')
    : devices;

  const sourceDeviceIps = installationIps.filter(
    (ip) => ip.deviceId === sourceDeviceId
  );
  const targetDeviceIps = (
    isInterPlantLink ? peerPlantIps : installationIps
  ).filter((ip) => ip.deviceId === targetDeviceId);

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
      let targetEdgeId: string;
      if (editingConnection) {
        const parsedVlan =
          associatedVlanIdText.trim() !== ''
            ? Number(associatedVlanIdText)
            : undefined;
        await connectionRepository.update(editingConnection.id, {
          sourceInterfaceId: sourceInterfaceId || undefined,
          sourcePortLabel: sourcePortLabel || undefined,
          sourceIpId: sourceIpId || undefined,
          targetInstallationId: isInterPlantLink
            ? targetInstallationId || undefined
            : undefined,
          targetDeviceId,
          targetInterfaceId: targetInterfaceId || undefined,
          targetPortLabel: targetPortLabel || undefined,
          targetIpId: targetIpId || undefined,
          associatedVlanId: Number.isFinite(parsedVlan) ? parsedVlan : undefined,
          mediumType,
          protocolLabel: protocolLabel || undefined,
          validationState,
          isNatLink,
          isInterPlantLink,
          label:
            label ||
            (isInterPlantLink
              ? settings?.interPlantLinkDefaultLabel ?? 'enlace'
              : undefined),
          notes,
        });
        targetEdgeId = editingConnection.id;
      } else {
        const parsedVlan =
          associatedVlanIdText.trim() !== ''
            ? Number(associatedVlanIdText)
            : undefined;
        const createdConn = await connectionRepository.create({
          installationId: effectiveSourceInstallationId,
          targetInstallationId: isInterPlantLink
            ? targetInstallationId || undefined
            : undefined,
          sourceDeviceId,
          sourceInterfaceId: sourceInterfaceId || undefined,
          sourcePortLabel: sourcePortLabel || undefined,
          sourceIpId: sourceIpId || undefined,
          targetDeviceId,
          targetInterfaceId: targetInterfaceId || undefined,
          targetPortLabel: targetPortLabel || undefined,
          targetIpId: targetIpId || undefined,
          associatedVlanId: Number.isFinite(parsedVlan) ? parsedVlan : undefined,
          mediumType,
          protocolLabel: protocolLabel || undefined,
          validationState,
          isNatLink,
          isInterPlantLink,
          label:
            label ||
            (isInterPlantLink
              ? settings?.interPlantLinkDefaultLabel ?? 'enlace'
              : undefined),
          notes,
        });
        targetEdgeId = createdConn.id;
      }

      if (diagramId && activeViewMode) {
        const hasAnyVisualCustom =
          Boolean(customStrokeColor) ||
          customDashStyle !== 'auto' ||
          customStrokeWidth !== 'auto' ||
          customAnimated;

        if (!hasAnyVisualCustom && resetLabelRatiosRequested) {
          const upd = await diagramRepository.resetEdgeVisualStyle(
            diagramId,
            targetEdgeId,
            activeViewMode
          );
          onDiagramUpdated?.(upd);
        } else if (
          hasAnyVisualCustom ||
          currentEdgeStyle !== undefined ||
          resetLabelRatiosRequested
        ) {
          const upd = await diagramRepository.updateEdgeVisualStyle(
            diagramId,
            targetEdgeId,
            activeViewMode,
            {
              strokeColor: customStrokeColor || undefined,
              dashStyle:
                customDashStyle === 'auto' ? undefined : customDashStyle,
              strokeWidth:
                customStrokeWidth === 'auto'
                  ? undefined
                  : Number(customStrokeWidth),
              animated: customAnimated || undefined,
              ...(resetLabelRatiosRequested
                ? {
                    centerLabelPosRatio: undefined,
                    sourcePillPosRatio: undefined,
                    targetPillPosRatio: undefined,
                  }
                : {}),
            }
          );
          onDiagramUpdated?.(upd);
        }
      }

      onSaved(
        editingConnection
          ? 'Enlace y estilo visual actualizados.'
          : 'Nuevo enlace registrado correctamente.'
      );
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
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-[#223042]">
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
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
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
                    setSourceIpId('');
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  IP / Red del dispositivo origen para esta boca
                </label>
                <select
                  disabled={readOnly || submitting}
                  value={sourceIpId}
                  onChange={(e) => {
                    const nextIpId = e.target.value;
                    setSourceIpId(nextIpId);
                    const ipObj = sourceDeviceIps.find((x) => x.id === nextIpId);
                    if (ipObj?.vlanId !== undefined && !associatedVlanIdText) {
                      setAssociatedVlanIdText(String(ipObj.vlanId));
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">Automática según subred común</option>
                  {sourceDeviceIps.map((ip) => {
                    const net = ip.networkId
                      ? installationNetworks.find((n) => n.id === ip.networkId)
                      : undefined;
                    return (
                      <option key={ip.id} value={ip.id}>
                        {ip.address}/{ip.prefixLength}
                        {net ? ` · ${net.name}` : ''}
                        {ip.vlanId !== undefined ? ` (VLAN ${ip.vlanId})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  VLAN asociada a esta conexión (opcional)
                </label>
                <select
                  disabled={readOnly || submitting}
                  value={associatedVlanIdText}
                  onChange={(e) => setAssociatedVlanIdText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">Detectar automáticamente</option>
                  {installationNetworks
                    .filter((n) => n.vlanId !== undefined)
                    .map((n) => (
                      <option key={n.id} value={String(n.vlanId)}>
                        VLAN {n.vlanId} · {n.name} ({n.cidr})
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </div>

          {/* Extremo B (Destino — misma planta o Interconexión con otra instalación) */}
          <div
            className={`rounded-xl border p-3.5 ${
              isInterPlantLink
                ? 'border-pink-500/45 bg-pink-500/[0.05] dark:bg-[#182230]'
                : 'border-slate-200 bg-slate-50/70 dark:border-[#223042] dark:bg-[#182230]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`block text-xs font-bold uppercase ${
                  isInterPlantLink
                    ? 'text-pink-600 dark:text-pink-400'
                    : 'text-sky-700 dark:text-sky-400'
                }`}
              >
                {isInterPlantLink
                  ? 'Extremo Destino (Interconexión con otra planta)'
                  : 'Extremo Destino'}
              </span>

              {allInstallationsInDb.length > 1 && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-pink-700 dark:text-pink-300">
                  <input
                    type="checkbox"
                    disabled={readOnly || submitting}
                    checked={isInterPlantLink}
                    onChange={(e) => {
                      const nextVal = e.target.checked;
                      setIsInterPlantLink(nextVal);
                      if (nextVal) {
                        const otherInst = allInstallationsInDb.find(
                          (i) => i.id !== effectiveSourceInstallationId
                        );
                        setTargetInstallationId(otherInst?.id ?? '');
                        setTargetDeviceId('');
                        setTargetInterfaceId('');
                        if (!label) {
                          setLabel(
                            settings?.interPlantLinkDefaultLabel ?? 'enlace'
                          );
                        }
                      } else {
                        setTargetInstallationId(effectiveSourceInstallationId);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded text-pink-500"
                  />
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Interconexión con otra instalación</span>
                </label>
              )}
            </div>

            {isInterPlantLink && (
              <div className="mt-2.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Instalación destino *
                </label>
                <select
                  disabled={readOnly || submitting}
                  value={targetInstallationId}
                  onChange={(e) => {
                    setTargetInstallationId(e.target.value);
                    setTargetDeviceId('');
                    setTargetInterfaceId('');
                  }}
                  className="mt-1 w-full rounded-xl border border-pink-500/45 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:bg-[#121a24] dark:text-white"
                >
                  <option value="">— Selecciona instalación vecina —</option>
                  {allInstallationsInDb
                    .filter((i) => i.id !== effectiveSourceInstallationId)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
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
                  disabled={
                    readOnly ||
                    submitting ||
                    (Boolean(editingConnection) && !isInterPlantLink)
                  }
                  value={targetDeviceId}
                  onChange={(e) => {
                    setTargetDeviceId(e.target.value);
                    setTargetInterfaceId('');
                    setTargetIpId('');
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">— Seleccionar dispositivo —</option>
                  {selectableTargetDevices.map((d) => (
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
            </div>

            {targetDeviceIps.length > 0 && (
              <div className="mt-2.5">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  IP / Red del dispositivo destino para esta boca
                </label>
                <select
                  disabled={readOnly || submitting}
                  value={targetIpId}
                  onChange={(e) => setTargetIpId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">Automática según subred común</option>
                  {targetDeviceIps.map((ip) => {
                    const net = ip.networkId
                      ? installationNetworks.find((n) => n.id === ip.networkId)
                      : undefined;
                    return (
                      <option key={ip.id} value={ip.id}>
                        {ip.address}/{ip.prefixLength}
                        {net ? ` · ${net.name}` : ''}
                        {ip.vlanId !== undefined ? ` (VLAN ${ip.vlanId})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
            </div>
          </div>

          {diagramId && activeViewMode && (
            <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.04] dark:bg-[#182230] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-emerald-500" />
                  <div>
                    <span className="block font-bold text-slate-900 dark:text-white">
                      Estilo visual exclusivo de esta línea en este esquema (
                      {activeViewMode === 'simple'
                        ? 'Simple'
                        : activeViewMode === 'with_cabinets'
                          ? 'Con Armarios'
                          : 'Sin Armarios'}
                      )
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      Cualquier cambio de color, trazo o grosor aquí sólo afecta a esta línea y a este modo de esquema.
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={readOnly || submitting}
                  onClick={async () => {
                    setCustomStrokeColor('');
                    setCustomDashStyle('auto');
                    setCustomStrokeWidth('auto');
                    setCustomAnimated(false);
                    setResetLabelRatiosRequested(true);
                    if (diagramId && activeViewMode && editingConnection) {
                      const upd = await diagramRepository.resetEdgeVisualStyle(
                        diagramId,
                        editingConnection.id,
                        activeViewMode
                      );
                      onDiagramUpdated?.(upd);
                    }
                    onSaved('Restaurado');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Restaurar estilo y posición etiquetas</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <span className="block font-semibold text-slate-700 dark:text-slate-300">
                  Color de esta línea {customStrokeColor ? `(${customStrokeColor})` : '(Automático por VLAN / medio)'}
                </span>
                <AppColorPalettePicker
                  value={customStrokeColor || '#10b981'}
                  onChange={(hex) => setCustomStrokeColor(hex)}
                  disabled={readOnly || submitting}
                  allowClear
                  onClear={() => setCustomStrokeColor('')}
                  compact
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tipo de trazo
                  </label>
                  <select
                    disabled={readOnly || submitting}
                    value={customDashStyle}
                    onChange={(e) =>
                      setCustomDashStyle(
                        e.target.value as EdgeLineDashStyle | 'auto'
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    <option value="auto">Automático</option>
                    <option value="solid">Continuo (──────)</option>
                    <option value="dashed">Discontinuo (─ ─ ─ ─)</option>
                    <option value="dotted">Punteado (············)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Grosor de línea
                  </label>
                  <select
                    disabled={readOnly || submitting}
                    value={customStrokeWidth}
                    onChange={(e) => setCustomStrokeWidth(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    <option value="auto">Normal por defecto (2.1 px)</option>
                    <option value="1.5">Fino (1.5 px)</option>
                    <option value="2.8">Medio (2.8 px)</option>
                    <option value="3.8">Grueso (3.8 px)</option>
                    <option value="5">Muy grueso (5.0 px)</option>
                  </select>
                </div>

                <div className="flex items-end pb-1">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      disabled={readOnly || submitting}
                      checked={customAnimated}
                      onChange={(e) => setCustomAnimated(e.target.checked)}
                      className="h-4 w-4 rounded text-emerald-500"
                    />
                    <span>Animación de flujo activa</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 dark:border-[#223042]">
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
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300 dark:hover:bg-slate-800"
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
