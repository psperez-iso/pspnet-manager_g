import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Cable,
  Check,
  CheckCircle2,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderTree,
  GitFork,
  Layers,
  Link2,
  ListChecks,
  Network,
  Plus,
  RefreshCw,
  Server,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  computeNetworkFromIpAndPrefix,
  isValidIpv4,
  parsePrefixOrMask,
} from '../../domain/ipv4/ipv4Engine';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEFAULT_CHIROPTERA_TECHNOLOGISTS,
  DEVICE_ROLE_LABELS,
  GROUP_TYPE_LABELS,
  GROUP_TYPES,
  INSTALLATION_TYPE_LABELS,
  IP_CATEGORIES,
  IP_CATEGORY_LABELS,
  SELECTABLE_DEVICE_ROLES,
  VALIDATION_STATUS_LABELS,
  VALIDATION_STATUSES,
  WIND_TECHNOLOGISTS,
  type DeviceRole,
  type GroupType,
  type IpCategory,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';
import { InstallationTypeBadge, renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import { SpainLocationAutocomplete } from '../../components/ui/SpainLocationAutocomplete';
import { TurbineChecklistPickerModal } from '../installations/TurbineChecklistPickerModal';
import { generateId } from '../../utils/id';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';
import type { InstallationTemplateKind } from './smartTemplatesService';
import {
  buildInstallationAcronym,
  inspectExternalDocumentStructure,
  normalizeCanonicalInstallationName,
  parseExternalDocumentToDraft,
  splitDraftDeviceIpsIndividually,
  transferDraftDeviceIpsToAnotherDevice,
  type ExternalConversionDraft,
  type ExternalDocumentInspection,
  type ExternalDraftDeviceEntry,
  type ExternalDraftIpEntry,
} from './externalDiagramParser';
import {
  CREATE_NEW_INSTALLATION_TARGET,
  downloadFilledInstallationTemplateFromDraft,
  downloadFilledNetworkTemplateFromDraft,
  downloadFilledTurbinesTemplateFromDraft,
  importDraftDirectlyToInstallation,
} from './smartTemplateConverterService';
import { runLocalCanvasOcrOnImageFile } from './localDiagramImageOcr';
import { loadLocalDiagramLearningMemory } from './localDiagramLearningService';

interface ExternalDiagramConverterPanelProps {
  installations: Installation[];
  readOnly: boolean;
  onFeedback: (msg: string) => void;
  onError: (err: string) => void;
}

type ReviewModalTab = 'devices' | 'cabinets' | 'networks' | 'links';

const ETH_PORT_OPTIONS: string[] = [
  '',
  ...Array.from({ length: 48 }, (_, i) => `ETH ${i + 1}`),
  'FO 1',
  'FO 2',
  'COM 1',
  'COM 2',
];

const TURBINE_COUNT_OPTIONS = Array.from({ length: 120 }, (_, i) => i + 1);

function prefixToDottedMask(prefixLength: number): string {
  return computeNetworkFromIpAndPrefix(0, prefixLength).subnetMask;
}

export const ExternalDiagramConverterPanel: React.FC<
  ExternalDiagramConverterPanelProps
> = ({ installations, readOnly, onFeedback, onError }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [busy, setBusy] = useState(false);
  const [loadedFile, setLoadedFile] = useState<{
    name: string;
    bytes: Uint8Array;
    rawFile: File;
  } | null>(null);

  const [inspection, setInspection] =
    useState<ExternalDocumentInspection | null>(null);
  const [selectedSectionIds, setSelectedSectionIds] = useState<Set<string>>(
    new Set()
  );
  const [reviewAllSections, setReviewAllSections] = useState<boolean>(false);

  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>('');
  const [ocrAssistedText, setOcrAssistedText] = useState<string>('');

  const [draft, setDraft] = useState<ExternalConversionDraft | null>(null);
  const [reviewModalOpen, setReviewModalOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<ReviewModalTab>('devices');

  // Estado de validación obligatoria antes de permitir «Crear instalación y cargar»
  const [newInstallationValidated, setNewInstallationValidated] =
    useState<boolean>(false);
  const [validationBannerMsg, setValidationBannerMsg] = useState<string | null>(
    null
  );

  // Control de conflictos de misma IP en 2 dispositivos con nombres distintos (ej. tabla embebida vs nodo en .vsd)
  const [approvedDuplicateIps, setApprovedDuplicateIps] = useState<Set<string>>(
    new Set()
  );

  const [customTechInput, setCustomTechInput] = useState<string>('');
  const [faunaPickerMode, setFaunaPickerMode] = useState<
    'avifauna_auto' | 'avifauna_manual' | 'chiroptera' | null
  >(null);

  const [directTargetInstallationId, setDirectTargetInstallationId] =
    useState<string>(CREATE_NEW_INSTALLATION_TARGET);
  const [includeLinksOnDirectImport, setIncludeLinksOnDirectImport] =
    useState<boolean>(true);
  const [transferTargetByDevId, setTransferTargetByDevId] = useState<
    Record<string, string>
  >({});

  const learningStats = useMemo(
    () => loadLocalDiagramLearningMemory(),
    [draft, reviewModalOpen]
  );

  const sortedRoleOptions = useMemo(
    () =>
      [...SELECTABLE_DEVICE_ROLES].sort((a, b) =>
        DEVICE_ROLE_LABELS[a].localeCompare(DEVICE_ROLE_LABELS[b], 'es', {
          sensitivity: 'base',
        })
      ),
    []
  );

  const sortedWindTechnologists = useMemo(() => {
    const extras = (draft?.selectedTechnologists ?? []).filter(
      (t) => !WIND_TECHNOLOGISTS.includes(t as never)
    );
    return Array.from(new Set([...WIND_TECHNOLOGISTS, ...extras])).sort(
      (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
  }, [draft?.selectedTechnologists]);

  const sortedAvifaunaTechs = useMemo(
    () =>
      [...DEFAULT_AVIFAUNA_TECHNOLOGISTS].sort((a, b) =>
        a.localeCompare(b, 'es', { sensitivity: 'base' })
      ),
    []
  );

  const sortedChiropteraTechs = useMemo(
    () =>
      [...DEFAULT_CHIROPTERA_TECHNOLOGISTS].sort((a, b) =>
        a.localeCompare(b, 'es', { sensitivity: 'base' })
      ),
    []
  );

  const substationInstallations = useMemo(
    () =>
      installations
        .filter((i) => i.type === 'substation')
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })),
    [installations]
  );

  const markDraftDirty = (nextDraft: ExternalConversionDraft) => {
    setDraft(nextDraft);
    setNewInstallationValidated(false);
    setValidationBannerMsg(null);
  };

  const handleCancelAndResetExternal = () => {
    setReviewModalOpen(false);
    setLoadedFile(null);
    setInspection(null);
    setDraft(null);
    setSelectedSectionIds(new Set());
    setReviewAllSections(false);
    setImagePreviewUrl('');
    setOcrAssistedText('');
    setNewInstallationValidated(false);
    setValidationBannerMsg(null);
    setApprovedDuplicateIps(new Set());
    setTransferTargetByDevId({});
  };

  const handleSelectExternalFile = async (file: File) => {
    setBusy(true);
    try {
      const ab = await file.arrayBuffer();
      const bytes = new Uint8Array(ab);
      const info = await inspectExternalDocumentStructure(file.name, bytes);

      setLoadedFile({ name: file.name, bytes, rawFile: file });
      setInspection(info);

      const defaultIds = new Set(
        info.sections.filter((s) => s.selectedByDefault).map((s) => s.id)
      );
      setSelectedSectionIds(defaultIds);
      setReviewAllSections(defaultIds.size === info.sections.length);

      let ocrText = '';
      if (info.format === 'image') {
        const ocrRes = await runLocalCanvasOcrOnImageFile(file);
        setImagePreviewUrl(ocrRes.previewDataUrl);
        ocrText = ocrRes.recognizedText;
        setOcrAssistedText(ocrText);
      } else {
        setImagePreviewUrl('');
        setOcrAssistedText('');
      }

      if (info.sections.length <= 1) {
        await executeDraftAnalysis({
          fileName: file.name,
          bytes,
          sectionIds: Array.from(defaultIds),
          ocrText,
        });
      }
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'No se pudo inspeccionar el archivo seleccionado.'
      );
    } finally {
      setBusy(false);
    }
  };

  const executeDraftAnalysis = async (params: {
    fileName: string;
    bytes: Uint8Array;
    sectionIds: string[];
    ocrText?: string;
  }) => {
    setBusy(true);
    try {
      const builtDraft = await parseExternalDocumentToDraft({
        fileName: params.fileName,
        bytes: params.bytes,
        selectedSectionIds: params.sectionIds,
        ocrSupplementalText: params.ocrText,
      });

      // El tecnólogo eólico empieza vacío por defecto hasta que el usuario elija en la botonera A-Z (salvo que quiera pulsar uno)
      builtDraft.selectedTechnologists = [];
      builtDraft.detectedTechnologist = undefined;
      builtDraft.installationStatus = 'in_preparation';
      builtDraft.avifaunaEnabled = false;
      builtDraft.avifaunaScope = 'specific';
      builtDraft.chiropteraEnabled = false;
      builtDraft.chiropteraScope = 'all';

      setDraft(builtDraft);
      setNewInstallationValidated(false);
      setValidationBannerMsg(null);
      setApprovedDuplicateIps(new Set());
      setTransferTargetByDevId({});
      setActiveTab('devices');
      setDirectTargetInstallationId(CREATE_NEW_INSTALLATION_TARGET);
      setReviewModalOpen(true);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Error al analizar el esquema o documento externo.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSectionId = (secId: string) => {
    setSelectedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(secId)) next.delete(secId);
      else next.add(secId);
      if (inspection) {
        setReviewAllSections(next.size === inspection.sections.length);
      }
      return next;
    });
  };

  const handleToggleAllSections = (checked: boolean) => {
    if (!inspection) return;
    setReviewAllSections(checked);
    if (checked) {
      setSelectedSectionIds(new Set(inspection.sections.map((s) => s.id)));
    } else {
      const firstOnly = inspection.sections[0]
        ? [inspection.sections[0].id]
        : [];
      setSelectedSectionIds(new Set(firstOnly));
    }
  };

  const updateInstallationKindAndPrefix = (
    nextKind: InstallationTemplateKind
  ) => {
    if (!draft) return;
    const renamed = draft.installationName.trim()
      ? normalizeCanonicalInstallationName(draft.installationName, nextKind)
      : '';
    markDraftDirty({
      ...draft,
      installationKind: nextKind,
      installationName: renamed,
      installationCode: renamed
        ? buildInstallationAcronym(renamed)
        : draft.installationCode,
    });
  };

  const handleNormalizeNameOnBlur = () => {
    if (!draft || !draft.installationName.trim()) return;
    const canonical = normalizeCanonicalInstallationName(
      draft.installationName,
      draft.installationKind
    );
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            installationName: canonical,
            installationCode:
              prev.installationCode.trim() ||
              buildInstallationAcronym(canonical),
          }
        : prev
    );
  };

  const handleToggleWindTechnologist = (tech: string) => {
    if (!draft) return;
    const current = draft.selectedTechnologists ?? [];
    const exists = current.includes(tech);
    const nextList = exists
      ? current.filter((x) => x !== tech)
      : [...current, tech];
    markDraftDirty({
      ...draft,
      selectedTechnologists: nextList,
      detectedTechnologist: nextList[0] || undefined,
    });
  };

  const handleAddCustomTechnologist = () => {
    const clean = sanitizeText(customTechInput);
    if (!clean || !draft) return;
    const current = draft.selectedTechnologists ?? [];
    const nextList = current.includes(clean) ? current : [...current, clean];
    setCustomTechInput('');
    markDraftDirty({
      ...draft,
      selectedTechnologists: nextList,
      detectedTechnologist: nextList[0] || undefined,
    });
  };

  const updateDeviceField = (
    devId: string,
    updater: (d: ExternalDraftDeviceEntry) => ExternalDraftDeviceEntry
  ) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            devices: prev.devices.map((d) => (d.id === devId ? updater(d) : d)),
          }
        : prev
    );
    setNewInstallationValidated(false);
  };

  const handleAddManualDevice = () => {
    if (!draft) return;
    const newDev: ExternalDraftDeviceEntry = {
      id: generateId(),
      selected: true,
      name: `Equipo ${draft.devices.length + 1}`,
      role: 'switch',
      vendor: '',
      model: '',
      serialNumber: '',
      cabinetName: draft.cabinets[0]?.name ?? '',
      ips: [
        {
          id: generateId(),
          address: '',
          prefixLength: 24,
          maskDisplay: '255.255.255.0',
          category: 'local',
        },
      ],
      notes: '',
      sourceSection: 'Manual',
      canSplitIndividually: false,
    };
    markDraftDirty({
      ...draft,
      devices: [newDev, ...draft.devices],
    });
  };

  const handleAddIpToDevice = (devId: string) => {
    updateDeviceField(devId, (d) => {
      const nextIps: ExternalDraftIpEntry[] = [
        ...d.ips,
        {
          id: generateId(),
          address: '',
          prefixLength: 24,
          maskDisplay: '255.255.255.0',
          category: d.ips.some((i) => i.category === 'local')
            ? 'nat_corporate'
            : 'local',
        },
      ];
      return {
        ...d,
        ips: nextIps,
        canSplitIndividually: nextIps.length > 1,
      };
    });
  };

  const handleUpdateDeviceIp = (
    devId: string,
    ipId: string,
    patch: Partial<ExternalDraftIpEntry>
  ) => {
    updateDeviceField(devId, (d) => ({
      ...d,
      ips: d.ips.map((ip) => {
        if (ip.id !== ipId) return ip;
        const merged = { ...ip, ...patch };
        if (patch.maskDisplay !== undefined) {
          const p = parsePrefixOrMask(patch.maskDisplay);
          if (p !== null) {
            merged.prefixLength = p;
          }
        }
        return merged;
      }),
    }));
  };

  const handleRemoveDeviceIp = (devId: string, ipId: string) => {
    updateDeviceField(devId, (d) => {
      const nextIps = d.ips.filter((i) => i.id !== ipId);
      return {
        ...d,
        ips: nextIps,
        canSplitIndividually: nextIps.length > 1,
      };
    });
  };

  const handleSplitSingleDevice = (devId: string) => {
    if (!draft) return;
    markDraftDirty(splitDraftDeviceIpsIndividually(draft, devId));
  };

  const handleTransferIpsToTarget = (sourceDevId: string) => {
    if (!draft) return;
    const targetId = transferTargetByDevId[sourceDevId];
    if (!targetId) return;
    markDraftDirty(
      transferDraftDeviceIpsToAnotherDevice(draft, sourceDevId, targetId)
    );
    setTransferTargetByDevId((prev) => {
      const copy = { ...prev };
      delete copy[sourceDevId];
      return copy;
    });
  };

  const handleAddNetworkVlan = () => {
    if (!draft) return;
    markDraftDirty({
      ...draft,
      networks: [
        ...draft.networks,
        {
          id: generateId(),
          selected: true,
          name: `VLAN_${draft.networks.length + 1}`,
          cidr: '192.168.1.0/24',
          prefixLength: 24,
          vlanId: 10 + draft.networks.length,
          sourceSection: 'Manual',
        },
      ],
    });
  };

  const handleAddEthLink = () => {
    if (!draft) return;
    const activeDevs = draft.devices.filter((d) => d.selected);
    const srcName = activeDevs[0]?.name ?? '';
    const dstName = activeDevs[1]?.name ?? activeDevs[0]?.name ?? '';
    markDraftDirty({
      ...draft,
      links: [
        ...draft.links,
        {
          id: generateId(),
          selected: true,
          sourceDeviceName: srcName,
          sourcePortLabel: 'ETH 1',
          targetDeviceName: dstName,
          targetPortLabel: 'ETH 1',
          mediumType: 'ethernet',
          sourceSection: 'Manual',
        },
      ],
    });
  };

  const isExistingTargetSelected =
    Boolean(directTargetInstallationId) &&
    directTargetInstallationId !== CREATE_NEW_INSTALLATION_TARGET;

  const selectedExistingInstallation = useMemo(
    () =>
      isExistingTargetSelected
        ? installations.find((i) => i.id === directTargetInstallationId)
        : undefined,
    [directTargetInstallationId, installations, isExistingTargetSelected]
  );

  // DETECCIÓN EN TIEMPO REAL DE NOMBRE DE INSTALACIÓN Y SIGLAS YA EN USO EN LA BASE DE DATOS
  const duplicateNameInstallation = useMemo(() => {
    if (!draft || isExistingTargetSelected) return undefined;
    const raw = draft.installationName.trim();
    if (!raw) return undefined;
    const canonical = normalizeCanonicalInstallationName(
      raw,
      draft.installationKind
    );
    const normRaw = normalizeForSearch(raw);
    const normCan = normalizeForSearch(canonical);
    return installations.find((inst) => {
      const n = normalizeForSearch(inst.name);
      return n === normRaw || n === normCan;
    });
  }, [draft, installations, isExistingTargetSelected]);

  const duplicateCodeInstallation = useMemo(() => {
    if (!draft || isExistingTargetSelected) return undefined;
    const code = draft.installationCode.trim();
    if (!code) return undefined;
    const normCode = normalizeForSearch(code);
    return installations.find(
      (inst) => inst.code && normalizeForSearch(inst.code) === normCode
    );
  }, [draft, installations, isExistingTargetSelected]);

  // DETECCIÓN DE DISPOSITIVOS DUPLICADOS CON LA MISMA IP Y NOMBRES DIFERENTES (EJ. TABLA VS DIBUJO EN ARCHIVOS .VSD)
  const duplicateIpConflictGroups = useMemo(() => {
    if (!draft) return [];
    const byIp = new Map<string, ExternalDraftDeviceEntry[]>();
    for (const dev of draft.devices) {
      if (!dev.selected) continue;
      for (const ip of dev.ips) {
        const addr = ip.address.trim();
        if (!addr) continue;
        const arr = byIp.get(addr) ?? [];
        if (!arr.some((x) => x.id === dev.id)) {
          arr.push(dev);
          byIp.set(addr, arr);
        }
      }
    }
    return Array.from(byIp.entries())
      .filter(([, devs]) => devs.length >= 2)
      .map(([ipAddress, devs]) => ({
        ipAddress,
        devices: devs,
        resolvedAsKeepBoth: approvedDuplicateIps.has(ipAddress),
      }));
  }, [approvedDuplicateIps, draft]);

  const unresolvedDuplicateIpConflicts = duplicateIpConflictGroups.filter(
    (g) => !g.resolvedAsKeepBoth
  );

  const handleKeepOnlyOneDeviceInIpConflict = (
    ipAddress: string,
    keepDevId: string
  ) => {
    if (!draft) return;
    const group = duplicateIpConflictGroups.find(
      (g) => g.ipAddress === ipAddress
    );
    if (!group) return;
    const otherIds = new Set(
      group.devices.filter((d) => d.id !== keepDevId).map((d) => d.id)
    );
    markDraftDirty({
      ...draft,
      devices: draft.devices.map((d) => {
        if (!otherIds.has(d.id)) return d;
        const remainingIps = d.ips.filter((i) => i.address.trim() !== ipAddress);
        if (remainingIps.length === 0) {
          return { ...d, selected: false };
        }
        return {
          ...d,
          ips: remainingIps,
          canSplitIndividually: remainingIps.length > 1,
        };
      }),
    });
  };

  const handleMergeConflictDevicesIntoOne = (
    keepDevId: string,
    absorbDevId: string
  ) => {
    if (!draft) return;
    markDraftDirty(
      transferDraftDeviceIpsToAnotherDevice(draft, absorbDevId, keepDevId)
    );
  };

  const handleKeepBothForDuplicateIp = (ipAddress: string) => {
    setApprovedDuplicateIps((prev) => {
      const next = new Set(prev);
      next.add(ipAddress);
      return next;
    });
  };

  const invalidIpWarningsCount =
    draft?.devices
      .filter((d) => d.selected)
      .reduce(
        (acc, d) =>
          acc +
          d.ips.filter(
            (i) => i.address.trim() !== '' && !isValidIpv4(i.address.trim())
          ).length,
        0
      ) ?? 0;

  // BOTÓN DE VALIDACIÓN DE DATOS DE NUEVA INSTALACIÓN Y ANÁLISIS (OBLIGATORIO ANTES DE CREAR INSTALACIÓN Y CARGAR)
  const handleValidateNewInstallationAndDraft = () => {
    if (!draft) return;

    const cleanName = draft.installationName.trim();
    if (!cleanName) {
      onError('El «Nombre de la instalación / parque *» es obligatorio.');
      setNewInstallationValidated(false);
      return;
    }

    const canonical = normalizeCanonicalInstallationName(
      cleanName,
      draft.installationKind
    );
    const code =
      draft.installationCode.trim() || buildInstallationAcronym(canonical);

    const dupByName = installations.find(
      (i) => normalizeForSearch(i.name) === normalizeForSearch(canonical)
    );
    if (dupByName) {
      onError(
        `El nombre «${canonical}» ya está en uso en la instalación existente «${dupByName.name}». Cámbialo o elige «Cargar en instalación existente» abajo.`
      );
      setNewInstallationValidated(false);
      return;
    }

    const dupByCode = code
      ? installations.find(
          (i) => i.code && normalizeForSearch(i.code) === normalizeForSearch(code)
        )
      : undefined;
    if (dupByCode) {
      onError(
        `Las siglas / código «${code}» ya están en uso por «${dupByCode.name}». Indica unas siglas diferentes.`
      );
      setNewInstallationValidated(false);
      return;
    }

    if (
      draft.installationKind === 'wind' &&
      (draft.detectedTurbineCount ?? 0) > 0 &&
      (draft.selectedTechnologists?.length ?? 0) === 0 &&
      !draft.detectedTechnologist?.trim()
    ) {
      onError(
        'Has indicado aerogeneradores en la planta eólica: selecciona al menos un Tecnólogo de máquinas antes de validar.'
      );
      setNewInstallationValidated(false);
      return;
    }

    if (unresolvedDuplicateIpConflicts.length > 0) {
      onError(
        `Resuelve primero los ${unresolvedDuplicateIpConflicts.length} conflicto(s) de IP repetida en distintos dispositivos (elige cuál conservar, unir o conservar ambos).`
      );
      setNewInstallationValidated(false);
      return;
    }

    if (invalidIpWarningsCount > 0) {
      onError(
        `Corrige o elimina primero las ${invalidIpWarningsCount} dirección(es) IPv4 con formato inválido en la tabla de dispositivos.`
      );
      setNewInstallationValidated(false);
      return;
    }

    const aviAutoStr =
      draft.avifaunaEnabled
        ? draft.avifaunaScope === 'all_auto'
          ? 'ALL'
          : draft.avifaunaScope === 'specific'
            ? draft.avifaunaAutoList || ''
            : ''
        : '';
    const aviManStr =
      draft.avifaunaEnabled
        ? draft.avifaunaScope === 'all_manual'
          ? 'ALL'
          : draft.avifaunaScope === 'specific'
            ? draft.avifaunaManualList || ''
            : ''
        : '';
    const chiroStr =
      draft.chiropteraEnabled
        ? draft.chiropteraScope === 'all'
          ? 'ALL'
          : draft.chiropteraList || ''
        : '';

    const chosenSub = draft.evacuationSubstationId
      ? substationInstallations.find((s) => s.id === draft.evacuationSubstationId)
      : undefined;

    const validatedDraft: ExternalConversionDraft = {
      ...draft,
      installationName: canonical,
      installationCode: code,
      evacuationSubstationName:
        chosenSub?.name ?? draft.evacuationSubstationName,
      avifaunaAutoList: aviAutoStr,
      avifaunaManualList: aviManStr,
      chiropteraList: chiroStr,
    };

    setDraft(validatedDraft);
    setNewInstallationValidated(true);
    setValidationBannerMsg(
      `Datos validados correctamente para «${canonical}» (${code}): nombre y siglas libres, 0 conflictos pendientes. Ya puedes pulsar «Crear instalación y cargar».`
    );
  };

  const prepareDraftForExportOrExistingImport = (): ExternalConversionDraft | null => {
    if (!draft) return null;
    if (unresolvedDuplicateIpConflicts.length > 0) {
      onError(
        `Resuelve primero el conflicto de IP duplicada (${unresolvedDuplicateIpConflicts[0].ipAddress}) eligiendo qué dispositivo conservar o marcando «Conservar ambos».`
      );
      return null;
    }
    if (invalidIpWarningsCount > 0) {
      onError(
        `Corrige primero las ${invalidIpWarningsCount} IP(s) con formato inválido.`
      );
      return null;
    }
    if (isExistingTargetSelected && selectedExistingInstallation) {
      return {
        ...draft,
        installationName:
          draft.installationName.trim() || selectedExistingInstallation.name,
      };
    }
    const cleanName = draft.installationName.trim();
    if (!cleanName) {
      onError('Indica el nombre de la instalación en el bloque superior.');
      return null;
    }
    const canonical = normalizeCanonicalInstallationName(
      cleanName,
      draft.installationKind
    );
    return {
      ...draft,
      installationName: canonical,
      installationCode:
        draft.installationCode.trim() || buildInstallationAcronym(canonical),
    };
  };

  const handleDownloadNetworkTemplate = async () => {
    const ready = prepareDraftForExportOrExistingImport();
    if (!ready) return;
    try {
      const fn = await downloadFilledNetworkTemplateFromDraft(ready);
      onFeedback(
        `Plantilla Oficial de Red generada y descargada: «${fn}» (incluye bocas ETH, NAT, unificación y aprendizaje local guardado).`
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar la Plantilla de Red.'
      );
    }
  };

  const handleDownloadInstallationTemplate = async () => {
    const ready = prepareDraftForExportOrExistingImport();
    if (!ready) return;
    if (
      ready.installationKind === 'wind' &&
      (ready.selectedTechnologists?.length ?? 0) === 0 &&
      !ready.detectedTechnologist?.trim()
    ) {
      onError(
        'Selecciona primero al menos un Tecnólogo Eólico para generar la Plantilla de Instalación Eólica.'
      );
      return;
    }
    try {
      const fn = await downloadFilledInstallationTemplateFromDraft(ready);
      onFeedback(
        `Plantilla Oficial de Instalación descargada: «${fn}» (${ready.installationName}).`
      );
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar la Plantilla de Instalación.'
      );
    }
  };

  const handleDownloadTurbinesTemplate = async () => {
    const ready = prepareDraftForExportOrExistingImport();
    if (!ready) return;
    try {
      const fn = await downloadFilledTurbinesTemplateFromDraft(ready);
      onFeedback(`Plantilla Oficial de Aerogeneradores descargada: «${fn}».`);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar la Plantilla de Aerogeneradores.'
      );
    }
  };

  const handleDirectImportToInstallation = async () => {
    if (readOnly || !draft) return;
    const creatingNew = !isExistingTargetSelected;

    if (creatingNew && !newInstallationValidated) {
      onError(
        'Pulsa primero el botón «Validar datos de instalación y análisis» antes de crear la instalación y cargar.'
      );
      return;
    }

    const ready = creatingNew ? draft : prepareDraftForExportOrExistingImport();
    if (!ready) return;

    setBusy(true);
    try {
      const res = await importDraftDirectlyToInstallation({
        draft: ready,
        installationId:
          directTargetInstallationId || CREATE_NEW_INSTALLATION_TARGET,
        createDetectedLinks: includeLinksOnDirectImport,
      });
      onFeedback(
        `${res.installationCreated ? `Instalación creada «${res.installationName}» y datos cargados` : `Datos cargados en «${res.installationName}»`}: ${res.devicesCreated} equipos, ${res.ipsCreated} IPs, ${res.cabinetsCreated} armarios, ${res.networksCreated} subredes${res.linksCreated > 0 ? ` y ${res.linksCreated} enlaces` : ''}.`
      );
      setReviewModalOpen(false);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Error al cargar los equipos e IPs en la aplicación.'
      );
    } finally {
      setBusy(false);
    }
  };

  const selectedDevicesCount =
    draft?.devices.filter((d) => d.selected).length ?? 0;
  const totalSelectedIpsCount =
    draft?.devices
      .filter((d) => d.selected)
      .reduce((acc, d) => acc + d.ips.filter((i) => i.address.trim()).length, 0) ??
    0;

  const expectedPrefixBadge =
    draft?.installationKind === 'pv'
      ? 'PFV Nombre_Parque'
      : draft?.installationKind === 'substation'
        ? 'SET Nombre_Subestación'
        : 'PE Nombre_Parque';

  const learnedRulesTotal = Object.keys(learningStats.deviceRules).length;

  const canClickCreateAndLoad = isExistingTargetSelected
    ? !busy &&
      unresolvedDuplicateIpConflicts.length === 0 &&
      invalidIpWarningsCount === 0 &&
      (selectedDevicesCount > 0 ||
        (draft?.cabinets.filter((c) => c.selected).length ?? 0) > 0 ||
        (draft?.networks.filter((n) => n.selected).length ?? 0) > 0)
    : !busy &&
      newInstallationValidated &&
      !duplicateNameInstallation &&
      !duplicateCodeInstallation &&
      unresolvedDuplicateIpConflicts.length === 0 &&
      invalidIpWarningsCount === 0;

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-500/35 bg-white p-6 shadow-sm dark:border-emerald-500/30 dark:bg-[#121a24]">
      {/* CABECERA CORREGIDA: ICONO ALINEADO ARRIBA CON EL TÍTULO (`items-start`) SIN DESCUADRE */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Importar desde Esquema o Documento Externo (Visio, PDF, Excel libre o Imagen)
              </h2>
              {learnedRulesTotal > 0 && (
                <span
                  title={`La memoria local de aprendizaje acumula ${learnedRulesTotal} patrón(es) aprendidos de ${learningStats.totalDocumentsLearned} documento(s) previos.`}
                  className="inline-flex items-center gap-1 rounded-lg border border-purple-500/35 bg-purple-500/10 px-2 py-0.5 text-[10.5px] font-bold text-purple-800 dark:text-purple-300"
                >
                  <BrainCircuit className="h-3 w-3" />
                  <span>Aprendizaje activo ({learnedRulesTotal} patrones)</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Analiza planos o tablas en <strong>Visio (.vsdx / .vsd)</strong>,{' '}
              <strong>Excel de otra estructura (.xlsx / .xls / .csv)</strong>,{' '}
              <strong>PDF</strong> o <strong>Imagen (.jpg / .png)</strong> para revisar y corregir
              sus datos y <strong>cargarlos directamente en la app</strong> (creando la instalación o en una existente),
              o bien <strong>descargar sus Plantillas Inteligentes Oficiales rellenas (.xlsx)</strong>.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.xlsm,.csv,.vsdx,.vsd,.pdf,.png,.jpg,.jpeg,.webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleSelectExternalFile(f);
              e.target.value = '';
            }}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>Analizar Esquema o Documento Externo…</span>
          </button>

          {draft && (
            <button
              type="button"
              onClick={() => setReviewModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Reabrir revisión («{draft.sourceFileName}»)</span>
            </button>
          )}

          {(loadedFile || draft || inspection) && (
            <button
              type="button"
              onClick={handleCancelAndResetExternal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-red-400 hover:text-red-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300 dark:hover:text-red-400"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancelar</span>
            </button>
          )}
        </div>
      </div>

      {/* Selector previo de Pestañas o Páginas */}
      {inspection && loadedFile && inspection.sections.length > 1 && (
        <div className="space-y-3 rounded-xl border border-sky-500/35 bg-sky-500/5 p-4 text-xs dark:border-sky-500/30 dark:bg-[#182230]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
              <FileSpreadsheet className="h-4 w-4 text-sky-500" />
              <span>
                Archivo cargado: «{loadedFile.name}» ({inspection.sections.length}{' '}
                {inspection.format === 'excel' ? 'pestañas' : 'páginas'} detectadas)
              </span>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-sky-500/40 bg-white px-3 py-1 font-bold text-sky-800 dark:bg-[#121a24] dark:text-sky-300">
              <input
                type="checkbox"
                checked={reviewAllSections}
                onChange={(e) => handleToggleAllSections(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-emerald-500"
              />
              <span>
                Revisar todas las{' '}
                {inspection.format === 'excel' ? 'pestañas' : 'páginas'}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {inspection.sections.map((sec) => {
              const checked = selectedSectionIds.has(sec.id);
              return (
                <label
                  key={sec.id}
                  title={sec.hint}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 font-semibold transition ${
                    checked
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                      : 'border-slate-300 bg-white text-slate-600 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleToggleSectionId(sec.id)}
                    className="h-3.5 w-3.5 rounded text-emerald-500"
                  />
                  <span>{sec.title}</span>
                </label>
              );
            })}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleCancelAndResetExternal}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || selectedSectionIds.size === 0}
              onClick={() =>
                void executeDraftAnalysis({
                  fileName: loadedFile.name,
                  bytes: loadedFile.bytes,
                  sectionIds: Array.from(selectedSectionIds),
                  ocrText: ocrAssistedText,
                })
              }
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-sky-500 disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                Analizar {selectedSectionIds.size}{' '}
                {inspection.format === 'excel' ? 'pestaña(s)' : 'página(s)'} y abrir ventana de revisión
              </span>
            </button>
          </div>
        </div>
      )}

      {/* VENTANA EMERGENTE AMPLIA (`max-w-[95vw] xl:max-w-[1680px]`) DE REVISIÓN, VALIDACIÓN Y CARGA */}
      {reviewModalOpen && draft && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/80 p-2 backdrop-blur-sm md:p-4"
        >
          <div className="flex max-h-[95vh] w-full max-w-[96vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl xl:max-w-[1680px] dark:border-[#223042] dark:bg-[#121a24]">
            {/* Cabecera del Modal */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-[#223042]">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-500">
                  {draft.sourceFormat === 'image' ? (
                    <FileImage className="h-5 w-5" />
                  ) : draft.sourceFormat === 'pdf' ? (
                    <FileText className="h-5 w-5" />
                  ) : (
                    <FileSpreadsheet className="h-5 w-5" />
                  )}
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 md:text-base dark:text-white">
                      Revisión Inteligente de Esquema / Documento — «{draft.sourceFileName}»
                    </h3>
                    {(draft.learnedRulesAppliedCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-800 dark:text-purple-200">
                        <BrainCircuit className="h-3 w-3" />
                        <span>
                          {draft.learnedRulesAppliedCount} ajuste(s) aplicados por aprendizaje previo
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Secciones analizadas: <strong>{draft.analyzedSections.join(', ')}</strong> ·{' '}
                    Revisa, valida los datos de la instalación y unifica o edita dispositivos antes de cargar.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                title="Cerrar ventana"
                className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#182230]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Cuerpo scrollable del Modal */}
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {/* 2. AVISOS OCR / FORMATO */}
              {(draft.requiresOcrWarning ||
                draft.warnings.length > 0 ||
                invalidIpWarningsCount > 0) && (
                <div className="space-y-2 rounded-xl border border-amber-500/45 bg-amber-500/10 p-3.5 text-amber-950 dark:text-amber-200">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <div className="space-y-1">
                      <span className="block font-extrabold">
                        Avisos del analizador sobre este documento
                      </span>
                      <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
                        {draft.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                        {invalidIpWarningsCount > 0 && (
                          <li className="font-bold text-red-600 dark:text-red-400">
                            Hay {invalidIpWarningsCount} dirección(es) IPv4 con formato incompleto o inválido; revísalas en la tabla inferior.
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>

                  {draft.requiresOcrWarning && (
                    <div className="mt-2 grid grid-cols-1 gap-3 border-t border-amber-500/30 pt-2.5 lg:grid-cols-2">
                      {imagePreviewUrl && (
                        <div className="overflow-hidden rounded-lg border border-slate-300 bg-white p-1.5 dark:border-[#2a3a4e] dark:bg-[#0b1118]">
                          <img
                            src={imagePreviewUrl}
                            alt="Vista previa del plano cargado"
                            className="max-h-44 w-full object-contain"
                          />
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold">
                          Texto óptico reconocido / líneas adicionales:
                        </label>
                        <textarea
                          rows={3}
                          value={ocrAssistedText}
                          onChange={(e) => setOcrAssistedText(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-[11px] text-slate-900 dark:border-[#2a3a4e] dark:bg-[#0b1118] dark:text-white"
                        />
                        {loadedFile && (
                          <button
                            type="button"
                            onClick={() =>
                              void executeDraftAnalysis({
                                fileName: loadedFile.name,
                                bytes: loadedFile.bytes,
                                sectionIds: Array.from(selectedSectionIds),
                                ocrText: ocrAssistedText,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Re-analizar texto óptico</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. FORMULARIO COMPLETO DE «NUEVA INSTALACIÓN» INTEGRADO (IDÉNTICO A IMAGEN 1) CON VALIDACIÓN DE NOMBRE Y SIGLAS + BOTÓN OBLIGATORIO DE VALIDAR DATOS */}
              {isExistingTargetSelected && selectedExistingInstallation ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/5 px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    <span>
                      Destino seleccionado:{' '}
                      <strong className="font-extrabold text-slate-900 dark:text-white">
                        {selectedExistingInstallation.name}
                      </strong>{' '}
                      (el formulario de Nueva instalación se oculta porque vas a cargar sobre esta planta existente).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDirectTargetInstallationId(
                        CREATE_NEW_INSTALLATION_TARGET
                      );
                      setNewInstallationValidated(false);
                    }}
                    className="font-bold text-emerald-700 underline hover:text-emerald-600 dark:text-emerald-300"
                  >
                    Cambiar a «+ Crear nueva instalación»
                  </button>
                </div>
              ) : (
                <div
                  className={`space-y-4 rounded-2xl border p-5 ${
                    duplicateNameInstallation || duplicateCodeInstallation
                      ? 'border-red-500/60 bg-red-500/[0.04]'
                      : newInstallationValidated
                        ? 'border-emerald-500/55 bg-emerald-500/[0.04]'
                        : 'border-slate-200 bg-slate-50/50 dark:border-[#223042] dark:bg-[#151f2c]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-[#223042]">
                    <div className="flex items-center gap-2.5">
                      <InstallationTypeBadge type={draft.installationKind} />
                      <div>
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          Nueva instalación — Configuración y Validación previa obligatoria
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Completa los datos de la instalación y pulsa «Validar datos» a la derecha para habilitar el botón de creación y carga.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleValidateNewInstallationAndDraft}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold shadow-sm transition ${
                        newInstallationValidated
                          ? 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                          : 'bg-sky-600 text-white hover:bg-sky-500'
                      }`}
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>
                        {newInstallationValidated
                          ? 'Datos validados ✓'
                          : 'Validar datos de instalación y análisis'}
                      </span>
                    </button>
                  </div>

                  {/* Avisos en rojo si el Nombre o las Iniciales/Siglas ya están en uso en la base de datos */}
                  {(duplicateNameInstallation || duplicateCodeInstallation) && (
                    <div className="space-y-1 rounded-xl border border-red-500/55 bg-red-500/15 px-3.5 py-2.5 text-xs font-bold text-red-800 dark:text-red-200">
                      {duplicateNameInstallation && (
                        <div>
                          ⛔ El nombre «{draft.installationName}» ya está en uso por la instalación «{duplicateNameInstallation.name}». Modifícalo o selecciona cargar en esa instalación existente abajo.
                        </div>
                      )}
                      {duplicateCodeInstallation && (
                        <div>
                          ⛔ El Código / Siglas «{draft.installationCode}» ya está en uso por «{duplicateCodeInstallation.name}». Indica unas iniciales diferentes.
                        </div>
                      )}
                    </div>
                  )}

                  {newInstallationValidated && validationBannerMsg && (
                    <div className="rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      ✓ {validationBannerMsg}
                    </div>
                  )}

                  {/* Fila principal idéntica a Nueva instalación (imagen 1) */}
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="sm:col-span-2 lg:col-span-2">
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Nombre de la instalación / parque *
                      </label>
                      <input
                        type="text"
                        value={draft.installationName}
                        onChange={(e) =>
                          markDraftDirty({
                            ...draft,
                            installationName: e.target.value,
                          })
                        }
                        onBlur={handleNormalizeNameOnBlur}
                        placeholder="Ej. PE Saso Plano / PFV Aljarafe / SET Promotores"
                        className={`mt-1 w-full rounded-xl border px-3 py-2 text-xs font-bold ${
                          duplicateNameInstallation
                            ? 'border-red-500 bg-red-500/10 text-red-800 dark:text-red-200'
                            : 'border-slate-300 bg-white text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Código / Siglas
                      </label>
                      <input
                        type="text"
                        value={draft.installationCode}
                        onChange={(e) =>
                          markDraftDirty({
                            ...draft,
                            installationCode: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="Ej. ESP / ALJ"
                        className={`mt-1 w-full rounded-xl border px-3 py-2 font-mono text-xs font-bold ${
                          duplicateCodeInstallation
                            ? 'border-red-500 bg-red-500/10 text-red-800 dark:text-red-200'
                            : 'border-slate-300 bg-white text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Tipología *
                      </label>
                      <select
                        value={draft.installationKind}
                        onChange={(e) =>
                          updateInstallationKindAndPrefix(
                            e.target.value as InstallationTemplateKind
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        <option value="wind">{INSTALLATION_TYPE_LABELS.wind}</option>
                        <option value="pv">{INSTALLATION_TYPE_LABELS.pv}</option>
                        <option value="substation">
                          {INSTALLATION_TYPE_LABELS.substation}
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Potencia Nominal (MW)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={draft.nominalPowerMw ?? ''}
                        onChange={(e) =>
                          markDraftDirty({
                            ...draft,
                            nominalPowerMw: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          })
                        }
                        placeholder="Ej. 50"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>

                    {draft.installationKind !== 'substation' ? (
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300">
                          Potencia Liberada (MW)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={draft.releasedPowerMw ?? ''}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              releasedPowerMw: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                          placeholder="Ej. 48.5"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300">
                          ¿SET de Cabecera?
                        </label>
                        <select
                          value={
                            draft.isHeaderSubstation === false ? 'NO' : 'SI'
                          }
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              isHeaderSubstation: e.target.value === 'SI',
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        >
                          <option value="SI">SÍ (SET Cabecera)</option>
                          <option value="NO">NO (SET Planta)</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Segunda fila: Ubicación (autocompletado España) + Estado + SET asociada */}
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="lg:col-span-2">
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                        Ubicación / Provincia (autocompletado España)
                      </label>
                      <SpainLocationAutocomplete
                        value={draft.installationLocation}
                        onChange={(nextLoc) =>
                          markDraftDirty({
                            ...draft,
                            installationLocation: nextLoc,
                          })
                        }
                        placeholder="Escribe municipio o provincia (ej. Almudévar, Zaragoza, Cádiz…)"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        Estado
                      </label>
                      <select
                        value={
                          (draft.installationStatus as ValidationStatus) ||
                          'in_preparation'
                        }
                        onChange={(e) =>
                          markDraftDirty({
                            ...draft,
                            installationStatus: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        {VALIDATION_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {VALIDATION_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {draft.installationKind !== 'substation' && (
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300">
                          SET asociada donde evacúa
                        </label>
                        <div className="mt-1 flex gap-1.5">
                          <select
                            value={draft.evacuationSubstationId ?? ''}
                            onChange={(e) => {
                              const id = e.target.value;
                              const sub = substationInstallations.find(
                                (s) => s.id === id
                              );
                              markDraftDirty({
                                ...draft,
                                evacuationSubstationId: id || undefined,
                                evacuationSubstationName: sub
                                  ? sub.name
                                  : draft.evacuationSubstationName,
                              });
                            }}
                            className="w-1/2 rounded-xl border border-slate-300 bg-white px-2 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          >
                            <option value="">Manual / Ninguna</option>
                            {substationInstallations.map((sub) => (
                              <option key={sub.id} value={sub.id}>
                                {sub.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            disabled={Boolean(draft.evacuationSubstationId)}
                            value={draft.evacuationSubstationName ?? ''}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                evacuationSubstationName: e.target.value,
                              })
                            }
                            placeholder="O nombre SET…"
                            className="w-1/2 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:opacity-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* BLOQUE EÓLICO IDÉNTICO A «NUEVA INSTALACIÓN» (IMAGEN 1 & 144429.PNG): Nº AEROS + BOTONERA TECNÓLOGOS A-Z + AVIFAUNA + QUIRÓPTEROS */}
                  {draft.installationKind === 'wind' && (
                    <div className="space-y-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] p-4 dark:bg-[#182230]">
                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                        <div>
                          <label className="block font-bold text-slate-800 dark:text-slate-200">
                            Número de aerogeneradores
                          </label>
                          <select
                            value={
                              draft.detectedTurbineCount
                                ? String(draft.detectedTurbineCount)
                                : ''
                            }
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                detectedTurbineCount: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          >
                            <option value="">—</option>
                            {TURBINE_COUNT_OPTIONS.map((n) => (
                              <option key={n} value={String(n)}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="lg:col-span-2">
                          <label className="block font-bold text-slate-800 dark:text-slate-200">
                            Tecnólogos de máquinas del parque (ordenados A–Z, puedes elegir varios)
                          </label>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {sortedWindTechnologists.map((tech) => {
                              const active = (
                                draft.selectedTechnologists ?? []
                              ).includes(tech);
                              return (
                                <button
                                  key={tech}
                                  type="button"
                                  onClick={() =>
                                    handleToggleWindTechnologist(tech)
                                  }
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                    active
                                      ? 'border-emerald-500 bg-emerald-500 text-slate-950 shadow-sm'
                                      : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-500/60 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-300'
                                  }`}
                                >
                                  {tech}
                                </button>
                              );
                            })}
                          </div>
                          <div className="mt-2 flex gap-2">
                            <input
                              type="text"
                              value={customTechInput}
                              onChange={(e) =>
                                setCustomTechInput(e.target.value)
                              }
                              placeholder="Escribir otro tecnólogo manual…"
                              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={handleAddCustomTechnologist}
                              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
                            >
                              Añadir
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Sub-bloques de Avifauna y Quirópteros con selector interactivo de aeros */}
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-[#223042] dark:bg-[#121a24]">
                          <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                            <input
                              type="checkbox"
                              checked={Boolean(draft.avifaunaEnabled)}
                              onChange={(e) =>
                                markDraftDirty({
                                  ...draft,
                                  avifaunaEnabled: e.target.checked,
                                })
                              }
                              className="h-4 w-4 rounded text-sky-500"
                            />
                            <span className="text-sky-500">
                              {renderIconBySpec('bird', 'h-4 w-4')}
                            </span>
                            <span>Avifauna</span>
                          </label>

                          {draft.avifaunaEnabled && (
                            <div className="space-y-2.5 pt-1">
                              <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    checked={
                                      (draft.avifaunaScope ?? 'specific') ===
                                      'specific'
                                    }
                                    onChange={() =>
                                      markDraftDirty({
                                        ...draft,
                                        avifaunaScope: 'specific',
                                      })
                                    }
                                  />
                                  <span>
                                    Seleccionar aeros específicos (Auto / Manual)
                                  </span>
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    checked={draft.avifaunaScope === 'all_auto'}
                                    onChange={() =>
                                      markDraftDirty({
                                        ...draft,
                                        avifaunaScope: 'all_auto',
                                      })
                                    }
                                  />
                                  <span>Todos en Automático</span>
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    checked={
                                      draft.avifaunaScope === 'all_manual'
                                    }
                                    onChange={() =>
                                      markDraftDirty({
                                        ...draft,
                                        avifaunaScope: 'all_manual',
                                      })
                                    }
                                  />
                                  <span>Todos en Manual</span>
                                </label>
                              </div>

                              {(draft.avifaunaScope ?? 'specific') ===
                                'specific' && (
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-2.5">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                                        Avifauna AUTOMÁTICA
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setFaunaPickerMode('avifauna_auto')
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[10.5px] font-bold text-slate-950 hover:bg-emerald-400"
                                      >
                                        <ListChecks className="h-3 w-3" />
                                        <span>Elegir aeros…</span>
                                      </button>
                                    </div>
                                    <p className="mt-1 font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                                      {draft.avifaunaAutoList ||
                                        'Ningún aero seleccionado'}
                                    </p>
                                  </div>

                                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 p-2.5">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                                        Avifauna MANUAL
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setFaunaPickerMode('avifauna_manual')
                                        }
                                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[10.5px] font-bold text-slate-950 hover:bg-amber-400"
                                      >
                                        <ListChecks className="h-3 w-3" />
                                        <span>Elegir aeros…</span>
                                      </button>
                                    </div>
                                    <p className="mt-1 font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                                      {draft.avifaunaManualList ||
                                        'Ningún aero seleccionado'}
                                    </p>
                                  </div>
                                </div>
                              )}

                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                  Tecnólogo sistema Avifauna Automática
                                </label>
                                <select
                                  value={draft.avifaunaAutoTechnologist ?? ''}
                                  onChange={(e) =>
                                    markDraftDirty({
                                      ...draft,
                                      avifaunaAutoTechnologist:
                                        e.target.value || undefined,
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                >
                                  <option value="">
                                    — Seleccionar tecnólogo Avifauna —
                                  </option>
                                  {sortedAvifaunaTechs.map((t) => (
                                    <option key={t} value={t}>
                                      {t}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-[#223042] dark:bg-[#121a24]">
                          <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                            <input
                              type="checkbox"
                              checked={Boolean(draft.chiropteraEnabled)}
                              onChange={(e) =>
                                markDraftDirty({
                                  ...draft,
                                  chiropteraEnabled: e.target.checked,
                                })
                              }
                              className="h-4 w-4 rounded text-purple-500"
                            />
                            <span className="text-purple-400">
                              {renderIconBySpec('bat', 'h-4 w-4')}
                            </span>
                            <span>Quirópteros</span>
                          </label>

                          {draft.chiropteraEnabled && (
                            <div className="space-y-2.5 pt-1">
                              <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    checked={
                                      (draft.chiropteraScope ?? 'all') === 'all'
                                    }
                                    onChange={() =>
                                      markDraftDirty({
                                        ...draft,
                                        chiropteraScope: 'all',
                                      })
                                    }
                                  />
                                  <span>
                                    En todos los aerogeneradores del parque
                                  </span>
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-1.5">
                                  <input
                                    type="radio"
                                    checked={
                                      draft.chiropteraScope === 'specific'
                                    }
                                    onChange={() =>
                                      markDraftDirty({
                                        ...draft,
                                        chiropteraScope: 'specific',
                                      })
                                    }
                                  />
                                  <span>
                                    Seleccionar aerogeneradores específicos
                                  </span>
                                </label>
                              </div>

                              {draft.chiropteraScope === 'specific' && (
                                <div className="flex items-center justify-between gap-2 rounded-xl border border-purple-500/35 bg-purple-500/5 p-2.5">
                                  <span className="font-mono text-[10.5px] text-slate-700 dark:text-slate-300">
                                    {draft.chiropteraList ||
                                      'Ningún aero seleccionado'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFaunaPickerMode('chiroptera')
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-purple-500 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-purple-400"
                                  >
                                    <ListChecks className="h-3 w-3" />
                                    <span>Elegir aeros…</span>
                                  </button>
                                </div>
                              )}

                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                  Tecnólogo independiente de Quirópteros
                                </label>
                                <select
                                  value={draft.chiropteraTechnologist ?? ''}
                                  onChange={(e) =>
                                    markDraftDirty({
                                      ...draft,
                                      chiropteraTechnologist:
                                        e.target.value || undefined,
                                    })
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                >
                                  <option value="">
                                    — Seleccionar tecnólogo Quirópteros —
                                  </option>
                                  {sortedChiropteraTechs.map((t) => (
                                    <option key={t} value={t}>
                                      {t}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* BLOQUE SOLAR FV IDÉNTICO A «NUEVA INSTALACIÓN» (5 CAMPOS) */}
                  {draft.installationKind === 'pv' && (
                    <div className="space-y-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/[0.05] p-4 dark:bg-[#182230]">
                      <span className="block font-bold text-slate-900 dark:text-white">
                        Arquitectura de campo Fotovoltaica (CTs → Inversores → StringBox / Trackers → Paneles)
                      </span>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Nº de CTs
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.detectedCtCount ?? ''}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                detectedCtCount: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            placeholder="Ej. 8"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Nº Inversores
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.detectedInverterCount ?? ''}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                detectedInverterCount: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            placeholder="Ej. 16"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Nº StringBox
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.detectedStringBoxCount ?? ''}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                detectedStringBoxCount: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            placeholder="Ej. 64"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Nº Trackers
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.detectedTrackerCount ?? ''}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                detectedTrackerCount: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            placeholder="Ej. 420"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Paneles solares
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draft.detectedSolarPanelCount ?? ''}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                detectedSolarPanelCount: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            placeholder="Ej. 24000"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 4. PESTAÑAS INTERNAS DE EDICIÓN */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-[#223042]">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab('devices')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                      activeTab === 'devices'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#182230] dark:text-slate-300'
                    }`}
                  >
                    <Server className="h-3.5 w-3.5" />
                    <span>
                      Dispositivos e IPs ({selectedDevicesCount} equipos ·{' '}
                      {totalSelectedIpsCount} IPs)
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('cabinets')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                      activeTab === 'cabinets'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#182230] dark:text-slate-300'
                    }`}
                  >
                    <FolderTree className="h-3.5 w-3.5" />
                    <span>
                      Armarios / Ubicaciones (
                      {draft.cabinets.filter((c) => c.selected).length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('networks')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                      activeTab === 'networks'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#182230] dark:text-slate-300'
                    }`}
                  >
                    <Network className="h-3.5 w-3.5" />
                    <span>
                      Subredes / VLANs (
                      {draft.networks.filter((n) => n.selected).length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('links')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 font-bold transition ${
                      activeTab === 'links'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#182230] dark:text-slate-300'
                    }`}
                  >
                    <Cable className="h-3.5 w-3.5" />
                    <span>
                      Enlaces / Bocas ETH (
                      {draft.links.filter((l) => l.selected).length})
                    </span>
                  </button>
                </div>

                {activeTab === 'devices' && (
                  <button
                    type="button"
                    onClick={handleAddManualDevice}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Añadir equipo manual</span>
                  </button>
                )}

                {activeTab === 'networks' && (
                  <button
                    type="button"
                    onClick={handleAddNetworkVlan}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Añadir VLAN / Subred</span>
                  </button>
                )}

                {activeTab === 'links' && (
                  <button
                    type="button"
                    onClick={handleAddEthLink}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Añadir unión ETH entre equipos</span>
                  </button>
                )}
              </div>

              {/* TAB 1: DISPOSITIVOS CON CONTROL DE IPS DUPLICADAS (.VSD) + COLUMNA AMPLIA IPV4 + NAT */}
              {activeTab === 'devices' && (
                <div className="space-y-3">
                  {/* 1. CONTROL INTERACTIVO DE IPS DUPLICADAS CON NOMBRES DIFERENTES (EJ. ARCHIVOS .VSD) */}
              {duplicateIpConflictGroups.length > 0 && (
                <div className="space-y-2.5 rounded-2xl border border-amber-500/60 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100">
                  <div className="flex items-center gap-2 font-extrabold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                    <span>
                      Detectados dispositivos con la misma dirección IP y nombres distintos ({duplicateIpConflictGroups.length}) — Elige qué hacer en cada caso:
                    </span>
                  </div>

                  <div className="space-y-2">
                    {duplicateIpConflictGroups.map((grp) => (
                      <div
                        key={grp.ipAddress}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 ${
                          grp.resolvedAsKeepBoth
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : 'border-amber-500/45 bg-white/90 dark:bg-[#182230]'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-amber-500/25 px-2 py-0.5 font-mono text-[11px] font-extrabold">
                              IP {grp.ipAddress}
                            </span>
                            <span className="font-semibold">
                              Aparece en:{' '}
                              {grp.devices.map((d) => `«${d.name}»`).join(' y ')}
                            </span>
                            {grp.resolvedAsKeepBoth && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                Aprobado conservar ambos
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            En esquemas Visio (.vsd) suele aparecer el mismo equipo tanto en el dibujo como en la tabla resumen con nombres ligeramente distintos. Puedes quedarte con uno, fusionar sus IPs en uno solo, editar su nombre abajo o conservar ambos.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {grp.devices.map((devOpt) => (
                            <button
                              key={devOpt.id}
                              type="button"
                              onClick={() =>
                                handleKeepOnlyOneDeviceInIpConflict(
                                  grp.ipAddress,
                                  devOpt.id
                                )
                              }
                              className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                            >
                              Solo «{devOpt.name}»
                            </button>
                          ))}

                          {grp.devices.length === 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleMergeConflictDevicesIntoOne(
                                  grp.devices[0].id,
                                  grp.devices[1].id
                                )
                              }
                              className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-500"
                            >
                              Fusionar en «{grp.devices[0].name}»
                            </button>
                          )}

                          {!grp.resolvedAsKeepBoth && (
                            <button
                              type="button"
                              onClick={() =>
                                handleKeepBothForDuplicateIp(grp.ipAddress)
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
                            >
                              Conservar los dos
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#223042]">
                  <table className="w-full min-w-[1260px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-extrabold tracking-wider text-slate-500 uppercase dark:border-[#223042] dark:bg-[#182230] dark:text-slate-400">
                        <th className="w-10 px-2.5 py-2.5 text-center">Inc.</th>
                        <th className="w-48 px-2.5 py-2.5">
                          Dispositivo y Equipo Físico
                        </th>
                        <th className="w-48 px-2.5 py-2.5">
                          Tipo / Rol y NAT Externo
                        </th>
                        <th className="w-40 px-2.5 py-2.5">
                          Armario y Proveedor
                        </th>
                        <th className="min-w-[590px] px-3 py-2.5">
                          Direcciones IPv4 (Categoría · IP · Máscara · Gateway)
                        </th>
                        <th className="w-44 px-2.5 py-2.5 text-right">
                          Acciones
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80 dark:divide-[#223042]">
                      {draft.devices.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="p-6 text-center text-slate-500 dark:text-slate-400"
                          >
                            No hay equipos detectados todavía. Pulsa «Añadir equipo manual».
                          </td>
                        </tr>
                      ) : (
                        draft.devices.map((dev) => {
                          const candidateHosts = draft.devices.filter(
                            (other) =>
                              other.id !== dev.id &&
                              other.selected &&
                              other.unifyIntoDeviceId !== dev.id
                          );
                          const transferTarget =
                            transferTargetByDevId[dev.id] ?? '';

                          return (
                            <tr
                              key={dev.id}
                              className={`align-top transition ${
                                !dev.selected
                                  ? 'opacity-45'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-[#182230]/50'
                              }`}
                            >
                              <td className="px-2.5 py-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={dev.selected}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      selected: e.target.checked,
                                    }))
                                  }
                                  className="h-3.5 w-3.5 rounded text-emerald-500"
                                />
                              </td>

                              <td className="space-y-1.5 px-2.5 py-3">
                                <input
                                  type="text"
                                  value={dev.name}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      name: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                />

                                <select
                                  title="Unificar dentro de un Servidor o Equipo físico anfitrión"
                                  value={dev.unifyIntoDeviceId ?? ''}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      unifyIntoDeviceId:
                                        e.target.value || undefined,
                                    }))
                                  }
                                  className={`w-full rounded-lg border px-2 py-1 text-[10.5px] font-semibold ${
                                    dev.unifyIntoDeviceId
                                      ? 'border-sky-500/60 bg-sky-500/10 text-sky-900 dark:text-sky-200'
                                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-400'
                                  }`}
                                >
                                  <option value="">
                                    Equipo físico independiente
                                  </option>
                                  {candidateHosts
                                    .filter((h) => !h.unifyIntoDeviceId)
                                    .map((h) => (
                                      <option key={h.id} value={h.id}>
                                        ↳ Unificar dentro de: {h.name}
                                      </option>
                                    ))}
                                </select>
                              </td>

                              <td className="space-y-1.5 px-2.5 py-3">
                                <select
                                  value={dev.role}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      role: e.target.value as DeviceRole,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-800 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                                >
                                  {sortedRoleOptions.map((r) => (
                                    <option key={r} value={r}>
                                      {DEVICE_ROLE_LABELS[r]}
                                    </option>
                                  ))}
                                </select>

                                {/* OPCIÓN EXTRA DE NAT Y CONTRA QUÉ DISPOSITIVO */}
                                <div className="space-y-1 rounded-lg border border-sky-500/30 bg-sky-500/[0.05] p-1.5 dark:bg-[#182230]">
                                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10.5px] font-bold text-sky-800 dark:text-sky-300">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(dev.hasNat)}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        const defaultFw = candidateHosts.find(
                                          (c) =>
                                            c.role === 'firewall' ||
                                            c.role === 'router'
                                        );
                                        updateDeviceField(dev.id, (d) => ({
                                          ...d,
                                          hasNat: checked,
                                          natDeviceName: checked
                                            ? d.natDeviceName || defaultFw?.name
                                            : undefined,
                                        }));
                                      }}
                                      className="h-3.5 w-3.5 rounded text-sky-500"
                                    />
                                    <Shield className="h-3 w-3" />
                                    <span>Tiene NAT externo</span>
                                  </label>

                                  {dev.hasNat && (
                                    <select
                                      value={dev.natDeviceName ?? ''}
                                      onChange={(e) =>
                                        updateDeviceField(dev.id, (d) => ({
                                          ...d,
                                          natDeviceName:
                                            e.target.value || undefined,
                                        }))
                                      }
                                      className="w-full rounded border border-sky-500/45 bg-white px-1.5 py-1 text-[10.5px] font-semibold text-slate-900 dark:bg-[#121a24] dark:text-white"
                                    >
                                      <option value="">
                                        — Contra dispositivo NAT —
                                      </option>
                                      {candidateHosts.map((h) => (
                                        <option key={h.id} value={h.name}>
                                          NAT vía: {h.name}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>
                              </td>

                              <td className="space-y-1.5 px-2.5 py-3">
                                <input
                                  type="text"
                                  value={dev.cabinetName}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      cabinetName: e.target.value,
                                    }))
                                  }
                                  placeholder="Armario / Ubicación"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                />
                                <input
                                  type="text"
                                  value={dev.vendor}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      vendor: e.target.value,
                                    }))
                                  }
                                  placeholder="Proveedor / Marca"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                                />
                              </td>

                              {/* COLUMNA AMPLIA Y LIMPIA DE DIRECCIONES IPV4: CADA IP EN UNA SOLA FILA HORIZONTAL CÓMODA Y BIEN SEPARADA */}
                              <td className="space-y-2 px-3 py-3">
                                {dev.ips.map((ip, ipIdx) => {
                                  const invalid =
                                    ip.address.trim() !== '' &&
                                    !isValidIpv4(ip.address.trim());
                                  const isDupIp = duplicateIpConflictGroups.some(
                                    (g) =>
                                      !g.resolvedAsKeepBoth &&
                                      g.ipAddress === ip.address.trim()
                                  );

                                  return (
                                    <div
                                      key={ip.id}
                                      className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${
                                        invalid
                                          ? 'border-red-500/60 bg-red-500/10'
                                          : isDupIp
                                            ? 'border-amber-500/60 bg-amber-500/10'
                                            : 'border-slate-200 bg-slate-50/70 dark:border-[#223042] dark:bg-[#182230]'
                                      }`}
                                    >
                                      <span className="w-5 shrink-0 font-mono text-[10px] font-bold text-slate-400">
                                        #{ipIdx + 1}
                                      </span>

                                      <select
                                        value={ip.category}
                                        onChange={(e) =>
                                          handleUpdateDeviceIp(dev.id, ip.id, {
                                            category: e.target
                                              .value as IpCategory,
                                          })
                                        }
                                        className="w-40 shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
                                      >
                                        {IP_CATEGORIES.map((cat) => (
                                          <option key={cat} value={cat}>
                                            {IP_CATEGORY_LABELS[cat]}
                                          </option>
                                        ))}
                                      </select>

                                      <input
                                        type="text"
                                        value={ip.address}
                                        onChange={(e) =>
                                          handleUpdateDeviceIp(dev.id, ip.id, {
                                            address: e.target.value.trim(),
                                          })
                                        }
                                        placeholder="Dirección IPv4"
                                        className={`w-36 shrink-0 rounded-lg border px-2.5 py-1 font-mono text-xs font-extrabold ${
                                          invalid
                                            ? 'border-red-500 bg-red-500/10 text-red-700 dark:text-red-300'
                                            : 'border-slate-300 bg-white text-slate-900 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white'
                                        }`}
                                      />

                                      <input
                                        type="text"
                                        value={ip.maskDisplay}
                                        onChange={(e) =>
                                          handleUpdateDeviceIp(dev.id, ip.id, {
                                            maskDisplay: e.target.value,
                                          })
                                        }
                                        onBlur={() =>
                                          handleUpdateDeviceIp(dev.id, ip.id, {
                                            maskDisplay: prefixToDottedMask(
                                              ip.prefixLength
                                            ),
                                          })
                                        }
                                        placeholder="Máscara o /24"
                                        className="w-32 shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
                                      />

                                      <input
                                        type="text"
                                        value={ip.gateway ?? ''}
                                        onChange={(e) =>
                                          handleUpdateDeviceIp(dev.id, ip.id, {
                                            gateway:
                                              e.target.value.trim() ||
                                              undefined,
                                          })
                                        }
                                        placeholder="Gateway (opc.)"
                                        className="w-32 shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-300"
                                      />

                                      <button
                                        type="button"
                                        title="Quitar esta IP"
                                        onClick={() =>
                                          handleRemoveDeviceIp(dev.id, ip.id)
                                        }
                                        className="ml-auto shrink-0 rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  );
                                })}

                                <button
                                  type="button"
                                  onClick={() => handleAddIpToDevice(dev.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[10.5px] font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Añadir otra IP al equipo</span>
                                </button>
                              </td>

                              <td className="space-y-1.5 px-2.5 py-3 text-right">
                                {dev.ips.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSplitSingleDevice(dev.id)
                                    }
                                    title="Separar las IPs de este equipo en dispositivos independientes"
                                    className="inline-flex items-center justify-end gap-1 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1 text-[10.5px] font-bold text-amber-900 transition hover:bg-amber-500/20 dark:text-amber-300"
                                  >
                                    <GitFork className="h-3 w-3 shrink-0" />
                                    <span>Separar en equipos</span>
                                  </button>
                                )}

                                {dev.ips.length > 0 &&
                                  candidateHosts.length > 0 && (
                                    <div className="flex items-center justify-end gap-1">
                                      <select
                                        value={transferTarget}
                                        onChange={(e) =>
                                          setTransferTargetByDevId((prev) => ({
                                            ...prev,
                                            [dev.id]: e.target.value,
                                          }))
                                        }
                                        className="w-28 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[10px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                                      >
                                        <option value="">
                                          Pasar IP a otro…
                                        </option>
                                        {candidateHosts.map((h) => (
                                          <option key={h.id} value={h.id}>
                                            {h.name}
                                          </option>
                                        ))}
                                      </select>
                                      {transferTarget && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleTransferIpsToTarget(dev.id)
                                          }
                                          className="inline-flex items-center gap-0.5 rounded-lg bg-sky-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-sky-500"
                                        >
                                          <Link2 className="h-3 w-3" />
                                          <span>Enlazar</span>
                                        </button>
                                      )}
                                    </div>
                                  )}

                                <div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      markDraftDirty({
                                        ...draft,
                                        devices: draft.devices.filter(
                                          (d) => d.id !== dev.id
                                        ),
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] text-red-600 hover:bg-red-500/10 dark:text-red-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>Quitar</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}

              {/* TAB 2: ARMARIOS */}
              {activeTab === 'cabinets' && (
                <div className="space-y-2.5">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        markDraftDirty({
                          ...draft,
                          cabinets: [
                            ...draft.cabinets,
                            {
                              id: generateId(),
                              selected: true,
                              name: `Armario ${draft.cabinets.length + 1}`,
                              groupType: 'cabinet',
                              sourceSection: 'Manual',
                            },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-800 dark:text-emerald-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Añadir armario</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {draft.cabinets.map((cab) => (
                      <div
                        key={cab.id}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-[#223042] dark:bg-[#182230]"
                      >
                        <input
                          type="checkbox"
                          checked={cab.selected}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              cabinets: draft.cabinets.map((c) =>
                                c.id === cab.id
                                  ? { ...c, selected: e.target.checked }
                                  : c
                              ),
                            })
                          }
                          className="h-3.5 w-3.5 rounded text-emerald-500"
                        />
                        <input
                          type="text"
                          value={cab.name}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              cabinets: draft.cabinets.map((c) =>
                                c.id === cab.id
                                  ? { ...c, name: e.target.value }
                                  : c
                              ),
                            })
                          }
                          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                        />
                        <select
                          value={cab.groupType}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              cabinets: draft.cabinets.map((c) =>
                                c.id === cab.id
                                  ? {
                                      ...c,
                                      groupType: e.target.value as GroupType,
                                    }
                                  : c
                              ),
                            })
                          }
                          className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10.5px] dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
                        >
                          {GROUP_TYPES.map((gt) => (
                            <option key={gt} value={gt}>
                              {GROUP_TYPE_LABELS[gt]}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: SUBREDES / VLANS */}
              {activeTab === 'networks' && (
                <div className="space-y-2.5">
                  {draft.networks.length === 0 ? (
                    <p className="py-4 text-center text-slate-500 dark:text-slate-400">
                      No se detectaron barras CIDR explícitas. Pulsa «Añadir VLAN / Subred» arriba a la derecha.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {draft.networks.map((net) => (
                        <div
                          key={net.id}
                          className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-[#223042] dark:bg-[#182230]"
                        >
                          <input
                            type="checkbox"
                            checked={net.selected}
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                networks: draft.networks.map((n) =>
                                  n.id === net.id
                                    ? { ...n, selected: e.target.checked }
                                    : n
                                ),
                              })
                            }
                            className="h-3.5 w-3.5 rounded text-emerald-500"
                          />
                          <input
                            type="text"
                            value={net.name}
                            placeholder="Nombre VLAN"
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                networks: draft.networks.map((n) =>
                                  n.id === net.id
                                    ? { ...n, name: e.target.value }
                                    : n
                                ),
                              })
                            }
                            className="min-w-[120px] flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                          <input
                            type="text"
                            value={net.cidr}
                            placeholder="CIDR (ej. 10.205.33.0/28)"
                            onChange={(e) => {
                              const raw = e.target.value;
                              const prefM = raw.match(/\/(\d{1,2})$/);
                              markDraftDirty({
                                ...draft,
                                networks: draft.networks.map((n) =>
                                  n.id === net.id
                                    ? {
                                        ...n,
                                        cidr: raw,
                                        prefixLength: prefM
                                          ? Number(prefM[1])
                                          : n.prefixLength,
                                      }
                                    : n
                                ),
                              });
                            }}
                            className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-emerald-300"
                          />
                          <input
                            type="number"
                            min={1}
                            max={4094}
                            value={net.vlanId ?? ''}
                            placeholder="VLAN ID"
                            onChange={(e) =>
                              markDraftDirty({
                                ...draft,
                                networks: draft.networks.map((n) =>
                                  n.id === net.id
                                    ? {
                                        ...n,
                                        vlanId: e.target.value
                                          ? Number(e.target.value)
                                          : undefined,
                                      }
                                    : n
                                ),
                              })
                            }
                            className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              markDraftDirty({
                                ...draft,
                                networks: draft.networks.filter(
                                  (n) => n.id !== net.id
                                ),
                              })
                            }
                            className="rounded p-1 text-slate-400 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: ENLACES / BOCAS ETH */}
              {activeTab === 'links' && (
                <div className="space-y-2.5">
                  {draft.links.length === 0 ? (
                    <p className="py-4 text-center text-slate-500 dark:text-slate-400">
                      No hay bocas ETH definidas aún. Pulsa «Añadir unión ETH entre equipos» arriba a la derecha.
                    </p>
                  ) : (
                    draft.links.map((lnk) => (
                      <div
                        key={lnk.id}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#223042] dark:bg-[#182230]"
                      >
                        <input
                          type="checkbox"
                          checked={lnk.selected}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              links: draft.links.map((l) =>
                                l.id === lnk.id
                                  ? { ...l, selected: e.target.checked }
                                  : l
                              ),
                            })
                          }
                          className="h-3.5 w-3.5 rounded text-emerald-500"
                        />

                        <select
                          value={lnk.sourceDeviceName}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              links: draft.links.map((l) =>
                                l.id === lnk.id
                                  ? { ...l, sourceDeviceName: e.target.value }
                                  : l
                              ),
                            })
                          }
                          className="min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                        >
                          <option value="">— Equipo Origen —</option>
                          {draft.devices.map((d) => (
                            <option key={d.id} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </select>

                        <select
                          value={lnk.sourcePortLabel ?? ''}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              links: draft.links.map((l) =>
                                l.id === lnk.id
                                  ? {
                                      ...l,
                                      sourcePortLabel:
                                        e.target.value || undefined,
                                    }
                                  : l
                              ),
                            })
                          }
                          className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-bold text-sky-700 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-sky-300"
                        >
                          {ETH_PORT_OPTIONS.map((opt) => (
                            <option key={opt || 'none'} value={opt}>
                              {opt || 'Sin boca'}
                            </option>
                          ))}
                        </select>

                        <span className="font-bold text-slate-400">↔</span>

                        <select
                          value={lnk.targetDeviceName}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              links: draft.links.map((l) =>
                                l.id === lnk.id
                                  ? { ...l, targetDeviceName: e.target.value }
                                  : l
                              ),
                            })
                          }
                          className="min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                        >
                          <option value="">— Equipo Destino —</option>
                          {draft.devices.map((d) => (
                            <option key={d.id} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </select>

                        <select
                          value={lnk.targetPortLabel ?? ''}
                          onChange={(e) =>
                            markDraftDirty({
                              ...draft,
                              links: draft.links.map((l) =>
                                l.id === lnk.id
                                  ? {
                                      ...l,
                                      targetPortLabel:
                                        e.target.value || undefined,
                                    }
                                  : l
                              ),
                            })
                          }
                          className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-bold text-sky-700 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-sky-300"
                        >
                          {ETH_PORT_OPTIONS.map((opt) => (
                            <option key={opt || 'none'} value={opt}>
                              {opt || 'Sin boca'}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() =>
                            markDraftDirty({
                              ...draft,
                              links: draft.links.filter((l) => l.id !== lnk.id),
                            })
                          }
                          className="ml-auto rounded p-1 text-slate-400 hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* PIE DEL MODAL: CARGA BLOQUEADA HASTA VALIDAR DATOS SI CREA NUEVA INSTALACIÓN */}
            <div className="space-y-3 border-t border-slate-200 bg-slate-50/95 px-5 py-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
              {!readOnly && (
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-white">
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      <span>1. Cargar datos directamente en la App:</span>
                    </div>

                    <select
                      aria-label="Destino de carga directa en la aplicación"
                      value={
                        directTargetInstallationId ||
                        CREATE_NEW_INSTALLATION_TARGET
                      }
                      onChange={(e) => {
                        setDirectTargetInstallationId(e.target.value);
                        setNewInstallationValidated(false);
                      }}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                    >
                      <option value={CREATE_NEW_INSTALLATION_TARGET}>
                        + Crear nueva instalación «
                        {draft.installationName.trim() || expectedPrefixBadge}» y
                        cargar datos
                      </option>
                      {installations.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          Cargar en instalación existente: {inst.name}
                        </option>
                      ))}
                    </select>

                    {draft.links.length > 0 && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={includeLinksOnDirectImport}
                          onChange={(e) =>
                            setIncludeLinksOnDirectImport(e.target.checked)
                          }
                          className="h-3.5 w-3.5 rounded text-emerald-500"
                        />
                        <span>
                          Crear enlaces/bocas ETH (
                          {draft.links.filter((l) => l.selected).length})
                        </span>
                      </label>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isExistingTargetSelected && !newInstallationValidated && (
                      <button
                        type="button"
                        onClick={handleValidateNewInstallationAndDraft}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-sky-500"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        <span>Validar datos primero</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canClickCreateAndLoad}
                      title={
                        !isExistingTargetSelected && !newInstallationValidated
                          ? 'Pulsa primero «Validar datos» para habilitar la creación y carga'
                          : undefined
                      }
                      onClick={() => void handleDirectImportToInstallation()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Check className="h-4 w-4" />
                      <span>
                        {!isExistingTargetSelected
                          ? `Crear instalación y cargar (${selectedDevicesCount} equipos)`
                          : `Cargar equipos e IPs en «${selectedExistingInstallation?.name ?? 'instalación'}»`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 dark:border-[#223042]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCancelAndResetExternal}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-white px-3.5 py-1.5 font-bold text-red-600 transition hover:bg-red-500/10 dark:bg-[#121a24] dark:text-red-400"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancelar análisis</span>
                  </button>

                  <span className="hidden text-[11px] font-bold text-slate-600 sm:inline dark:text-slate-300">
                    2. O descargar como Plantillas Inteligentes Oficiales rellenas (.xlsx):
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isExistingTargetSelected && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadInstallationTemplate()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-800 shadow-sm transition hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-100"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-500" />
                      <span>
                        Plantilla Instalación (
                        {draft.installationKind === 'pv'
                          ? 'Solar FV'
                          : draft.installationKind === 'substation'
                            ? 'SET'
                            : 'Eólica'}
                        )
                      </span>
                    </button>
                  )}

                  {(draft.turbines.length > 0 ||
                    (draft.installationKind === 'wind' &&
                      (draft.detectedTurbineCount ?? 0) > 0)) && (
                    <button
                      type="button"
                      onClick={() => void handleDownloadTurbinesTemplate()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 font-bold text-sky-900 transition hover:bg-sky-500/20 dark:text-sky-200"
                    >
                      <Download className="h-3.5 w-3.5 text-sky-500" />
                      <span>Plantilla Aeros (.xlsx)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleDownloadNetworkTemplate()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-600 px-3.5 py-1.5 font-bold text-white shadow-sm transition hover:bg-sky-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>
                      Plantilla de Red Rellena ({selectedDevicesCount} equipos)
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Selector de casillas de aerogeneradores para Avifauna Automática / Manual / Quirópteros */}
          {faunaPickerMode && (
            <TurbineChecklistPickerModal
              open={true}
              title={
                faunaPickerMode === 'avifauna_auto'
                  ? 'Seleccionar aerogeneradores — Avifauna AUTOMÁTICA'
                  : faunaPickerMode === 'avifauna_manual'
                    ? 'Seleccionar aerogeneradores — Avifauna MANUAL'
                    : 'Seleccionar aerogeneradores — Quirópteros'
              }
              subtitle="Marca las máquinas del parque equipadas con este sistema:"
              totalTurbineCount={draft.detectedTurbineCount || 20}
              selectedListString={
                faunaPickerMode === 'avifauna_auto'
                  ? draft.avifaunaAutoList ?? ''
                  : faunaPickerMode === 'avifauna_manual'
                    ? draft.avifaunaManualList ?? ''
                    : draft.chiropteraList ?? ''
              }
              lockedListString={
                faunaPickerMode === 'avifauna_auto'
                  ? draft.avifaunaManualList ?? ''
                  : faunaPickerMode === 'avifauna_manual'
                    ? draft.avifaunaAutoList ?? ''
                    : ''
              }
              lockedReasonLabel={
                faunaPickerMode === 'avifauna_auto'
                  ? 'En Manual'
                  : 'En Automática'
              }
              onAccept={(nextList) => {
                if (faunaPickerMode === 'avifauna_auto') {
                  markDraftDirty({ ...draft, avifaunaAutoList: nextList });
                } else if (faunaPickerMode === 'avifauna_manual') {
                  markDraftDirty({ ...draft, avifaunaManualList: nextList });
                } else {
                  markDraftDirty({ ...draft, chiropteraList: nextList });
                }
                setFaunaPickerMode(null);
              }}
              onClose={() => setFaunaPickerMode(null)}
            />
          )}
        </div>
      )}
    </section>
  );
};
