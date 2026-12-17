import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Cable,
  Link2,
  Trash2,
  Palette,
  Plus,
  RotateCcw,
  Shield,
  X,
} from 'lucide-react';
import {
  CONNECTION_STATES,
  CONNECTION_STATE_LABELS,

  mapPortTypeToInterfaceKind,
  mapPortTypeToMedium,
  type CablePortType,
  type ConnectionValidationState,
  type DeviceRole,
} from '../../domain/models/catalogs';
import type { Connection, Device, Installation, IpAddress, Network } from '../../domain/models/entities';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { interfaceRepository } from '../../storage/repositories/interfaceRepository';
import { db } from '../../storage/db';
import { connectionRepository } from '../../storage/repositories/connectionRepository';
import {
  resolveNetworkColor,
  sortByCorporateTechnicalIpv4Priority,
} from '../../domain/ipv4/ipv4Engine';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';
import {
  CustomFieldsEditor,
  customFieldRowsToRecord,
  recordToCustomFieldRows,
  type CustomFieldRow,
} from '../../components/ui/CustomFieldsEditor';
import {
  buildSortedRoleOptions,
  DeviceIconBadge,
  getRoleDisplayLabel,
  readAndResizeIconImageFile,
  resolveEffectiveDeviceIconSpec,
} from '../../components/ui/DeviceIconBadge';
import {
  buildSortedRealisticCatalogEntries,
  RealisticDeviceIllustration,
  resolveRealisticIconSpec,
} from '../../components/ui/RealisticNetworkIcons';
import { RoleIconPickerModal } from '../../components/ui/RoleIconPickerModal';
import {
  buildCanonicalPortName,
  PortSelectorControl,
} from '../../components/ui/PortSelectorControl';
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
  'Loytec',
  'Echelon',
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
  localPortType: CablePortType;
  localPortNumber: string;
  localPortName: string;
  localIpOrVlanToken: string;
  localIpOrVlanLabel?: string;
  remoteDeviceQuery: string;
  remotePortType: CablePortType;
  remotePortNumber: string;
  remotePortName: string;
  validationState: ConnectionValidationState;
}

interface InlineInterPlantDraft {
  id: string;
  targetInstallationId: string;
  targetInstallationName: string;
  targetDeviceId: string;
  targetDeviceName: string;
  localPortType: CablePortType;
  localPortNumber: string;
  localPortName: string;
  remotePortType: CablePortType;
  remotePortNumber: string;
  remotePortName: string;
  label: string;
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
  const [role, setRole] = useState<DeviceRole | string>('');
  const [vendor, setVendor] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [groupId, setGroupId] = useState('');
  const [parentDeviceId, setParentDeviceId] = useState('');
  const [natFirewallDeviceId, setNatFirewallDeviceId] = useState('');
  const [iconOverride, setIconOverride] = useState<string>('');
  const [realisticIconOverride, setRealisticIconOverride] = useState<string>('');
  const [realisticPickerOpen, setRealisticPickerOpen] = useState(false);
  const [textColorOverride, setTextColorOverride] = useState<string>('');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [isVirtual, setIsVirtual] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [incomingPorts, setIncomingPorts] = useState('');
  const [outgoingPorts, setOutgoingPorts] = useState('');
  const [externalAccess, setExternalAccess] = useState(false);
  const [notes, setNotes] = useState('');
  const [customRows, setCustomRows] = useState<CustomFieldRow[]>([]);

  // Selector de tipo (ETH, Fibra, COM RS-485/232...) + desplegable numérico 1..48 / 1..10 editable manual
  const [cableDrafts, setCableDrafts] = useState<InlineCableDraft[]>([]);
  const [localPortType, setLocalPortType] = useState<CablePortType>('eth');
  const [localPortNumber, setLocalPortNumber] = useState('1');
  const [remoteDevInput, setRemoteDevInput] = useState('');
  const [remotePortType, setRemotePortType] = useState<CablePortType>('eth');
  const [remotePortNumber, setRemotePortNumber] = useState('1');
  const [cableStateInput, setCableStateInput] =
    useState<ConnectionValidationState>('confirmed');
  const [cableIpOrVlanToken, setCableIpOrVlanToken] = useState<string>('');

  // Interconexión con otra instalación (red compartida entre plantas)
  const [interPlantDrafts, setInterPlantDrafts] = useState<
    InlineInterPlantDraft[]
  >([]);
  const [interTargetInstId, setInterTargetInstId] = useState<string>('');
  const [interTargetDevId, setInterTargetDevId] = useState<string>('');
  const [interLocalPortType, setInterLocalPortType] =
    useState<CablePortType>('fiber');
  const [interLocalPortNumber, setInterLocalPortNumber] = useState('1');
  const [interRemotePortType, setInterRemotePortType] =
    useState<CablePortType>('fiber');
  const [interRemotePortNumber, setInterRemotePortNumber] = useState('1');
  const [interLinkLabel, setInterLinkLabel] = useState<string>('enlace');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCableDrafts([]);
    setLocalPortType('eth');
    setLocalPortNumber('1');
    setRemoteDevInput('');
    setRemotePortType('eth');
    setRemotePortNumber('1');
    setCableStateInput('confirmed');
    setCableIpOrVlanToken('');
    setInterPlantDrafts([]);
    setInterTargetInstId('');
    setInterTargetDevId('');
    setInterLocalPortType('fiber');
    setInterLocalPortNumber('1');
    setInterRemotePortType('fiber');
    setInterRemotePortNumber('1');
    setInterLinkLabel(settings?.interPlantLinkDefaultLabel ?? 'enlace');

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
      setRealisticIconOverride(editingDevice.realisticIconOverride ?? '');
      setTextColorOverride(editingDevice.textColorOverride ?? '');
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
      setRole('');
      setVendor('');
      setModel('');
      setSerialNumber('');
      setGroupId('');
      setParentDeviceId('');
      setNatFirewallDeviceId('');
      setIconOverride('');
      setRealisticIconOverride('');
      setTextColorOverride('');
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

  const editingDeviceIps = useLiveQuery(
    async (): Promise<IpAddress[]> =>
      editingDevice
        ? db.ipAddresses.where('deviceId').equals(editingDevice.id).toArray()
        : [],
    [editingDevice?.id],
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

  const peerInstallationDevices = useLiveQuery(
    async (): Promise<Device[]> =>
      interTargetInstId
        ? db.devices
            .where('installationId')
            .equals(interTargetInstId)
            .toArray()
        : [],
    [interTargetInstId],
    [] as Device[]
  );

  const existingInterPlantConns = useLiveQuery(
    async (): Promise<Connection[]> =>
      editingDevice
        ? (
            await connectionRepository.listInterPlantForInstallation(
              editingDevice.installationId
            )
          ).filter(
            (c) =>
              c.sourceDeviceId === editingDevice.id ||
              c.targetDeviceId === editingDevice.id
          )
        : [],
    [editingDevice?.id],
    [] as Connection[]
  );

  const allGlobalDevicesMap = useLiveQuery(
    async (): Promise<Map<string, Device>> => {
      const list = await db.devices.toArray();
      return new Map(list.map((d) => [d.id, d]));
    },
    [existingInterPlantConns.length],
    new Map<string, Device>()
  );

  const existingVendors = useLiveQuery(
    () => deviceRepository.listDistinctVendors(),
    [],
    []
  );

  if (!open) return null;

  const defaultDeviceIpColor = (() => {
    if (editingDeviceIps.length === 0) return '#10b981';
    const rules = settings?.subnetColorRules ?? [];
    const netMap = new Map(installationNetworks.map((n) => [n.id, n]));
    const prioritized = sortByCorporateTechnicalIpv4Priority(
      editingDeviceIps,
      (ip) => ip.address
    );
    const best = prioritized[0];
    const assocNet = best.networkId ? netMap.get(best.networkId) : undefined;
    return assocNet
      ? resolveNetworkColor(assocNet.cidr, rules, assocNet.colorOverride)
      : resolveNetworkColor(best.address, rules);
  })();

  const vendorOptions = Array.from(
    new Set([...SUGGESTED_VENDORS, ...existingVendors])
  ).sort((a, b) => a.localeCompare(b, 'es'));

  const firewallCandidates = installationDevices.filter(
    (d) =>
      d.id !== editingDevice?.id &&
      (d.role === 'firewall' || d.role === 'router')
  );

  const computedLocalPortName = buildCanonicalPortName(
    localPortType,
    localPortNumber
  );
  const computedRemotePortName = buildCanonicalPortName(
    remotePortType,
    remotePortNumber
  );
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
    localPortNumber.trim().length > 0 &&
    (existingDeviceInterfaces.some(
      (i) =>
        normalizeForSearch(i.name) ===
        normalizeForSearch(computedLocalPortName)
    ) ||
      cableDrafts.some(
        (c) =>
          normalizeForSearch(c.localPortName) ===
          normalizeForSearch(computedLocalPortName)
      ));

  const missingRemoteDeviceWarning =
    cleanRemoteQuery.length > 0 && !matchedRemoteDevice;

  const handleAddCableDraft = () => {
    if (!localPortNumber.trim()) {
      setError('Indica el número o nombre de tu boca local.');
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
        localPortType,
        localPortNumber,
        localPortName: computedLocalPortName,
        localIpOrVlanToken: cableIpOrVlanToken,
        localIpOrVlanLabel: (() => {
          if (!cableIpOrVlanToken) return undefined;
          if (cableIpOrVlanToken.startsWith('ip:')) {
            const ipObj = editingDeviceIps.find(
              (x) => x.id === cableIpOrVlanToken.slice(3)
            );
            return ipObj ? `${ipObj.address}/${ipObj.prefixLength}` : undefined;
          }
          if (cableIpOrVlanToken.startsWith('vlan:')) {
            const vNum = Number(cableIpOrVlanToken.slice(5));
            const netObj = installationNetworks.find((n) => n.vlanId === vNum);
            return netObj
              ? `VLAN ${vNum} (${netObj.cidr})`
              : `VLAN ${vNum}`;
          }
          return undefined;
        })(),
        remoteDeviceQuery: cleanRemoteQuery,
        remotePortType,
        remotePortNumber,
        remotePortName: computedRemotePortName,
        validationState: cableStateInput,
      },
    ]);
    // Incrementar automáticamente el número de puerto sugerido para agilizar altas consecutivas
    const nextNum = Number(localPortNumber);
    if (Number.isInteger(nextNum) && nextNum >= 1) {
      setLocalPortNumber(String(nextNum + 1));
    }
    setRemoteDevInput('');
  };



  const handleAddInterPlantDraft = () => {
    if (!interTargetInstId) {
      setError('Selecciona la instalación vecina con la que deseas interconectar.');
      return;
    }
    const targetInstObj = installations.find((i) => i.id === interTargetInstId);
    const targetDevObj = peerInstallationDevices.find(
      (d) => d.id === interTargetDevId
    );
    if (!targetInstObj || !targetDevObj) {
      setError('Selecciona el dispositivo destino en la instalación vecina.');
      return;
    }
    setError(null);
    const locName = buildCanonicalPortName(
      interLocalPortType,
      interLocalPortNumber
    );
    const remName = buildCanonicalPortName(
      interRemotePortType,
      interRemotePortNumber
    );
    setInterPlantDrafts((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        targetInstallationId: targetInstObj.id,
        targetInstallationName: targetInstObj.name,
        targetDeviceId: targetDevObj.id,
        targetDeviceName: targetDevObj.name,
        localPortType: interLocalPortType,
        localPortNumber: interLocalPortNumber,
        localPortName: locName,
        remotePortType: interRemotePortType,
        remotePortNumber: interRemotePortNumber,
        remotePortName: remName,
        label:
          sanitizeText(interLinkLabel) ||
          (settings?.interPlantLinkDefaultLabel ?? 'enlace'),
      },
    ]);
    setInterTargetDevId('');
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
    if (!role || !String(role).trim()) {
      setError('Debes elegir un Tipo / Rol técnico antes de crear el dispositivo.');
      return;
    }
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
          realisticIconOverride: realisticIconOverride || undefined,
          textColorOverride: textColorOverride || undefined,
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
          realisticIconOverride: realisticIconOverride || undefined,
          textColorOverride: textColorOverride || undefined,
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
        const localKind = mapPortTypeToInterfaceKind(draft.localPortType);
        const existingIfs = await interfaceRepository.listByDevice(
          savedDevice.id
        );
        let localIface = existingIfs.find(
          (i) =>
            normalizeForSearch(i.name) ===
            normalizeForSearch(draft.localPortName)
        );
        if (localIface) {
          warnings.push(
            `Aviso: la boca «${draft.localPortName}» ya existía en «${savedDevice.name}».`
          );
        } else {
          localIface = await interfaceRepository.create({
            deviceId: savedDevice.id,
            name: draft.localPortName,
            portLabel: draft.localPortName,
            kind: localKind,
            protocolLabel:
              draft.localPortType === 'com_485'
                ? 'RS-485'
                : draft.localPortType === 'com_232'
                  ? 'RS-232'
                  : undefined,
            validationState: draft.validationState,
          });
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
          await interfaceRepository.update(localIface.id, {
            validationState: 'pending_validation',
            notes: `Pendiente de conectar con «${draft.remoteDeviceQuery}» [${draft.remotePortName}] (aún no creado).`,
          });
          warnings.push(
            `Aviso: «${draft.remoteDeviceQuery}» no existe aún; «${draft.localPortName}» quedó en Pendiente de validar.`
          );
        } else {
          const remoteKind = mapPortTypeToInterfaceKind(draft.remotePortType);
          const peerIfs = await interfaceRepository.listByDevice(peer.id);
          let remoteIface = peerIfs.find(
            (i) =>
              normalizeForSearch(i.name) ===
              normalizeForSearch(draft.remotePortName)
          );
          if (remoteIface) {
            warnings.push(
              `Aviso: la boca «${draft.remotePortName}» ya estaba en «${peer.name}».`
            );
          } else {
            remoteIface = await interfaceRepository.create({
              deviceId: peer.id,
              name: draft.remotePortName,
              portLabel: draft.remotePortName,
              kind: remoteKind,
              validationState: draft.validationState,
            });
          }

          // Resolver medio del cable: si alguno de los extremos es COM/Serie -> serial (gris); si alguno es Fibra -> fiber (rosa); si no -> ethernet (verde)
          const localMed = mapPortTypeToMedium(draft.localPortType);
          const remoteMed = mapPortTypeToMedium(draft.remotePortType);
          const resolvedMedium =
            localMed === 'serial' || remoteMed === 'serial'
              ? 'serial'
              : localMed === 'fiber' || remoteMed === 'fiber'
                ? 'fiber'
                : localMed;

          const conversionProto =
            draft.localPortType === 'com_485' ||
            draft.remotePortType === 'com_485'
              ? 'RS-485'
              : draft.localPortType === 'com_232' ||
                  draft.remotePortType === 'com_232'
                ? 'RS-232'
                : undefined;

          const chosenSrcIpId = draft.localIpOrVlanToken?.startsWith('ip:')
            ? draft.localIpOrVlanToken.slice(3)
            : undefined;
          const chosenVlanId = draft.localIpOrVlanToken?.startsWith('vlan:')
            ? Number(draft.localIpOrVlanToken.slice(5)) || undefined
            : chosenSrcIpId
              ? editingDeviceIps.find((x) => x.id === chosenSrcIpId)?.vlanId
              : undefined;

          if (chosenVlanId !== undefined && localIface.nativeVlanId !== chosenVlanId) {
            await interfaceRepository.update(localIface.id, {
              nativeVlanId: chosenVlanId,
            });
          }

          await connectionRepository.create({
            installationId: savedDevice.installationId,
            sourceDeviceId: savedDevice.id,
            sourceInterfaceId: localIface.id,
            sourcePortLabel: localIface.name,
            sourceIpId: chosenSrcIpId,
            targetDeviceId: peer.id,
            targetInterfaceId: remoteIface.id,
            targetPortLabel: remoteIface.name,
            associatedVlanId: chosenVlanId,
            mediumType: resolvedMedium,
            protocolLabel: conversionProto,
            validationState: draft.validationState,
          });
        }
      }

      for (const ipDraft of interPlantDrafts) {
        const localKind = mapPortTypeToInterfaceKind(ipDraft.localPortType);
        const curIfs = await interfaceRepository.listByDevice(savedDevice.id);
        let locIf = curIfs.find(
          (i) =>
            normalizeForSearch(i.name) ===
            normalizeForSearch(ipDraft.localPortName)
        );
        if (!locIf) {
          locIf = await interfaceRepository.create({
            deviceId: savedDevice.id,
            name: ipDraft.localPortName,
            portLabel: ipDraft.localPortName,
            kind: localKind,
            validationState: 'confirmed',
          });
        }

        const remoteKind = mapPortTypeToInterfaceKind(ipDraft.remotePortType);
        const peerIfs = await interfaceRepository.listByDevice(
          ipDraft.targetDeviceId
        );
        let remIf = peerIfs.find(
          (i) =>
            normalizeForSearch(i.name) ===
            normalizeForSearch(ipDraft.remotePortName)
        );
        if (!remIf) {
          remIf = await interfaceRepository.create({
            deviceId: ipDraft.targetDeviceId,
            name: ipDraft.remotePortName,
            portLabel: ipDraft.remotePortName,
            kind: remoteKind,
            validationState: 'confirmed',
          });
        }

        const lMed = mapPortTypeToMedium(ipDraft.localPortType);
        const rMed = mapPortTypeToMedium(ipDraft.remotePortType);
        const med =
          lMed === 'fiber' || rMed === 'fiber'
            ? 'fiber'
            : lMed === 'serial' || rMed === 'serial'
              ? 'serial'
              : 'ethernet';

        await connectionRepository.create({
          installationId: savedDevice.installationId,
          targetInstallationId: ipDraft.targetInstallationId,
          sourceDeviceId: savedDevice.id,
          sourceInterfaceId: locIf.id,
          sourcePortLabel: locIf.name,
          targetDeviceId: ipDraft.targetDeviceId,
          targetInterfaceId: remIf.id,
          targetPortLabel: remIf.name,
          mediumType: med,
          validationState: 'confirmed',
          isInterPlantLink: true,
          label: ipDraft.label || 'enlace',
        });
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
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div className="flex items-center gap-3">
            <DeviceIconBadge
              role={role || 'other'}
              iconOverride={iconOverride}
              roleDefaultIcons={settings?.roleDefaultIcons}
              customDeviceTypes={settings?.customDeviceTypes}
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
                  : 'Soporta equipos de red, conversores NPort (ETH ↔ COM/Fibra), tarjetas iRMC con cable propio y módulos VM.'}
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                {[...installations]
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
                placeholder="Ej. Switch, Nport, Contador…"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label
                  htmlFor="dev-role"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Tipo / Rol técnico *
                </label>

                <label
                  title="Marcado: usa el icono realista predeterminado de Administración en Esquemas Simples. Desmárcalo para elegir un icono 3D exclusivo para este dispositivo."
                  className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300"
                >
                  <input
                    type="checkbox"
                    disabled={readOnly || submitting}
                    checked={!realisticIconOverride}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setRealisticIconOverride('');
                      } else {
                        setRealisticPickerOpen(true);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded text-sky-600"
                  />
                  <span>Icono 3D por defecto</span>
                </label>
              </div>

              <select
                id="dev-role"
                required
                disabled={readOnly || submitting}
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="" disabled>
                  — Seleccionar tipo / rol técnico —
                </option>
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

              {realisticIconOverride && (
                <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <RealisticDeviceIllustration
                      spec={resolveRealisticIconSpec(
                        role,
                        settings?.realisticRoleIcons,
                        settings?.realisticCatalogCustomImages,
                        settings?.customRealisticIcons,
                        realisticIconOverride
                      )}
                      className="h-6 w-8 shrink-0"
                    />
                    <span className="truncate font-semibold text-sky-900 dark:text-sky-200">
                      Icono 3D propio (Esquema Simple)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRealisticPickerOpen(true)}
                    className="shrink-0 font-bold text-sky-700 underline dark:text-sky-300"
                  >
                    Cambiar
                  </button>
                </div>
              )}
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
                placeholder="Ej. Cisco, Moxa, Ingeteam"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                placeholder="Ej. NPort 5150 / Catalyst"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="">Equipo independiente</option>
                {installationDevices
                  .filter((d) => d.id !== editingDevice?.id && !d.parentDeviceId)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({getRoleDisplayLabel(d.role, settings?.roleCustomLabels)})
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
                <span>NAT (enlace externo)</span>
              </label>
              <select
                id="dev-nat-fw"
                disabled={readOnly || submitting}
                value={natFirewallDeviceId}
                onChange={(e) => setNatFirewallDeviceId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-sky-500/40 bg-sky-500/5 px-3 py-2 text-xs text-slate-900 dark:bg-[#182230] dark:text-white"
              >
                <option value="">Sin enlace NAT directo a Firewall</option>
                {firewallCandidates.map((fw) => (
                  <option key={fw.id} value={fw.id}>
                    {fw.name} ({getRoleDisplayLabel(fw.role, settings?.roleCustomLabels)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Selector visual de icono y color de texto (con galería completa y colores en uso) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={readOnly || submitting}
                onClick={() => setIconPickerOpen(true)}
                className="flex items-center gap-3 text-left"
              >
                <span className="rounded-xl ring-1 ring-slate-300 transition hover:scale-105 hover:ring-emerald-500 dark:ring-slate-700">
                  <DeviceIconBadge
                    role={role}
                    iconOverride={iconOverride}
                    roleDefaultIcons={settings?.roleDefaultIcons}
              customDeviceTypes={settings?.customDeviceTypes}
                    accentColor={textColorOverride || settings?.roleTextColors?.[role] || defaultDeviceIpColor}
                  />
                </span>
                <div>
                  <span
                    style={textColorOverride ? { color: textColorOverride } : undefined}
                    className="block text-xs font-bold text-slate-900 dark:text-white"
                  >
                    Icono y color de texto del dispositivo
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    Haz clic en el icono para elegir entre los 59 símbolos renovables/redes, subir tu foto o usar colores de la app.
                  </span>
                </div>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={readOnly || submitting}
                  onClick={() => setIconPickerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span>Cambiar icono / color</span>
                </button>
                {(iconOverride || textColorOverride) && (
                  <button
                    type="button"
                    onClick={() => {
                      setIconOverride('');
      setRealisticIconOverride('');
                      setTextColorOverride('');
                    }}
                    title="Restaurar icono y color por defecto del rol"
                    className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-200 dark:border-[#2a3a4e] dark:text-slate-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* CONSTRUCTOR MEJORADO DE CONEXIONES POR BOCA (ETH 1..48, Fibra rosa, COM RS-485/232 1..10 gris + conversores NPort) */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] dark:bg-[#182230] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cable className="h-4 w-4 text-emerald-500" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Conectar bocas directamente (ETH 1–48, Fibra rosa, COM 1–10 gris; o escribe ej. 64)
                </span>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Conversores NPort: puedes añadir un cable por ETH al Switch y otro por COM al Contador
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 items-end gap-2.5 lg:grid-cols-12">
              <div className="lg:col-span-4">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Mi boca local (Tipo + Nº desplegable o manual)
                </span>
                <PortSelectorControl
                  portType={localPortType}
                  portNumberText={localPortNumber}
                  onChangePortType={setLocalPortType}
                  onChangePortNumberText={setLocalPortNumber}
                  disabled={readOnly || submitting}
                  labelPrefix="Boca local"
                />
              </div>

              <div className="lg:col-span-3">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Equipo destino
                </span>
                <input
                  type="text"
                  list="inline-remote-devices-list"
                  disabled={readOnly || submitting}
                  value={remoteDevInput}
                  onChange={(e) => setRemoteDevInput(e.target.value)}
                  placeholder="Ej. Switch o Contador"
                  aria-label="Equipo destino del cable"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
                <datalist id="inline-remote-devices-list">
                  {installationDevices
                    .filter((d) => d.id !== editingDevice?.id)
                    .map((d) => (
                      <option key={d.id} value={d.name} />
                    ))}
                </datalist>
              </div>

              <div className="lg:col-span-4">
                <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Boca destino (Tipo + Nº)
                </span>
                <PortSelectorControl
                  portType={remotePortType}
                  portNumberText={remotePortNumber}
                  onChangePortType={setRemotePortType}
                  onChangePortNumberText={setRemotePortNumber}
                  disabled={readOnly || submitting}
                  labelPrefix="Boca destino"
                />
              </div>

              <div className="flex items-center gap-1.5 lg:col-span-1">
                <button
                  type="button"
                  disabled={readOnly || submitting}
                  onClick={handleAddCableDraft}
                  title="Añadir cable a la lista"
                  className="inline-flex h-[34px] w-full items-center justify-center rounded-lg bg-emerald-500 px-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  IP / Red / VLAN de esta boca:
                </span>
                <select
                  aria-label="IP o VLAN asociada a esta boca"
                  disabled={readOnly || submitting}
                  value={cableIpOrVlanToken}
                  onChange={(e) => setCableIpOrVlanToken(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">Automática según subred</option>
                  {editingDeviceIps.map((ip) => (
                    <option key={ip.id} value={`ip:${ip.id}`}>
                      IP {ip.address}/{ip.prefixLength}
                      {ip.vlanId !== undefined ? ` (VLAN ${ip.vlanId})` : ''}
                    </option>
                  ))}
                  {installationNetworks
                    .filter((n) => n.vlanId !== undefined)
                    .map((n) => (
                      <option key={n.id} value={`vlan:${n.vlanId}`}>
                        VLAN {n.vlanId} · {n.name} ({n.cidr})
                      </option>
                    ))}
                </select>

                <span className="ml-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Estado:
                </span>
                <select
                  aria-label="Estado de validación del cable y puerto"
                  disabled={readOnly || submitting}
                  value={cableStateInput}
                  onChange={(e) =>
                    setCableStateInput(e.target.value as ConnectionValidationState)
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  {CONNECTION_STATES.map((st) => (
                    <option key={st} value={st}>
                      {CONNECTION_STATE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                Vista previa etiquetas: <strong>{computedLocalPortName}</strong> ↔{' '}
                <strong>{computedRemotePortName}</strong>
              </span>
            </div>

            {duplicateLocalPortWarning && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Aviso de duplicidad: la boca «{computedLocalPortName}» ya figura en este dispositivo.
                </span>
              </p>
            )}

            {missingRemoteDeviceWarning && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Aviso: el dispositivo «{cleanRemoteQuery}» no existe aún. Si lo añades, tu boca quedará como «Pendiente de validar».
                </span>
              </p>
            )}

            {cableDrafts.length > 0 && (
              <div className="mt-2.5 space-y-1.5">
                {cableDrafts.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-[#223042] dark:bg-[#182230]"
                  >
                    <span className="font-mono">
                      <strong>{c.localPortName}</strong>
                      {c.localIpOrVlanLabel ? ` (${c.localIpOrVlanLabel})` : ''} ↔{' '}
                      {c.remoteDeviceQuery} [
                      <strong>{c.remotePortName}</strong>] ·{' '}
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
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

          {/* INTERCONEXIÓN CON OTRA INSTALACIÓN (RED COMPARTIDA ENTRE PLANTAS) */}
          {installations.filter((i) => i.id !== installationId).length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-sky-500" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Interconexión con otra instalación (infraestructura / VLAN compartida)
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Une este equipo con un Switch/Router de otra planta para habilitar el esquema conjunto
                </span>
              </div>

              {/* Fila 1: Selección holgada de Instalación vecina y Dispositivo en esa planta */}
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Instalación vecina
                  </span>
                  <select
                    disabled={readOnly || submitting}
                    value={interTargetInstId}
                    onChange={(e) => {
                      setInterTargetInstId(e.target.value);
                      setInterTargetDevId('');
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                  >
                    <option value="">— Elegir planta —</option>
                    {installations
                      .filter((i) => i.id !== installationId)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Dispositivo en esa planta
                  </span>
                  <select
                    disabled={readOnly || submitting || !interTargetInstId}
                    value={interTargetDevId}
                    onChange={(e) => setInterTargetDevId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 disabled:opacity-50 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                  >
                    <option value="">— Elegir equipo —</option>
                    {peerInstallationDevices
                      .filter((d) => !d.isHidden && d.role !== 'device_cluster')
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({getRoleDisplayLabel(d.role, settings?.roleCustomLabels)})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Fila 2: Mi boca + Boca destino + Etiqueta + Botón Añadir sin solapamientos */}
              <div className="mt-2.5 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-12">
                <div className="lg:col-span-4">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Mi boca
                  </span>
                  <PortSelectorControl
                    portType={interLocalPortType}
                    portNumberText={interLocalPortNumber}
                    onChangePortType={setInterLocalPortType}
                    onChangePortNumberText={setInterLocalPortNumber}
                    disabled={readOnly || submitting}
                    labelPrefix="Mi boca interconexión"
                  />
                </div>

                <div className="lg:col-span-4">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Boca destino
                  </span>
                  <PortSelectorControl
                    portType={interRemotePortType}
                    portNumberText={interRemotePortNumber}
                    onChangePortType={setInterRemotePortType}
                    onChangePortNumberText={setInterRemotePortNumber}
                    disabled={readOnly || submitting}
                    labelPrefix="Boca remota interconexión"
                  />
                </div>

                <div className="lg:col-span-3">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Etiqueta de línea
                  </span>
                  <input
                    type="text"
                    disabled={readOnly || submitting}
                    value={interLinkLabel}
                    onChange={(e) => setInterLinkLabel(e.target.value)}
                    placeholder="enlace"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                  />
                </div>

                <div className="lg:col-span-1">
                  <button
                    type="button"
                    disabled={readOnly || submitting}
                    onClick={handleAddInterPlantDraft}
                    title="Añadir interconexión entre plantas"
                    className="inline-flex h-[34px] w-full items-center justify-center rounded-lg bg-emerald-500 px-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {(existingInterPlantConns.length > 0 ||
                interPlantDrafts.length > 0) && (
                <div className="mt-3 space-y-1.5">
                  {existingInterPlantConns.map((ec) => {
                    const isSrc = ec.sourceDeviceId === editingDevice?.id;
                    const peerDevId = isSrc
                      ? ec.targetDeviceId
                      : ec.sourceDeviceId;
                    const peerDev = allGlobalDevicesMap.get(peerDevId);
                    const peerInstId = isSrc
                      ? ec.targetInstallationId
                      : ec.installationId;
                    const peerInst = installations.find(
                      (i) => i.id === peerInstId
                    );
                    const myPort = isSrc
                      ? ec.sourcePortLabel
                      : ec.targetPortLabel;
                    const theirPort = isSrc
                      ? ec.targetPortLabel
                      : ec.sourcePortLabel;
                    return (
                      <div
                        key={ec.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#121a24]"
                      >
                        <span className="font-mono text-slate-700 dark:text-slate-200">
                          <strong className="text-sky-700 dark:text-sky-300">
                            [{ec.label || 'enlace'}]
                          </strong>{' '}
                          {myPort || '—'} ↔{' '}
                          <strong>{peerInst?.name ?? 'Otra planta'}</strong> ·{' '}
                          {peerDev?.name ?? 'Equipo'} [{theirPort || '—'}]
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              void connectionRepository.delete(ec.id)
                            }
                            className="inline-flex items-center gap-1 text-red-500 hover:underline"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Eliminar</span>
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {interPlantDrafts.map((ipd) => (
                    <div
                      key={ipd.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs"
                    >
                      <span className="font-mono text-slate-800 dark:text-slate-100">
                        <strong className="text-emerald-700 dark:text-emerald-300">
                          [Nuevo · {ipd.label}]
                        </strong>{' '}
                        {ipd.localPortName} ↔{' '}
                        <strong>{ipd.targetInstallationName}</strong> ·{' '}
                        {ipd.targetDeviceName} [{ipd.remotePortName}]
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setInterPlantDrafts((prev) =>
                            prev.filter((x) => x.id !== ipd.id)
                          )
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
          )}

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2 dark:border-[#223042] dark:bg-[#182230]">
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
              placeholder="Notas operativas, función en planta o conversión de medio…"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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

          <div className="flex justify-end gap-3 border-t border-slate-200 pt-4 dark:border-[#223042]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={readOnly || submitting || !role}
              title={!role ? 'Selecciona un Tipo / Rol técnico para continuar' : undefined}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {editingDevice ? 'Guardar cambios' : 'Crear dispositivo'}
            </button>
          </div>
        </form>

      {realisticPickerOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[86vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Elegir Icono Realista 3D para este dispositivo
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Esta elección sólo afecta a este dispositivo en el modo «Esquema Simple». El resto de equipos conservan el icono predeterminado de Administración.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRealisticPickerOpen(false)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {buildSortedRealisticCatalogEntries(
                settings?.realisticCatalogCustomLabels,
                settings?.realisticCatalogCustomImages,
                settings?.customRealisticIcons,
                settings?.removedDefaultRealisticIconKeys
              ).map((item) => {
                const isSelected = realisticIconOverride === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setRealisticIconOverride(item.key);
                      setRealisticPickerOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center text-[11px] transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-500/15 ring-2 ring-sky-500/30'
                        : 'border-slate-200 hover:border-sky-400 dark:border-[#223042]'
                    }`}
                  >
                    <RealisticDeviceIllustration
                      spec={item.previewSpec}
                      className="h-10 w-14"
                    />
                    <span className="line-clamp-2 font-semibold text-slate-800 dark:text-slate-200">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 font-bold text-white hover:bg-sky-500">
                <Plus className="h-3.5 w-3.5" />
                <span>Subir imagen 3D propia para este equipo…</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const dataUrl = await readAndResizeIconImageFile(
                        file,
                        160
                      );
                      setRealisticIconOverride(dataUrl);
                      setRealisticPickerOpen(false);
                    } finally {
                      e.target.value = '';
                    }
                  }}
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRealisticIconOverride('');
                    setRealisticPickerOpen(false);
                  }}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Usar icono por defecto
                </button>
                <button
                  type="button"
                  onClick={() => setRealisticPickerOpen(false)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

        <RoleIconPickerModal
          open={iconPickerOpen}
          role={role}
          currentIconSpec={resolveEffectiveDeviceIconSpec(
            role,
            iconOverride,
            settings?.roleDefaultIcons
          )}
          currentLabel={name || getRoleDisplayLabel(role, settings?.roleCustomLabels)}
          currentTextColor={textColorOverride}
          readOnly={readOnly || submitting}
          allowEditRoleName={false}
          onSave={(res) => {
            setIconOverride(res.iconSpec);
            setTextColorOverride(res.textColor ?? '');
          }}
          onClose={() => setIconPickerOpen(false)}
        />
      </div>
    </div>
  );
};
