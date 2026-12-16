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
  Network,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Trash2,
  Upload,
  Wind,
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
  IP_CATEGORIES,
  IP_CATEGORY_LABELS,
  SELECTABLE_DEVICE_ROLES,
  WIND_TECHNOLOGISTS,
  type DeviceRole,
  type GroupType,
  type IpCategory,
} from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';
import { SpainLocationAutocomplete } from '../../components/ui/SpainLocationAutocomplete';
import { generateId } from '../../utils/id';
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
  const [installationConfirmed, setInstallationConfirmed] =
    useState<boolean>(false);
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

  const sortedWindTechnologists = useMemo(
    () =>
      [...WIND_TECHNOLOGISTS].sort((a, b) =>
        a.localeCompare(b, 'es', { sensitivity: 'base' })
      ),
    []
  );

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

  const handleCancelAndResetExternal = () => {
    setReviewModalOpen(false);
    setLoadedFile(null);
    setInspection(null);
    setDraft(null);
    setSelectedSectionIds(new Set());
    setReviewAllSections(false);
    setImagePreviewUrl('');
    setOcrAssistedText('');
    setInstallationConfirmed(false);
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

      setDraft(builtDraft);
      setInstallationConfirmed(false);
      setTransferTargetByDevId({});
      setActiveTab('devices');

      const matchedInst = installations.find(
        (i) =>
          builtDraft.installationName &&
          i.name.toLowerCase() === builtDraft.installationName.toLowerCase()
      );
      setDirectTargetInstallationId(
        matchedInst?.id ?? CREATE_NEW_INSTALLATION_TARGET
      );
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
    setDraft({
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
    setDraft({
      ...draft,
      installationName: canonical,
      installationCode:
        draft.installationCode.trim() || buildInstallationAcronym(canonical),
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
    setDraft({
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
    setDraft(splitDraftDeviceIpsIndividually(draft, devId));
  };

  const handleTransferIpsToTarget = (sourceDevId: string) => {
    if (!draft) return;
    const targetId = transferTargetByDevId[sourceDevId];
    if (!targetId) return;
    setDraft(transferDraftDeviceIpsToAnotherDevice(draft, sourceDevId, targetId));
    setTransferTargetByDevId((prev) => {
      const copy = { ...prev };
      delete copy[sourceDevId];
      return copy;
    });
  };

  const handleAddNetworkVlan = () => {
    if (!draft) return;
    setDraft({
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
    setDraft({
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

  const prepareValidatedDraft = (
    requireNewCreationFields: boolean
  ): ExternalConversionDraft | null => {
    if (!draft) return null;
    if (!requireNewCreationFields && selectedExistingInstallation) {
      return {
        ...draft,
        installationName:
          draft.installationName.trim() || selectedExistingInstallation.name,
      };
    }

    const cleanName = draft.installationName.trim();
    if (!cleanName) {
      onError(
        'Indica el nombre de la instalación en el bloque superior antes de continuar.'
      );
      return null;
    }
    const canonical = normalizeCanonicalInstallationName(
      cleanName,
      draft.installationKind
    );
    const updated: ExternalConversionDraft = {
      ...draft,
      installationName: canonical,
      installationCode:
        draft.installationCode.trim() || buildInstallationAcronym(canonical),
    };
    setDraft(updated);
    setInstallationConfirmed(true);
    return updated;
  };

  const handleDownloadNetworkTemplate = async () => {
    const ready = prepareValidatedDraft(!isExistingTargetSelected);
    if (!ready) return;
    try {
      const fn = await downloadFilledNetworkTemplateFromDraft(ready);
      onFeedback(
        `Plantilla Oficial de Red generada y descargada: «${fn}» (incluye bocas ETH, unificación y aprendizaje local guardado).`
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
    const ready = prepareValidatedDraft(!isExistingTargetSelected);
    if (!ready) return;
    if (
      ready.installationKind === 'wind' &&
      !ready.detectedTechnologist?.trim()
    ) {
      onError(
        'Selecciona primero el Tecnólogo Eólico en el bloque de la instalación para generar la Plantilla de Instalación Eólica.'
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
    const ready = prepareValidatedDraft(!isExistingTargetSelected);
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
    if (readOnly) return;
    const creatingNew = !isExistingTargetSelected;
    const ready = prepareValidatedDraft(creatingNew);
    if (!ready) return;

    if (
      creatingNew &&
      ready.installationKind === 'wind' &&
      (ready.detectedTurbineCount ?? 0) > 0 &&
      !ready.detectedTechnologist?.trim()
    ) {
      onError(
        'Selecciona el Tecnólogo Eólico (ordenado alfabéticamente) para crear los aerogeneradores de la nueva planta eólica.'
      );
      return;
    }

    setBusy(true);
    try {
      const res = await importDraftDirectlyToInstallation({
        draft: ready,
        installationId:
          directTargetInstallationId || CREATE_NEW_INSTALLATION_TARGET,
        createDetectedLinks: includeLinksOnDirectImport,
      });
      onFeedback(
        `${res.installationCreated ? `Instalación creada «${res.installationName}» y datos cargados` : `Datos cargados en «${res.installationName}»`}: ${res.devicesCreated} equipos, ${res.ipsCreated} IPs, ${res.cabinetsCreated} armarios, ${res.networksCreated} subredes${res.linksCreated > 0 ? ` y ${res.linksCreated} enlaces ETH` : ''}.`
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

  const expectedPrefixBadge =
    draft?.installationKind === 'pv'
      ? 'PFV Nombre_Parque'
      : draft?.installationKind === 'substation'
        ? 'SET Nombre_Subestación'
        : 'PE Nombre_Parque';

  const learnedRulesTotal = Object.keys(learningStats.deviceRules).length;

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-500/35 bg-white p-6 shadow-sm dark:border-emerald-500/30 dark:bg-[#121a24]">
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Importar desde Esquema o Documento Externo (Visio, PDF, Excel libre o Imagen)
                </h2>
                {learnedRulesTotal > 0 && (
                  <span
                    title={`La memoria local de aprendizaje acumula ${learnedRulesTotal} patrón(es) de equipos/roles/unificaciones aprendidos de ${learningStats.totalDocumentsLearned} documento(s) previos.`}
                    className="inline-flex items-center gap-1 rounded-lg border border-purple-500/35 bg-purple-500/10 px-2 py-0.5 text-[10.5px] font-bold text-purple-800 dark:text-purple-300"
                  >
                    <BrainCircuit className="h-3 w-3" />
                    <span>Aprendizaje activo ({learnedRulesTotal} patrones)</span>
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Analiza planos o tablas en <strong>Visio (.vsdx / .vsd)</strong>,{' '}
                <strong>Excel de otra estructura (.xlsx / .xls / .csv)</strong>,{' '}
                <strong>PDF</strong> o <strong>Imagen (.jpg / .png)</strong> para revisar y corregir
                sus datos y <strong>cargarlos directamente en la app</strong> (creando la instalación o en una existente),
                o bien <strong>descargar sus Plantillas Inteligentes Oficiales rellenas (.xlsx)</strong>.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          {/* BOTÓN DE CANCELAR FUERA DE LA VENTANA EMERGENTE */}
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

      {/* Selector previo de Pestañas (Excel multi-hoja) o Páginas (Visio .vsdx / PDF multipágina) */}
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

      {/* VENTANA EMERGENTE INTERACTIVA DE AVISOS, CONSULTAS, MODIFICACIONES Y CARGA / PLANTILLAS */}
      {reviewModalOpen && draft && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm md:p-5"
        >
          <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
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
                    Revisa, corrige o unifica equipos para cargarlos directamente o descargar las Plantillas Oficiales.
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
              {/* 1. AVISO EXPLÍCITO OCR / IMAGEN / ADVERTENCIAS */}
              {(draft.requiresOcrWarning ||
                draft.warnings.length > 0 ||
                invalidIpWarningsCount > 0) && (
                <div className="space-y-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3.5 text-amber-950 dark:text-amber-200">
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
                            Hay {invalidIpWarningsCount} dirección(es) IPv4 con formato incompleto o dudoso; revísalas en la tabla inferior.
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
                          Texto óptico reconocido / líneas adicionales (puedes corregir o pegar líneas «Equipo IP» y re-analizar):
                        </label>
                        <textarea
                          rows={4}
                          value={ocrAssistedText}
                          onChange={(e) => setOcrAssistedText(e.target.value)}
                          placeholder="Ej. SWITCH OPEN 10.205.19.65&#10;VISOR UCS 10.205.19.66"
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

              {/* 2. BLOQUE DE CREACIÓN DE NUEVA INSTALACIÓN: SE OCULTA AUTOMÁTICAMENTE SI ELIGE UNA INSTALACIÓN YA EXISTENTE EN LA APP */}
              {isExistingTargetSelected && selectedExistingInstallation ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/5 px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    <span>
                      Destino seleccionado:{' '}
                      <strong className="font-extrabold text-slate-900 dark:text-white">
                        {selectedExistingInstallation.name}
                      </strong>{' '}
                      (los campos de alta de nueva instalación se ocultan porque esta planta ya existe en la app).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDirectTargetInstallationId(
                        CREATE_NEW_INSTALLATION_TARGET
                      )
                    }
                    className="font-bold text-emerald-700 underline hover:text-emerald-600 dark:text-emerald-300"
                  >
                    Cambiar a «+ Crear nueva instalación»
                  </button>
                </div>
              ) : (
                <div
                  className={`space-y-3 rounded-xl border p-4 ${
                    !draft.installationName.trim()
                      ? 'border-red-500/50 bg-red-500/5'
                      : installationConfirmed
                        ? 'border-emerald-500/40 bg-emerald-500/5'
                        : 'border-sky-500/45 bg-sky-500/5'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Wind className="h-4 w-4 text-emerald-500" />
                      <span className="font-extrabold text-slate-900 dark:text-white">
                        {!draft.installationNameDetected
                          ? 'Datos de la nueva Instalación — Indica el nombre abajo'
                          : installationConfirmed
                            ? `Nueva instalación configurada: «${draft.installationName}»`
                            : `Datos para crear la nueva Instalación (${expectedPrefixBadge})`}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => prepareValidatedDraft(true)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-[11px] font-bold transition ${
                        installationConfirmed
                          ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                          : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>
                        {installationConfirmed
                          ? 'Nombre confirmado'
                          : 'Confirmar nombre y prefijo'}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Tipología *
                      </label>
                      <select
                        value={draft.installationKind}
                        onChange={(e) =>
                          updateInstallationKindAndPrefix(
                            e.target.value as InstallationTemplateKind
                          )
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        <option value="wind">Parque Eólico (PE …)</option>
                        <option value="pv">Planta Solar FV (PFV …)</option>
                        <option value="substation">Subestación (SET …)</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Nombre normalizado ({expectedPrefixBadge}) *
                      </label>
                      <input
                        type="text"
                        value={draft.installationName}
                        onChange={(e) => {
                          setInstallationConfirmed(false);
                          setDraft({
                            ...draft,
                            installationName: e.target.value,
                          });
                        }}
                        onBlur={handleNormalizeNameOnBlur}
                        placeholder={`Ej. ${expectedPrefixBadge}`}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        Siglas / Código
                      </label>
                      <input
                        type="text"
                        value={draft.installationCode}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            installationCode: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="Ej. ESP / ALJ"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                  </div>

                  {/* Ubicación con Autocompletado de España + Potencia + SET Asociada + Campos tecnológicos */}
                  <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 md:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Ubicación / Provincia
                      </label>
                      <SpainLocationAutocomplete
                        value={draft.installationLocation}
                        onChange={(nextLoc) =>
                          setDraft({
                            ...draft,
                            installationLocation: nextLoc,
                          })
                        }
                        placeholder="Municipio o provincia…"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Potencia Nominal (MW)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={draft.nominalPowerMw ?? ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            nominalPowerMw: e.target.value
                              ? Number(e.target.value)
                              : undefined,
                          })
                        }
                        placeholder="Ej. 49.5"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>

                    {draft.installationKind !== 'substation' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          SET Asociada (evacuación)
                        </label>
                        <input
                          type="text"
                          list="ext-converter-sets-datalist"
                          value={draft.evacuationSubstationName ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              evacuationSubstationName: e.target.value,
                            })
                          }
                          placeholder="Elige o escribe SET…"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                        <datalist id="ext-converter-sets-datalist">
                          {substationInstallations.map((s) => (
                            <option key={s.id} value={s.name} />
                          ))}
                        </datalist>
                      </div>
                    )}

                    {draft.installationKind === 'wind' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Nº Aerogeneradores (crea AE01..AEN)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.detectedTurbineCount ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              detectedTurbineCount: e.target.value
                                ? Math.max(0, Number(e.target.value))
                                : undefined,
                            })
                          }
                          placeholder="Ej. 16"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>
                    )}

                    {draft.installationKind === 'substation' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          ¿Es SET de Cabecera?
                        </label>
                        <select
                          value={
                            draft.isHeaderSubstation === false ? 'NO' : 'SI'
                          }
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              isHeaderSubstation: e.target.value === 'SI',
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        >
                          <option value="SI">SI (SET de cabecera)</option>
                          <option value="NO">NO (SET de planta)</option>
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Opciones completas de Eólico: Tecnólogo vacío por defecto y ordenado A-Z + Avifauna (Auto, Manual) y Quirópteros */}
                  {draft.installationKind === 'wind' && (
                    <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-2.5 sm:grid-cols-2 md:grid-cols-5 dark:border-[#223042]">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          Tecnólogo Eólico (A–Z) *
                        </label>
                        <select
                          value={draft.detectedTechnologist ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              detectedTechnologist:
                                e.target.value || undefined,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        >
                          <option value="">— Selecciona tecnólogo —</option>
                          {sortedWindTechnologists.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Avifauna Automática (aeros)
                        </label>
                        <input
                          type="text"
                          value={draft.avifaunaAutoList ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              avifaunaAutoList: e.target.value,
                            })
                          }
                          placeholder="Vacío, ALL ó 1, 3, 5"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Tecnólogo Avifauna Auto
                        </label>
                        <select
                          value={draft.avifaunaAutoTechnologist ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              avifaunaAutoTechnologist:
                                e.target.value || undefined,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        >
                          <option value="">— Ninguno —</option>
                          {sortedAvifaunaTechs.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Avifauna Manual (aeros)
                        </label>
                        <input
                          type="text"
                          value={draft.avifaunaManualList ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              avifaunaManualList: e.target.value,
                            })
                          }
                          placeholder="Vacío, ALL ó 2, 4"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Quirópteros (aeros y tecnól.)
                        </label>
                        <div className="mt-1 flex gap-1">
                          <input
                            type="text"
                            value={draft.chiropteraList ?? ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                chiropteraList: e.target.value,
                              })
                            }
                            placeholder="ALL ó 1,2"
                            className="w-1/2 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          />
                          <select
                            value={draft.chiropteraTechnologist ?? ''}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                chiropteraTechnologist:
                                  e.target.value || undefined,
                              })
                            }
                            className="w-1/2 rounded-xl border border-slate-300 bg-white px-1.5 py-1.5 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          >
                            <option value="">Tecnól.</option>
                            {sortedChiropteraTechs.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}

                  {draft.installationKind === 'pv' && (
                    <div className="grid grid-cols-1 gap-3 border-t border-slate-200/70 pt-2.5 sm:grid-cols-2 dark:border-[#223042]">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Nº CTs detectados
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.detectedCtCount ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              detectedCtCount: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                          placeholder="Ej. 11"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Nº Trackers
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.detectedTrackerCount ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              detectedTrackerCount: e.target.value
                                ? Number(e.target.value)
                                : undefined,
                            })
                          }
                          placeholder="Opcional"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. PESTAÑAS INTERNAS DE EDICIÓN (SIEMPRE INCLUYE SUBREDES/VLANS Y ENLACES/BOCAS ETH) */}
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

              {/* TAB 1: DISPOSITIVOS E IPS CON UNIFICACIÓN EN EQUIPO FÍSICO + ENLAZAR IPs A OTRO EQUIPO + SEPARACIÓN INDIVIDUAL */}
              {activeTab === 'devices' && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#223042]">
                  <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-extrabold tracking-wider text-slate-500 uppercase dark:border-[#223042] dark:bg-[#182230] dark:text-slate-400">
                        <th className="w-12 px-2.5 py-2.5">Incluir</th>
                        <th className="w-52 px-2.5 py-2.5">Dispositivo y Equipo Físico</th>
                        <th className="w-48 px-2.5 py-2.5">Tipo / Rol PSPnet *</th>
                        <th className="w-40 px-2.5 py-2.5">Armario y Proveedor</th>
                        <th className="px-2.5 py-2.5">
                          Direcciones IPv4 (Categoría · IP · Máscara · Gateway)
                        </th>
                        <th className="w-48 px-2.5 py-2.5 text-right">
                          Acciones por Equipo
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
                            No hay equipos detectados todavía. Pulsa «Añadir equipo manual» o selecciona otras pestañas/páginas.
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
                              <td className="px-2.5 py-2.5">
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

                              <td className="space-y-1.5 px-2.5 py-2.5">
                                <input
                                  type="text"
                                  value={dev.name}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      name: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                />

                                {/* UNIFICAR DENTRO DE EQUIPO FÍSICO (EJ. CORE VM O IRMC DENTRO DE SERVIDOR FÍSICO HYPER-V) */}
                                <select
                                  title="Unificar dentro de un Servidor o Equipo físico anfitrión (como en la ficha de dispositivo)"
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

                              <td className="px-2.5 py-2.5">
                                <select
                                  value={dev.role}
                                  onChange={(e) =>
                                    updateDeviceField(dev.id, (d) => ({
                                      ...d,
                                      role: e.target.value as DeviceRole,
                                    }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                                >
                                  {sortedRoleOptions.map((r) => (
                                    <option key={r} value={r}>
                                      {DEVICE_ROLE_LABELS[r]}
                                    </option>
                                  ))}
                                </select>
                                <span className="mt-1 block text-[10px] text-slate-400">
                                  Origen: {dev.sourceSection}
                                </span>
                              </td>

                              <td className="space-y-1.5 px-2.5 py-2.5">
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
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                                />
                              </td>

                              <td className="space-y-1.5 px-2.5 py-2.5">
                                {dev.ips.map((ip) => {
                                  const invalid =
                                    ip.address.trim() !== '' &&
                                    !isValidIpv4(ip.address.trim());
                                  return (
                                    <div
                                      key={ip.id}
                                      className="flex flex-wrap items-center gap-1.5"
                                    >
                                      <select
                                        value={ip.category}
                                        onChange={(e) =>
                                          handleUpdateDeviceIp(dev.id, ip.id, {
                                            category: e.target
                                              .value as IpCategory,
                                          })
                                        }
                                        className="w-36 rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[10.5px] font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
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
                                        placeholder="IP (ej. 10.205.19.65)"
                                        className={`w-32 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold ${
                                          invalid
                                            ? 'border-red-500 bg-red-500/10 text-red-700 dark:text-red-300'
                                            : 'border-slate-300 bg-white text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white'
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
                                        className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[10.5px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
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
                                        className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-[10.5px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                                      />

                                      {ip.functionalLabel && (
                                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-[#212e40] dark:text-slate-300">
                                          {ip.functionalLabel}
                                        </span>
                                      )}

                                      <button
                                        type="button"
                                        title="Quitar esta IP"
                                        onClick={() =>
                                          handleRemoveDeviceIp(dev.id, ip.id)
                                        }
                                        className="rounded p-1 text-slate-400 hover:text-red-500"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  );
                                })}

                                <button
                                  type="button"
                                  onClick={() => handleAddIpToDevice(dev.id)}
                                  className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700 hover:underline dark:text-emerald-400"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>Añadir IP</span>
                                </button>
                              </td>

                              <td className="space-y-1.5 px-2.5 py-2.5 text-right">
                                {dev.ips.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSplitSingleDevice(dev.id)
                                    }
                                    title="Separar únicamente las IPs de este equipo en dispositivos independientes"
                                    className="inline-flex items-center justify-end gap-1 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1 text-[10.5px] font-bold text-amber-900 transition hover:bg-amber-500/20 dark:text-amber-300"
                                  >
                                    <GitFork className="h-3 w-3 shrink-0" />
                                    <span>Separar en equipos</span>
                                  </button>
                                )}

                                {/* ENLAZAR / MOVER LAS IPs DE ESTA FILA COMO IPs SECUNDARIAS O LOCALES DE OTRO DISPOSITIVO */}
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
                                          title="Enlazar las IPs de esta fila como IPs locales/corporativas/secundarias del equipo seleccionado"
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
                                      setDraft({
                                        ...draft,
                                        devices: draft.devices.filter(
                                          (d) => d.id !== dev.id
                                        ),
                                      })
                                    }
                                    title="Eliminar fila del borrador"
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
              )}

              {/* TAB 2: ARMARIOS Y UBICACIONES */}
              {activeTab === 'cabinets' && (
                <div className="space-y-2.5">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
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
                            setDraft({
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
                            setDraft({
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
                            setDraft({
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

              {/* TAB 3: SUBREDES CIDR / VLANS CON OPCIÓN DE AÑADIR MÁS VLANS */}
              {activeTab === 'networks' && (
                <div className="space-y-2.5">
                  {draft.networks.length === 0 ? (
                    <p className="py-4 text-center text-slate-500">
                      No se detectaron barras CIDR explícitas. Pulsa «Añadir VLAN / Subred» arriba a la derecha para registrar nuevas VLANs.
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
                              setDraft({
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
                              setDraft({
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
                              setDraft({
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
                              setDraft({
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
                              setDraft({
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

              {/* TAB 4: ENLACES / BOCAS ETH ENTRE DOS DISPOSITIVOS (SIEMPRE DISPONIBLE PARA AÑADIR Y EDITAR) */}
              {activeTab === 'links' && (
                <div className="space-y-2.5">
                  {draft.links.length === 0 ? (
                    <p className="py-4 text-center text-slate-500">
                      No hay bocas ETH definidas aún. Pulsa «Añadir unión ETH entre equipos» arriba a la derecha para enlazar puertos (ETH 1..48) entre dos dispositivos.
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
                            setDraft({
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
                            setDraft({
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
                            setDraft({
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
                            setDraft({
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
                            setDraft({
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
                            setDraft({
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

            {/* PIE DEL MODAL: 1) CARGAR DATOS DIRECTAMENTE EN LA APP + 2) DESCARGAR PLANTILLAS OFICIALES + BOTÓN CANCELAR */}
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
                      onChange={(e) =>
                        setDirectTargetInstallationId(e.target.value)
                      }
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
                        <span>Crear enlaces/bocas ETH ({draft.links.filter((l) => l.selected).length})</span>
                      </label>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={
                      busy ||
                      (selectedDevicesCount === 0 &&
                        draft.cabinets.filter((c) => c.selected).length === 0 &&
                        draft.networks.filter((n) => n.selected).length === 0 &&
                        isExistingTargetSelected)
                    }
                    onClick={() => void handleDirectImportToInstallation()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-45"
                  >
                    <Check className="h-4 w-4" />
                    <span>
                      {!isExistingTargetSelected
                        ? `Crear instalación y cargar (${selectedDevicesCount} equipos)`
                        : `Cargar equipos e IPs en «${selectedExistingInstallation?.name ?? 'instalación'}»`}
                    </span>
                  </button>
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
        </div>
      )}
    </section>
  );
};
