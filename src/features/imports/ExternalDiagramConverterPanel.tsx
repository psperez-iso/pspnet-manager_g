import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Check,
  CheckCircle2,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderTree,
  GitFork,
  GitMerge,
  Layers,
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
import { generateId } from '../../utils/id';
import type { InstallationTemplateKind } from './smartTemplatesService';
import {
  buildInstallationAcronym,
  inspectExternalDocumentStructure,
  mergeDraftDevicesIntoOne,
  normalizeCanonicalInstallationName,
  parseExternalDocumentToDraft,
  splitDraftDeviceIpsIndividually,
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

interface ExternalDiagramConverterPanelProps {
  installations: Installation[];
  readOnly: boolean;
  onFeedback: (msg: string) => void;
  onError: (err: string) => void;
}

type ReviewModalTab = 'devices' | 'cabinets' | 'networks' | 'links';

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

  // Soporte visual y texto asistido cuando es imagen o PDF escaneado
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>('');
  const [ocrAssistedText, setOcrAssistedText] = useState<string>('');

  // Estado de la ventana emergente de revisión, consultas y edición
  const [draft, setDraft] = useState<ExternalConversionDraft | null>(null);
  const [reviewModalOpen, setReviewModalOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<ReviewModalTab>('devices');
  const [installationConfirmed, setInstallationConfirmed] =
    useState<boolean>(false);
  const [directTargetInstallationId, setDirectTargetInstallationId] =
    useState<string>('');
  const [includeLinksOnDirectImport, setIncludeLinksOnDirectImport] =
    useState<boolean>(true);
  const [mergeCandidateIds, setMergeCandidateIds] = useState<Set<string>>(
    new Set()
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

      // Si el documento tiene solo 1 pestaña/página, abrimos directamente la ventana emergente de análisis;
      // si tiene más de 1 pestaña (Excel multi-hoja) o más de 1 página (Visio/PDF), dejamos elegir pestañas o pulsar Analizar.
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
      setMergeCandidateIds(new Set());
      setActiveTab('devices');

      // Si el nombre coincide con alguna instalación ya creada en la app, preseleccionarla; si no (o si aún hay 0 instalaciones), preseleccionar Crear nueva instalación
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

  const updateInstallationKindAndPrefix = (nextKind: InstallationTemplateKind) => {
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
    setMergeCandidateIds((prev) => {
      const next = new Set(prev);
      next.delete(devId);
      return next;
    });
  };

  const handleMergeSelectedRows = () => {
    if (!draft || mergeCandidateIds.size < 2) return;
    setDraft(mergeDraftDevicesIntoOne(draft, Array.from(mergeCandidateIds)));
    setMergeCandidateIds(new Set());
  };

  const ensureInstallationConfirmed = (): ExternalConversionDraft | null => {
    if (!draft) return null;
    const cleanName = draft.installationName.trim();
    if (!cleanName) {
      onError(
        'Indica el nombre de la instalación en la parte superior de la ventana antes de generar la plantilla.'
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
    const ready = ensureInstallationConfirmed();
    if (!ready) return;
    try {
      const fn = await downloadFilledNetworkTemplateFromDraft(ready);
      onFeedback(
        `Plantilla Oficial de Red generada y descargada: «${fn}» (lista para usar en Plantillas Inteligentes).`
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
    const ready = ensureInstallationConfirmed();
    if (!ready) return;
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
    const ready = ensureInstallationConfirmed();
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
    const ready = ensureInstallationConfirmed();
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

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-500/35 bg-white p-6 shadow-sm dark:border-emerald-500/30 dark:bg-[#121a24]">
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Importar desde Esquema o Documento Externo (Visio, PDF, Excel libre o Imagen)
              </h2>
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

          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Elige si deseas analizar todas las{' '}
            {inspection.format === 'excel' ? 'pestañas del Excel' : 'páginas del documento'}{' '}
            o marca únicamente las que correspondan a este parque:
          </p>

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

          <div className="flex justify-end">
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

      {/* VENTANA EMERGENTE INTERACTIVA DE AVISOS, CONSULTAS, MODIFICACIONES Y GENERACIÓN DE PLANTILLAS */}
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
                  <h3 className="text-sm font-extrabold text-slate-900 md:text-base dark:text-white">
                    Revisión Inteligente de Esquema / Documento — «{draft.sourceFileName}»
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Secciones analizadas: <strong>{draft.analyzedSections.join(', ')}</strong> ·{' '}
                    Revisa, corrige o confirma los datos entendidos por la app para cargarlos directamente o descargar las Plantillas Oficiales.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#182230]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Cuerpo scrollable del Modal */}
            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {/* 1. AVISO EXPLÍCITO DE MARGEN DE ERROR EN OCR / IMÁGENES / PDF ESCANEADO */}
              {(draft.requiresOcrWarning || draft.warnings.length > 0) && (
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

                  {/* Vista previa + caja de apoyo OCR si es una Imagen o PDF escaneado */}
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

              {/* 2. CONSULTA / CONFIRMACIÓN OBLIGATORIA DE LA INSTALACIÓN Y SU PREFIJO (PE / PFV / SET) */}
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
                        ? 'Consulta necesaria: No se detectó el nombre de la Instalación en el documento — Indícalo abajo'
                        : installationConfirmed
                          ? `Instalación confirmada: «${draft.installationName}»`
                          : `Confirma o modifica la Instalación detectada (${expectedPrefixBadge})`}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => ensureInstallationConfirmed()}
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
                      Tipología de plantilla *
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
                      Nombre normalizado de la Instalación ({expectedPrefixBadge}) *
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
                      placeholder="Ej. EPF / ALJ"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    />
                  </div>
                </div>

                {/* Campos específicos de la Plantilla de Instalación según sea Eólica, Solar FV o SET */}
                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 md:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Ubicación / Provincia
                    </label>
                    <input
                      type="text"
                      value={draft.installationLocation}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          installationLocation: e.target.value,
                        })
                      }
                      placeholder="Ej. Zaragoza / Sevilla"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    />
                  </div>

                  {draft.installationKind === 'wind' && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Nº Aerogeneradores *
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={draft.detectedTurbineCount ?? 1}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              detectedTurbineCount: Math.max(
                                1,
                                Number(e.target.value) || 1
                              ),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Tecnólogo Eólico *
                        </label>
                        <select
                          value={
                            draft.detectedTechnologist ?? WIND_TECHNOLOGISTS[0]
                          }
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              detectedTechnologist: e.target.value,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        >
                          {WIND_TECHNOLOGISTS.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {draft.installationKind === 'pv' && (
                    <>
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
                    </>
                  )}

                  {draft.installationKind === 'substation' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        ¿Es SET de Cabecera?
                      </label>
                      <select
                        value={draft.isHeaderSubstation === false ? 'NO' : 'SI'}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            isHeaderSubstation: e.target.value === 'SI',
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        <option value="SI">SI (SET de cabecera)</option>
                        <option value="NO">NO (SET de planta)</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. PESTAÑAS INTERNAS DE EDICIÓN DE DATOS DETECTADOS */}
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

                  {draft.links.length > 0 && (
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
                        Enlaces / Bocas (
                        {draft.links.filter((l) => l.selected).length})
                      </span>
                    </button>
                  )}
                </div>

                {activeTab === 'devices' && (
                  <div className="flex flex-wrap items-center gap-2">
                    {mergeCandidateIds.size >= 2 && (
                      <button
                        type="button"
                        onClick={handleMergeSelectedRows}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-bold text-sky-800 hover:bg-sky-500/25 dark:text-sky-200"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                        <span>
                          Unir {mergeCandidateIds.size} filas en 1 equipo multi-IP
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleAddManualDevice}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Añadir equipo manual</span>
                    </button>
                  </div>
                )}
              </div>

              {/* TAB 1: DISPOSITIVOS E IPS CON SEPARACIÓN INDIVIDUAL POR EQUIPO */}
              {activeTab === 'devices' && (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#223042]">
                  <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-extrabold tracking-wider text-slate-500 uppercase dark:border-[#223042] dark:bg-[#182230] dark:text-slate-400">
                        <th className="w-16 px-2.5 py-2.5">Incluir</th>
                        <th className="w-52 px-2.5 py-2.5">Dispositivo *</th>
                        <th className="w-52 px-2.5 py-2.5">Tipo / Rol PSPnet *</th>
                        <th className="w-44 px-2.5 py-2.5">Armario y Proveedor</th>
                        <th className="px-2.5 py-2.5">
                          Direcciones IPv4 (Categoría · IP · Máscara · Gateway)
                        </th>
                        <th className="w-40 px-2.5 py-2.5 text-right">
                          Acción Individual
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
                          const markedForMerge = mergeCandidateIds.has(dev.id);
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
                                <div className="flex flex-col gap-1.5">
                                  <label
                                    title="Incluir este equipo en la plantilla"
                                    className="inline-flex items-center gap-1 text-[10px] font-semibold"
                                  >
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
                                    <span>Sí</span>
                                  </label>

                                  <label
                                    title="Marcar para unir con otra fila"
                                    className="inline-flex items-center gap-1 text-[10px] text-sky-600 dark:text-sky-400"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={markedForMerge}
                                      onChange={(e) => {
                                        setMergeCandidateIds((prev) => {
                                          const next = new Set(prev);
                                          if (e.target.checked) next.add(dev.id);
                                          else next.delete(dev.id);
                                          return next;
                                        });
                                      }}
                                      className="h-3 w-3 rounded text-sky-500"
                                    />
                                    <span>Unir</span>
                                  </label>
                                </div>
                              </td>

                              <td className="px-2.5 py-2.5">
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
                                <span className="mt-1 block text-[10px] text-slate-400">
                                  Origen: {dev.sourceSection}
                                </span>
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
                                {/* BOTÓN INDIVIDUAL POR EQUIPO PARA SEPARAR NODOS MULTI-IP EN EQUIPOS INDEPENDIENTES */}
                                {dev.ips.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSplitSingleDevice(dev.id)
                                    }
                                    title="Separar únicamente las IPs de este equipo en dispositivos independientes (ej. Física, MV Core, iRMC)"
                                    className="inline-flex items-center justify-end gap-1 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1 text-[10.5px] font-bold text-amber-900 transition hover:bg-amber-500/20 dark:text-amber-300"
                                  >
                                    <GitFork className="h-3 w-3 shrink-0" />
                                    <span>Separar en equipos</span>
                                  </button>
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

              {/* TAB 3: SUBREDES CIDR / VLANS */}
              {activeTab === 'networks' && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {draft.networks.length === 0 ? (
                    <p className="col-span-2 py-4 text-center text-slate-500">
                      No se detectaron barras CIDR explícitas; las máscaras de cada equipo se conservan en su fila IP.
                    </p>
                  ) : (
                    draft.networks.map((net) => (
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
                          className="min-w-[140px] flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                        />
                        <input
                          type="text"
                          value={net.cidr}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              networks: draft.networks.map((n) =>
                                n.id === net.id
                                  ? { ...n, cidr: e.target.value }
                                  : n
                              ),
                            })
                          }
                          className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono font-bold dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-emerald-300"
                        />
                        {net.vlanId !== undefined && (
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                            VLAN {net.vlanId}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 4: ENLACES / BOCAS DETECTADOS */}
              {activeTab === 'links' && (
                <div className="space-y-2">
                  {draft.links.map((lnk) => (
                    <label
                      key={lnk.id}
                      className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-[#223042] dark:bg-[#182230]"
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
                      <span className="font-bold text-slate-900 dark:text-white">
                        {lnk.sourceDeviceName}
                      </span>
                      {lnk.sourcePortLabel && (
                        <span className="rounded bg-sky-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-sky-700 dark:text-sky-300">
                          {lnk.sourcePortLabel}
                        </span>
                      )}
                      <span className="text-slate-400">↔</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {lnk.targetDeviceName}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* PIE DEL MODAL: 1) CARGAR DATOS DIRECTAMENTE EN LA APP (SIEMPRE DISPONIBLE) + 2) DESCARGAR PLANTILLAS OFICIALES RELLENAS */}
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
                        <span>Crear también enlaces/bocas detectados</span>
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
                        directTargetInstallationId !==
                          CREATE_NEW_INSTALLATION_TARGET)
                    }
                    onClick={() => void handleDirectImportToInstallation()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-45"
                  >
                    <Check className="h-4 w-4" />
                    <span>
                      {directTargetInstallationId ===
                        CREATE_NEW_INSTALLATION_TARGET ||
                      !directTargetInstallationId
                        ? `Crear instalación y cargar (${selectedDevicesCount} equipos)`
                        : `Cargar equipos e IPs en la instalación (${selectedDevicesCount})`}
                    </span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 dark:border-[#223042]">
                <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
                  <FileSpreadsheet className="h-4 w-4 text-sky-500" />
                  <span>
                    2. O descargar como Plantillas Inteligentes Oficiales rellenas (.xlsx):
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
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

                  {draft.turbines.length > 0 && (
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
